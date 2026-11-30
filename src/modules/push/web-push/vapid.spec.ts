import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { vapidAuthorization, vapidClaims, vapidKeyProblem, vapidToken, signingKey, VAPID_TOKEN_SECONDS } from './vapid';

/**
 * **RFC 8292 §2.4**, Figures 1 and 2 (rfc-editor.org/rfc/rfc8292.txt): the example request's `Authorization`, and the
 * JWT's header, claims and signing key decoded. ECDSA signatures are randomised, so the RFC's signature cannot be
 * produced again; it is verified with the RFC's key instead, and this sender's own token is held to the same header and
 * claims, its signature verified the same way.
 */
const RFC = {
  token: [
    'eyJ0eXAiOiJKV1QiLCJhbGciOiJFUzI1NiJ9.eyJhdWQiOiJodHRwczovL3',
    'B1c2guZXhhbXBsZS5uZXQiLCJleHAiOjE0NTM1MjM3NjgsInN1YiI6Im1ha',
    'Wx0bzpwdXNoQGV4YW1wbGUuY29tIn0.i3CYb7t4xfxCDquptFOepC9GAu_H',
    'LGkMlMuCGSK2rpiUfnK9ojFwDXb1JrErtmysazNjjvW2L9OkSSHzvoD1oA',
  ].join(''),
  k: 'BA1Hxzyi1RUM1b5wjxsn7nGxAszw2u61m164i3MrAIxHF6YK5h4SDYic-dRuU_RCPCfA5aq9ojSwk5Y2EmClBPs',
  jwk: {
    crv: 'P-256', kty: 'EC', x: 'DUfHPKLVFQzVvnCPGyfucbECzPDa7rWbXriLcysAjEc', y: 'F6YK5h4SDYic-dRuU_RCPCfA5aq9ojSwk5Y2EmClBPs',
  },
  aud: 'https://push.example.net',
  exp: 1453523768,
  sub: 'mailto:push@example.com',
};

/** A fresh deployment key pair, as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` hold it. */
function deploymentKeys() {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, 'base64url'), Buffer.from(jwk.y!, 'base64url')]);
  return { publicKey: pub.toString('base64url'), privateKey: jwk.d!, subject: 'mailto:ops@example.com' };
}

describe('RFC 8292 VAPID (P19.41-T3 AC-1; ADR-0300 §4)', () => {
  it('the RFC’s k is its JWK’s point, uncompressed', () => {
    const k = Buffer.from(RFC.k, 'base64url');
    expect(k.length).toBe(65);
    expect(k[0]).toBe(4);
    expect(k.subarray(1, 33).toString('base64url')).toBe(RFC.jwk.x);
    expect(k.subarray(33).toString('base64url')).toBe(RFC.jwk.y);
  });

  it('the RFC’s token verifies with the RFC’s key (ES256, r || s)', () => {
    const [header, claims, signature] = RFC.token.split('.');
    const key = createPublicKey({ format: 'jwk', key: RFC.jwk });
    expect(verify('sha256', Buffer.from(`${header}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')))
      .toBe(true);
  });

  it('writes the RFC’s header and claims, byte for byte, from Figure 2’s values', () => {
    const [header, claims] = RFC.token.split('.');
    expect(vapidClaims(RFC.aud, RFC.exp, RFC.sub)).toBe(`${header}.${claims}`);
  });

  it('signs a token that verifies with its own public key, over the RFC’s header and claims', () => {
    const keys = deploymentKeys();
    const token = vapidToken(RFC.aud, RFC.exp, RFC.sub, signingKey(keys.publicKey, keys.privateKey));
    const [header, claims, signature] = token.split('.');
    expect(`${header}.${claims}`).toBe(vapidClaims(RFC.aud, RFC.exp, RFC.sub));
    expect(Buffer.from(signature, 'base64url').length).toBe(64);
    const pub = Buffer.from(keys.publicKey, 'base64url');
    const key = createPublicKey({
      format: 'jwk',
      key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') },
    });
    expect(verify('sha256', Buffer.from(`${header}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')))
      .toBe(true);
  });

  it('the header names the push service’s origin as aud, expires in 12 hours (under RFC 8292’s 24), and carries k', () => {
    const keys = deploymentKeys();
    const now = new Date('2026-11-30T00:00:00Z');
    const auth = vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc:def', keys, now);
    const match = /^vapid t=([^,]+), k=(.+)$/.exec(auth);
    expect(match).not.toBeNull();
    expect(match![2]).toBe(keys.publicKey);
    const claims = JSON.parse(Buffer.from(match![1].split('.')[1], 'base64url').toString('utf8'));
    expect(claims).toEqual({
      aud: 'https://fcm.googleapis.com', exp: now.getTime() / 1000 + VAPID_TOKEN_SECONDS, sub: 'mailto:ops@example.com',
    });
    expect(VAPID_TOKEN_SECONDS).toBeLessThanOrEqual(24 * 60 * 60);
  });

  it('accepts a matching pair and names what is wrong with any other', () => {
    const keys = deploymentKeys();
    const other = deploymentKeys();
    expect(vapidKeyProblem(keys.publicKey, keys.privateKey)).toBeNull();
    expect(vapidKeyProblem(other.publicKey, keys.privateKey)).toMatch(/not the public half/);
    expect(vapidKeyProblem(keys.publicKey.slice(0, 20), keys.privateKey)).toMatch(/65 octets/);
    expect(vapidKeyProblem(keys.publicKey, 'AAAA')).toMatch(/32 octets/);
  });
});
