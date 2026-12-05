import { createECDH, randomBytes } from 'node:crypto';
import { decryptPushPayload } from '../../../../test/push-office';
import { derive, encryptPushPayload, MAX_PLAINTEXT, RECORD_SIZE } from './aes128gcm';

/** base64url with the RFC's presentation whitespace removed. */
const b = (text: string) => Buffer.from(text.replace(/\s+/g, ''), 'base64url');

/**
 * **RFC 8291, Appendix A** — "Intermediate Values for Encryption" — and §5's message, character for character
 * (rfc-editor.org/rfc/rfc8291.txt). Every value below is the RFC's.
 */
const A = {
  plaintext: b('V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24'),
  asPublic: b('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIg Dll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'),
  asPrivate: b('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
  uaPublic: b('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV- JvLexhqUzORcx aOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'),
  uaPrivate: b('q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94'),
  salt: b('DGv6ra1nlYgDCS1FRnbzlw'),
  authSecret: b('BTBZMqHH6r4Tts7J_aSIgg'),
  ecdhSecret: b('kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs'),
  prkKey: b('Snr3JMxaHVDXHWJn5wdC52WjpCtd2EIEGBykDcZW32k'),
  keyInfo: b(`V2ViUHVzaDogaW5mbwAEJXGyvs3942BVG
      q8e0PTNNmwR zr5VX4m8t7GGpTM5FzFo7OLr4BhZe9MEebhuPI-OztV3
      ylkYfpJGmQ22ggCLDgT-M_SrDepxkU21WCP3O1SUj0Ew
      bZIHMtu5pZpTKGSCIA5Zent7wmC6HCJ5mFgJkuk5cwAv MBKiiujwa7t45ewP`),
  ikm: b('S4lYMb_L0FxCeq0WhDx813KgSYqU26kOyzWUdsXYyrg'),
  prk: b('09_eUZGrsvxChDCGRCdkLiDXrReGOEVeSCdCcPBSJSc'),
  cekInfo: b('Q29udGVudC1FbmNvZGluZzogYWVzMTI4Z2NtAA'),
  cek: b('oIhVW04MRdy2XN9CiKLxTg'),
  nonceInfo: b('Q29udGVudC1FbmNvZGluZzogbm9uY2UA'),
  nonce: b('4h_95klXJ5E_qnoN'),
  header: b(`DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z 9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml
   mlMoZIIgDll6e3vCYLocInmYWAmS6Tlz AC8wEqKK6PBru3jl7A8`),
  ciphertext: b(`8pfeW0KbunFT06SuDKoJH9Ql87S1QUrd irN6GcG7sFz1y1sqLgVi1VhjVkHsUoEs
   bI_0LpXMuGvnzQ`),
  /** §5: the body the push service receives. */
  message: b(`DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml
   mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT
   pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN`),
};

describe('RFC 8291 push message encryption (P19.41-T3 AC-1; ADR-0300 §4)', () => {
  it('reads the RFC’s plaintext as “When I grow up, I want to be a watermelon”', () => {
    expect(A.plaintext.toString('utf8')).toBe('When I grow up, I want to be a watermelon');
  });

  it('derives every Appendix A intermediate value from the RFC’s keys, salt and secret', () => {
    const keys = derive({ uaPublic: A.uaPublic, authSecret: A.authSecret, salt: A.salt, asPrivate: A.asPrivate });
    expect(keys.asPublic.toString('base64url')).toBe(A.asPublic.toString('base64url'));
    expect(keys.ecdhSecret.toString('base64url')).toBe(A.ecdhSecret.toString('base64url'));
    expect(keys.prkKey.toString('base64url')).toBe(A.prkKey.toString('base64url'));
    expect(keys.keyInfo.toString('base64url')).toBe(A.keyInfo.toString('base64url'));
    expect(keys.ikm.toString('base64url')).toBe(A.ikm.toString('base64url'));
    expect(keys.prk.toString('base64url')).toBe(A.prk.toString('base64url'));
    expect(keys.cek.toString('base64url')).toBe(A.cek.toString('base64url'));
    expect(keys.nonce.toString('base64url')).toBe(A.nonce.toString('base64url'));
  });

  it('spells cek_info and nonce_info as the RFC does', () => {
    expect(A.cekInfo.toString('utf8')).toBe('Content-Encoding: aes128gcm\0');
    expect(A.nonceInfo.toString('utf8')).toBe('Content-Encoding: nonce\0');
  });

  it('writes the RFC’s 86-octet header, its ciphertext, and §5’s message exactly', () => {
    const body = encryptPushPayload({
      plaintext: A.plaintext, uaPublic: A.uaPublic, authSecret: A.authSecret, salt: A.salt, asPrivate: A.asPrivate,
    });
    expect(A.header.length).toBe(86);
    expect(body.subarray(0, 86).toString('base64url')).toBe(A.header.toString('base64url'));
    expect(body.subarray(86).toString('base64url')).toBe(A.ciphertext.toString('base64url'));
    expect(body.toString('base64url')).toBe(A.message.toString('base64url'));
    expect(body.readUInt32BE(16)).toBe(RECORD_SIZE);
  });

  it('the receiver’s private key reads the RFC’s message back', () => {
    expect(decryptPushPayload(A.message, A.uaPrivate, A.authSecret).toString('utf8'))
      .toBe('When I grow up, I want to be a watermelon');
  });

  it('a fresh salt and key pair per message: two encryptions differ and both decrypt', () => {
    const ua = createECDH('prime256v1');
    ua.generateKeys();
    const auth = randomBytes(16);
    const plaintext = Buffer.from(JSON.stringify({ title: 'Isi aktivitas hari ini', url: '/activity/log' }));
    const one = encryptPushPayload({ plaintext, uaPublic: ua.getPublicKey(), authSecret: auth });
    const two = encryptPushPayload({ plaintext, uaPublic: ua.getPublicKey(), authSecret: auth });
    expect(one.equals(two)).toBe(false);
    expect(decryptPushPayload(one, ua.getPrivateKey(), auth).toString()).toBe(plaintext.toString());
    expect(decryptPushPayload(two, ua.getPrivateKey(), auth).toString()).toBe(plaintext.toString());
  });

  it('refuses a payload larger than one record, a bad p256dh and a bad auth secret', () => {
    const ua = createECDH('prime256v1');
    ua.generateKeys();
    expect(() => encryptPushPayload({
      plaintext: Buffer.alloc(MAX_PLAINTEXT + 1), uaPublic: ua.getPublicKey(), authSecret: randomBytes(16),
    })).toThrow(/at most/);
    expect(() => encryptPushPayload({ plaintext: Buffer.from('x'), uaPublic: Buffer.alloc(65), authSecret: randomBytes(16) }))
      .toThrow(/p256dh/);
    expect(() => encryptPushPayload({ plaintext: Buffer.from('x'), uaPublic: ua.getPublicKey(), authSecret: randomBytes(8) }))
      .toThrow(/auth/);
  });
});
