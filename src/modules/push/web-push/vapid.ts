import { createECDH, createPrivateKey, sign, type KeyObject } from 'node:crypto';

/**
 * **VAPID** (RFC 8292): the application server names itself to a push service with a JWT signed with ES256 (ECDSA on
 * P-256 with SHA-256), sent as `Authorization: vapid t=<jwt>, k=<public key>`. Node's `crypto` alone — no library is
 * installed for it and none is added (P19.41-T3; ADR-0300 §4). `vapid.spec.ts` checks it against RFC 8292 §2.4.
 *
 * The key pair is the deployment's (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`), both base64url: the public key
 * uncompressed (65 octets, as the browser's `applicationServerKey` takes it) and the private scalar (32 octets).
 */

/** RFC 8292 §2: a token is valid at most 24 hours. This sender asks for 12, so a slow clock never crosses the line. */
export const VAPID_TOKEN_SECONDS = 12 * 60 * 60;

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  /** RFC 8292 §2.1: `mailto:` or `https:` — who the push service may contact. */
  subject: string;
}

/** Why a key pair cannot be used, or `null` when it can. Read by the environment's validation and by the sender. */
export function vapidKeyProblem(publicKey: string, privateKey: string): string | null {
  let pub: Buffer;
  let d: Buffer;
  try {
    pub = Buffer.from(publicKey, 'base64url');
    d = Buffer.from(privateKey, 'base64url');
  } catch {
    return 'is not base64url';
  }
  if (pub.length !== 65 || pub[0] !== 0x04) return 'VAPID_PUBLIC_KEY must be an uncompressed P-256 key: 65 octets, base64url';
  if (d.length !== 32) return 'VAPID_PRIVATE_KEY must be 32 octets, base64url';
  let derived: Buffer;
  try {
    // The public point the scalar makes, uncompressed: the pair holds when it is the public key written.
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(d);
    derived = ecdh.getPublicKey();
  } catch {
    return 'VAPID_PRIVATE_KEY is not a P-256 private key';
  }
  return derived.equals(pub) ? null : 'VAPID_PUBLIC_KEY is not the public half of VAPID_PRIVATE_KEY';
}

/** The private key as a `KeyObject`, from the two base64url halves. */
export function signingKey(publicKey: string, privateKey: string): KeyObject {
  const pub = Buffer.from(publicKey, 'base64url');
  return createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: pub.subarray(1, 33).toString('base64url'),
      y: pub.subarray(33).toString('base64url'),
      d: Buffer.from(privateKey, 'base64url').toString('base64url'),
    },
  });
}

function part(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

/** RFC 8292 §2: the header and the claims — `aud` the push service's origin, `exp` in seconds, `sub` the contact. */
export function vapidClaims(audience: string, expiresAt: number, subject: string): string {
  return `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: audience, exp: expiresAt, sub: subject })}`;
}

/** The signed JWT (RFC 7515 with RFC 7518's ES256: the raw `r || s`, 64 octets, base64url). */
export function vapidToken(audience: string, expiresAt: number, subject: string, key: KeyObject): string {
  const signed = vapidClaims(audience, expiresAt, subject);
  const signature = sign('sha256', Buffer.from(signed, 'ascii'), { key, dsaEncoding: 'ieee-p1363' });
  return `${signed}.${signature.toString('base64url')}`;
}

/** RFC 8292 §3: the `Authorization` header for one push request to `endpoint`. */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, now: Date): string {
  const audience = new URL(endpoint).origin;
  const expiresAt = Math.floor(now.getTime() / 1000) + VAPID_TOKEN_SECONDS;
  const token = vapidToken(audience, expiresAt, keys.subject, signingKey(keys.publicKey, keys.privateKey));
  return `vapid t=${token}, k=${keys.publicKey}`;
}
