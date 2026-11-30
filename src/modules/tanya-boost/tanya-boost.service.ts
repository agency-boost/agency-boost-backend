import { HttpStatus, Injectable } from '@nestjs/common';
import { RequestContext } from '@/common/context/request-context';
import { DomainException, InvalidRequestException, NoMembershipException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { TANYA_BOOST } from '@/domain/constants';
import { AGENCY_UPDATES_REFUSALS as SAY } from '@/modules/agency-updates/agency-updates.messages';
import { RateLimiter } from '@/modules/auth/rate-limiter';
import { BoostAnswerer, type BoostAnswer } from './boost-answerer.port';

/**
 * ***Tanya Boost*** (P19.40-T3; ADR-0299 §5, §6; R10; UI-261 (26 Nov)): the route's side of a question.
 *
 * - **One question**, trimmed, 1–300 characters (`TANYA_BOOST.QUESTION_MAX_LENGTH`), or `400 VALIDATION_FAILED`.
 * - **Rate limited per account**: `TANYA_BOOST.ASKS_PER_WINDOW` (30) per `WINDOW_SECONDS` (10 minutes), then
 *   `429 AUTH_RATE_LIMITED` with `retryAfterSeconds` — the limiter every per-account limit in the API uses.
 * - **Answered by the answerer the deployment provides** (`BoostAnswerer`): the intent answerer, no model (OD-493).
 * - **Nothing is kept** (ADR-0299 §6): no transcript, no question, no answer — not in a collection, not in the audit log,
 *   not in a log line (the body is never logged). A team answer records which people it named (§3.5), as Home's does.
 */
@Injectable()
export class TanyaBoostService {
  constructor(
    private readonly answerer: BoostAnswerer,
    private readonly limiter: RateLimiter,
  ) {}

  /** **`POST /tanya`**. */
  async ask(ctx: RequestContext, question: unknown): Promise<BoostAnswer> {
    if (!ctx.kpmId || !ctx.membershipId) throw new NoMembershipException();
    const text = typeof question === 'string' ? question.trim().replace(/\s+/g, ' ') : '';
    if (text === '' || text.length > TANYA_BOOST.QUESTION_MAX_LENGTH) {
      throw new InvalidRequestException(SAY.VALIDATION_FAILED.question, { field: 'question' });
    }
    const retryAfter = this.limiter.check(`tanya-boost:${ctx.userId}`, TANYA_BOOST.ASKS_PER_WINDOW, TANYA_BOOST.WINDOW_SECONDS);
    if (retryAfter !== null) {
      throw new DomainException(
        ErrorCode.AUTH_RATE_LIMITED,
        SAY.AUTH_RATE_LIMITED.tooMany({ minutes: Math.ceil(retryAfter / 60) }),
        HttpStatus.TOO_MANY_REQUESTS,
        { retryAfterSeconds: retryAfter },
      );
    }
    return this.answerer.answer(ctx, text);
  }

  /** **`GET /tanya/suggestions`**: the three questions the chat opens with, for the asker's role. */
  async suggestions(ctx: RequestContext): Promise<{ suggestions: string[] }> {
    if (!ctx.kpmId || !ctx.membershipId) throw new NoMembershipException();
    return { suggestions: await this.answerer.suggestions(ctx) };
  }
}
