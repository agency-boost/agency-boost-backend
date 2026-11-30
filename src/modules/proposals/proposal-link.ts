import { createHmac, timingSafeEqual } from 'node:crypto';
import { PROPOSAL_LINK } from '@/domain/constants';

/**
 * **The short link *Kirim* puts in a WhatsApp message** (P19.38-T3 AC-2; ADR-0297 §7; R2 *Send*; OD-562): where a phone
 * cannot share the PDF itself, `wa.me` opens with a message and this link, and the client opens the PDF from it.
 *
 * - **Signed, nothing stored** — `ReportLinkSigner`'s way (ADR-0280 §5), under a key derived for this use alone: the
 *   office, the proposal, **the moment it was finished** (`doneAt`) and when the link dies (`PROPOSAL_LINK.DAYS`), then
 *   an HMAC-SHA256 cut to 16 bytes. Binary, so the link stays short: 51 bytes, 68 characters.
 * - **It answers only the PDF it was sent with**: the proposal must still be *Terkirim* and finished at that moment — any
 *   change makes it a draft, and finishing it again moves `doneAt`, so an edit, another lead or a deletion closes every
 *   link made before. A resend keeps `doneAt`, so the client's older message still opens.
 * - **The office is in the token**, so the read is scoped by it (invariant §1) — no unscoped read of proposals exists.
 * - **A bearer link, on purpose** (the client's request): whoever holds it reads that one PDF. Never logged
 *   (`redact-url.ts`), never indexed (`X-Robots-Tag`), and its answer says nothing of what it pointed at once it is gone.
 */

const KEY_LABEL = 'agencyboost:proposal-link:v1';
const VERSION = 1;
const SIG_BYTES = 16;
const BODY_BYTES = 1 + 12 + 12 + 6 + 4;
const DAY_SECONDS = 24 * 60 * 60;
const HEX24 = /^[0-9a-f]{24}$/;

export interface ProposalLinkClaims {
  kpmId: string;
  proposalId: string;
  /** `doneAt` in milliseconds: the PDF the link was sent with. */
  doneAtMs: number;
  /** Seconds since the epoch. */
  expiresAt: number;
}

export class ProposalLinkSigner {
  private readonly key: Buffer;

  constructor(secret: string) {
    if (secret.length < 32) throw new Error('The proposal link signing secret must be at least 32 characters.');
    this.key = createHmac('sha256', secret).update(KEY_LABEL).digest();
  }

  private signature(body: Buffer): Buffer {
    return createHmac('sha256', this.key).update(body).digest().subarray(0, SIG_BYTES);
  }

  /** **A link for a finished proposal**, alive `PROPOSAL_LINK.DAYS` days from `now`. */
  sign(claims: { kpmId: string; proposalId: string; doneAt: Date }, now: Date): { token: string; expiresAt: Date } {
    if (!HEX24.test(claims.kpmId) || !HEX24.test(claims.proposalId)) throw new Error('A proposal link names an office and a proposal by id.');
    const expiresAt = Math.floor(now.getTime() / 1000) + PROPOSAL_LINK.DAYS * DAY_SECONDS;
    const body = Buffer.alloc(BODY_BYTES);
    body.writeUInt8(VERSION, 0);
    Buffer.from(claims.kpmId, 'hex').copy(body, 1);
    Buffer.from(claims.proposalId, 'hex').copy(body, 13);
    body.writeUIntBE(claims.doneAt.getTime(), 25, 6);
    body.writeUInt32BE(expiresAt, 31);
    return { token: Buffer.concat([body, this.signature(body)]).toString('base64url'), expiresAt: new Date(expiresAt * 1000) };
  }

  /** **The claims of a link that is whole and alive**, or `null` — altered, not ours, or past its day. */
  open(token: string, now: Date): ProposalLinkClaims | null {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{60,80}$/.test(token)) return null;
    const raw = Buffer.from(token, 'base64url');
    if (raw.length !== BODY_BYTES + SIG_BYTES) return null;
    const body = raw.subarray(0, BODY_BYTES);
    const given = raw.subarray(BODY_BYTES);
    const wanted = this.signature(body);
    if (!timingSafeEqual(given, wanted)) return null;
    if (body.readUInt8(0) !== VERSION) return null;
    const expiresAt = body.readUInt32BE(31);
    if (expiresAt * 1000 <= now.getTime()) return null;
    return {
      kpmId: body.subarray(1, 13).toString('hex'),
      proposalId: body.subarray(13, 25).toString('hex'),
      doneAtMs: body.readUIntBE(25, 6),
      expiresAt,
    };
  }
}

/** **The link's address**, on the app: `{APP_ORIGIN}/p/{token}`. */
export function proposalLinkUrl(appOrigin: string, token: string): string {
  return `${appOrigin.replace(/\/+$/, '')}/p/${token}`;
}
