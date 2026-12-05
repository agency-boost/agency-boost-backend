/**
 * **A URL as a log line may carry it** (ADR-0131 §1; the Phase 18.1 code review): a meeting's shared link puts its
 * raw token in the path — `/leader-meetings/shared/{token}` — and the raw token is in the answer that makes the link
 * and nowhere else, a log line included. The request logger and the error filter both write the path through this.
 */
export const REDACTED = '[redacted]';

/**
 * The token's segment of a shared link's path, whatever follows it — a meeting's, and since P18.8-T3 an invite's
 * (`/v1/invites/{token}` and its `/accept`, ADR-0170 §3), which is a credential to join an office. Not
 * `/new-hires/invites/{inviteId}`, whose id is a row's, not a secret. Since P19.23-T2 AC-3 (OD-420) a KPM Owner's claim
 * link too (`/v1/owner-invites/{token}` and its `/accept`), a credential to own a KPM. Since P19.24 (ADR-0280 §5) the
 * KPM report's *Kirim ke owner* link (`/kpm-report/shared/{token}`), signed and alive seven days. Since P19.28-T1 AC-4
 * (ADR-0286 §2) *Tambah user*'s invitation link (`/v1/user-invites/{token}` and its `/accept`), a credential to join a
 * KPM — not `/user-invitations/{invitationId}`, whose id is a row's. Since P19.32-T3 (ADR-0291 §4) a staff admin's link
 * (`/v1/staff-invites/{token}`), a credential to administer a KPM — not `/staff-invitations/{invitationId}`. Since
 * P19.38-T3 (ADR-0297 §7) a proposal's short link (`/proposal-links/{token}/pdf`), which opens a client's PDF.
 */
const SHARED_LINK_TOKEN = /(\/leader-meetings\/shared\/|\/kpm-report\/shared\/|\/v\d+\/invites\/|\/v\d+\/owner-invites\/|\/v\d+\/user-invites\/|\/v\d+\/staff-invites\/|\/proposal-links\/)[^/?#]+/g;

export function redactUrl(url: string | undefined): string | undefined {
  return url === undefined ? url : url.replace(SHARED_LINK_TOKEN, `$1${REDACTED}`);
}

/** A request as pino serialises it: the path rewritten, and the route's `token` parameter censored. */
export function serializeRequest<T extends { url?: string; params?: Record<string, unknown> }>(req: T): T {
  req.url = redactUrl(req.url);
  if (req.params && typeof req.params === 'object' && 'token' in req.params) req.params = { ...req.params, token: REDACTED };
  return req;
}
