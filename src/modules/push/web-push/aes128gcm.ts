import { createCipheriv, createECDH, createHmac, randomBytes } from 'node:crypto';

/**
 * **Web Push message encryption** (RFC 8291) in the `aes128gcm` content coding (RFC 8188), with Node's `crypto` alone —
 * no library is installed for it and none is added (P19.41-T3; ADR-0300 §4). `aes128gcm.spec.ts` pins every step to the
 * RFC's Appendix A: the ECDH secret, the two HKDF steps, the key, the nonce, the 86-octet header and the message.
 *
 * The push service never reads the payload: it is encrypted to the browser's own key (`p256dh`) and its authentication
 * secret (`auth`), both from the subscription the browser handed over.
 */

/** RFC 8188 §2: the record size this sender writes. One record holds every payload this product sends. */
export const RECORD_SIZE = 4096;
/** A payload must fit one record: the record size less the padding delimiter (1) and the AES-GCM tag (16). */
export const MAX_PLAINTEXT = RECORD_SIZE - 1 - 16;

const KEY_INFO = Buffer.from('WebPush: info\0', 'utf8');
const CEK_INFO = Buffer.from('Content-Encoding: aes128gcm\0', 'utf8');
const NONCE_INFO = Buffer.from('Content-Encoding: nonce\0', 'utf8');

/** HKDF-Extract (RFC 5869): `HMAC-SHA-256(salt, ikm)`. */
export function hkdfExtract(salt: Buffer, ikm: Buffer): Buffer {
  return createHmac('sha256', salt).update(ikm).digest();
}

/** HKDF-Expand for one block (RFC 5869), as RFC 8291 uses it: `HMAC-SHA-256(prk, info || 0x01)`, first `length` octets. */
export function hkdfExpand(prk: Buffer, info: Buffer, length: number): Buffer {
  return createHmac('sha256', prk).update(Buffer.concat([info, Buffer.from([1])])).digest().subarray(0, length);
}

/** Every value RFC 8291 §3.3–3.4 derives, kept for the spec that checks them against Appendix A. */
export interface Derivation {
  asPublic: Buffer;
  ecdhSecret: Buffer;
  prkKey: Buffer;
  keyInfo: Buffer;
  ikm: Buffer;
  prk: Buffer;
  cek: Buffer;
  nonce: Buffer;
}

export interface EncryptInput {
  /** What the service worker reads, as bytes. */
  plaintext: Buffer;
  /** The subscription's `p256dh`: the browser's P-256 public key, uncompressed (65 octets). */
  uaPublic: Buffer;
  /** The subscription's `auth`: 16 octets. */
  authSecret: Buffer;
  /** A fresh random 16 octets per message, unless a test names one. */
  salt?: Buffer;
  /** A fresh key pair per message, unless a test names the private key (32 octets). */
  asPrivate?: Buffer;
}

/** RFC 8291 §3.3, §3.4: the keys for one message. */
export function derive(input: Required<Pick<EncryptInput, 'uaPublic' | 'authSecret' | 'salt'>> & { asPrivate?: Buffer }): Derivation {
  if (input.uaPublic.length !== 65 || input.uaPublic[0] !== 0x04) {
    throw new Error('p256dh is not an uncompressed P-256 public key (65 octets, 0x04 first)');
  }
  if (input.authSecret.length !== 16) throw new Error('auth is not 16 octets');
  if (input.salt.length !== 16) throw new Error('the salt is not 16 octets');
  const ecdh = createECDH('prime256v1');
  if (input.asPrivate) ecdh.setPrivateKey(input.asPrivate);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const ecdhSecret = ecdh.computeSecret(input.uaPublic);
  const prkKey = hkdfExtract(input.authSecret, ecdhSecret);
  const keyInfo = Buffer.concat([KEY_INFO, input.uaPublic, asPublic]);
  const ikm = hkdfExpand(prkKey, keyInfo, 32);
  const prk = hkdfExtract(input.salt, ikm);
  return {
    asPublic,
    ecdhSecret,
    prkKey,
    keyInfo,
    ikm,
    prk,
    cek: hkdfExpand(prk, CEK_INFO, 16),
    nonce: hkdfExpand(prk, NONCE_INFO, 12),
  };
}

/**
 * **One encrypted push message body** (RFC 8291 §4, RFC 8188 §2): the header — salt (16), record size (4, big-endian),
 * key id length (1) and the sender's public key as the key id (65) — then one record: the plaintext, the padding
 * delimiter `0x02`, encrypted with AES-128-GCM and its 16-octet tag.
 */
export function encryptPushPayload(input: EncryptInput): Buffer {
  if (input.plaintext.length > MAX_PLAINTEXT) {
    throw new Error(`a push payload holds at most ${MAX_PLAINTEXT} octets, and this one is ${input.plaintext.length}`);
  }
  const salt = input.salt ?? randomBytes(16);
  const keys = derive({ uaPublic: input.uaPublic, authSecret: input.authSecret, salt, asPrivate: input.asPrivate });
  const cipher = createCipheriv('aes-128-gcm', keys.cek, keys.nonce);
  const record = Buffer.concat([
    cipher.update(Buffer.concat([input.plaintext, Buffer.from([0x02])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(keys.asPublic.length, 20);
  return Buffer.concat([header, keys.asPublic, record]);
}
