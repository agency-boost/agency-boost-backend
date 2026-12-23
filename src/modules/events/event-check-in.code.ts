import { createHmac, timingSafeEqual } from 'node:crypto';
import { EVENT_CHECK_IN } from '@/domain/constants';

/** The label the signing key is derived under: a check-in code's key is neither the access token's nor a report link's. */
const KEY_LABEL = 'agencyboost:event-check-in:v1';
/** The signature's length, in bytes: 128 bits — enough to make a guess hopeless, short enough to keep the QR small. */
const SIGNATURE_BYTES = 16;
const VERSION = 'c1';

/** A code read back: the event it names and the window it was made in. */
export interface CheckInCodeClaims {
  eventId: string;
  window: number;
}

/** Why a code was not taken: altered or not ours (`invalid`), or made in a window that has passed (`expired`). */
export type CheckInCodeVerdict =
  | { ok: true; claims: CheckInCodeClaims }
  | { ok: false; reason: 'invalid' | 'expired' };

/**
 * **The rotating check-in code** (P19.34-T2 AC-2; ADR-0293 §2; R9: *"The QR changes every 30 s (a forwarded screenshot
 * does not work)"*, 15 s since 22 Dec 2026): `c1.<eventId>.<window>.<signature>`, the signature HMAC-SHA256 — under a
 * key derived from the API's signing secret for this use alone — over **the office, the event and the window**, cut to
 * 128 bits, base64url.
 *
 * - **A window** is `floor(seconds since the epoch / EVENT_CHECK_IN.ROTATE_SECONDS)`: the code the steward's screen
 *   shows changes with it, every 15 seconds.
 * - **A code is taken** in its own window and for `GRACE_SECONDS` after it ends — 20 seconds from when it is drawn —
 *   and never before it: a screenshot forwarded and scanned two minutes later (Case 9) is `expired`.
 * - **The office is in the signature, not in the code**: it is checked against the scanner's own office, so a code
 *   from another KPM reads as `invalid` — never a hint that the event exists.
 * - **Stateless**: nothing is stored per code. *Single use per person* is the check-in's own — a member is checked in
 *   once per event (`eventRsvps.checkedInAt`), and a second scan answers the first check-in.
 *
 * Pure; the clock's `now` is passed in.
 */
export class CheckInCodeSigner {
  private readonly key: Buffer;

  constructor(secret: string) {
    if (secret.length < 32) throw new Error('The check-in code signing secret must be at least 32 characters.');
    this.key = createHmac('sha256', secret).update(KEY_LABEL).digest();
  }

  /** The window `at` falls in. */
  static windowOf(at: Date): number {
    return Math.floor(at.getTime() / 1000 / EVENT_CHECK_IN.ROTATE_SECONDS);
  }

  /** When the window `at` falls in ends: the moment the screen draws the next code. */
  static windowEndsAt(at: Date): Date {
    return new Date(CheckInCodeSigner.endOf(CheckInCodeSigner.windowOf(at)));
  }

  /** When `window` ends, in milliseconds since the epoch. */
  private static endOf(window: number): number {
    return (window + 1) * EVENT_CHECK_IN.ROTATE_SECONDS * 1000;
  }

  private signature(kpmId: string, eventId: string, window: number): Buffer {
    return createHmac('sha256', this.key).update(`${kpmId}:${eventId}:${window}`).digest().subarray(0, SIGNATURE_BYTES);
  }

  /** The code for `eventId` of `kpmId`, in the window `now` falls in. */
  sign(kpmId: string, eventId: string, now: Date): string {
    const window = CheckInCodeSigner.windowOf(now);
    return `${VERSION}.${eventId}.${window.toString(36)}.${this.signature(kpmId, eventId, window).toString('base64url')}`;
  }

  /** Whether `code` is whole, the scanner's office's, and of a window still taken at `now`. Compared in constant time. */
  open(kpmId: string, code: unknown, now: Date): CheckInCodeVerdict {
    if (typeof code !== 'string' || code.length > 200) return { ok: false, reason: 'invalid' };
    const parts = code.trim().split('.');
    if (parts.length !== 4 || parts[0] !== VERSION) return { ok: false, reason: 'invalid' };
    const [, eventId, rawWindow, rawSignature] = parts;
    if (!/^[a-f0-9]{24}$/i.test(eventId) || !/^[0-9a-z]{1,12}$/.test(rawWindow) || !/^[A-Za-z0-9_-]+$/.test(rawSignature)) {
      return { ok: false, reason: 'invalid' };
    }
    const window = parseInt(rawWindow, 36);
    const given = Buffer.from(rawSignature, 'base64url');
    const wanted = this.signature(kpmId, eventId, window);
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return { ok: false, reason: 'invalid' };
    // A window still to come was never shown: the screen draws the current one only.
    if (window > CheckInCodeSigner.windowOf(now)) return { ok: false, reason: 'invalid' };
    if (now.getTime() >= CheckInCodeSigner.endOf(window) + EVENT_CHECK_IN.GRACE_SECONDS * 1000) {
      return { ok: false, reason: 'expired' };
    }
    return { ok: true, claims: { eventId, window } };
  }
}
