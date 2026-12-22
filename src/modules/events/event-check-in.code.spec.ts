import { CheckInCodeSigner } from './event-check-in.code';

const SECRET = 'a-test-secret-that-is-long-enough-for-hmac';
const KPM = 'kpm-a';
const EVENT = '64b7f0c2a1b2c3d4e5f60718';
const AT = new Date('2026-11-26T02:00:05.000Z');
const plus = (seconds: number) => new Date(AT.getTime() + seconds * 1000);

describe('CheckInCodeSigner (P19.34-T2 AC-2; ADR-0293 §2)', () => {
  const signer = new CheckInCodeSigner(SECRET);

  it('refuses a short secret', () => {
    expect(() => new CheckInCodeSigner('short')).toThrow();
  });

  it('a code opens in its own window, for its office and event', () => {
    const code = signer.sign(KPM, EVENT, AT);
    expect(code).toMatch(/^c1\.[a-f0-9]{24}\.[0-9a-z]+\.[A-Za-z0-9_-]{22}$/);
    expect(signer.open(KPM, code, AT)).toEqual({ ok: true, claims: { eventId: EVENT, window: CheckInCodeSigner.windowOf(AT) } });
  });

  it('rotates every 15 seconds: the next window draws another code', () => {
    const now = signer.sign(KPM, EVENT, AT);
    expect(signer.sign(KPM, EVENT, plus(5))).toBe(now);
    expect(signer.sign(KPM, EVENT, plus(15))).not.toBe(now);
    expect(CheckInCodeSigner.windowEndsAt(AT).getTime() - AT.getTime()).toBeLessThanOrEqual(15_000);
  });

  it('takes a code read at the end of its window and sent in the next one (one window of grace)', () => {
    const code = signer.sign(KPM, EVENT, AT);
    expect(signer.open(KPM, code, plus(15)).ok).toBe(true);
    expect(signer.open(KPM, code, plus(30))).toEqual({ ok: false, reason: 'expired' });
  });

  it('Case 9: a screenshot scanned two minutes later is expired', () => {
    const code = signer.sign(KPM, EVENT, AT);
    expect(signer.open(KPM, code, plus(120))).toEqual({ ok: false, reason: 'expired' });
    expect(signer.open(KPM, code, plus(65))).toEqual({ ok: false, reason: 'expired' });
  });

  it('another office’s code, an altered one and a forged one are invalid', () => {
    const code = signer.sign(KPM, EVENT, AT);
    expect(signer.open('kpm-b', code, AT)).toEqual({ ok: false, reason: 'invalid' });
    const other = code.replace(EVENT, '64b7f0c2a1b2c3d4e5f60719');
    expect(signer.open(KPM, other, AT)).toEqual({ ok: false, reason: 'invalid' });
    expect(signer.open(KPM, new CheckInCodeSigner(`${SECRET}-other`).sign(KPM, EVENT, AT), AT)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('a code from a window still to come is invalid', () => {
    expect(signer.open(KPM, signer.sign(KPM, EVENT, plus(60)), AT)).toEqual({ ok: false, reason: 'invalid' });
  });

  it.each([undefined, 42, '', 'c1.x.y.z', 'c2.64b7f0c2a1b2c3d4e5f60718.1.AAAA', 'x'.repeat(201)])('%p is invalid', (code) => {
    expect(signer.open(KPM, code, AT)).toEqual({ ok: false, reason: 'invalid' });
  });
});
