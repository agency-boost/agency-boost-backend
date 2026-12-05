import type { RequestContext } from '@/common/context/request-context';
import type { TanyaBoostKind } from '@/domain/constants';

/**
 * **One answer of Boost** (R10): a few short lines — `**…**` marks the words drawn bold, the figures — then **the source
 * line**: where the answer came from (*Panduan · Leads*, *Tabel premi PRUCinta · 1 Apr 2026*, *Data Anda · 26 Nov 2026*),
 * or, for the one line that says Boost cannot answer, where it looked (*Dicari di: Panduan · Katalog · Data Anda*). Every
 * answer has one (UI-261 *Done when*). `link` is the page the answer names, where the app has one.
 */
export interface BoostAnswer {
  kind: TanyaBoostKind;
  lines: string[];
  source: string;
  link: { href: string; label: string } | null;
}

/**
 * **The port every answer goes through** (P19.40-T3 AC-2; ADR-0299 §5; OD-493). Today it is `IntentBoostAnswerer`: the
 * question's intent matched by words, answered from what the app holds through `BoostFacts`, **no language model and no
 * call to any**. A model is switched on later by providing another answerer here — it would take the same question and the
 * same tools (`BoostFacts`, with the same role scope) and answer in the same shape, source line included — with no change
 * to the route, the screen or the tests that pin the role scope. Nothing reads `ANTHROPIC_API_KEY` for it now (ADR-0262 §4).
 */
export abstract class BoostAnswerer {
  /** Which answerer this is, for the logs and the ADR: `intent` now. */
  abstract readonly name: string;

  abstract answer(ctx: RequestContext, question: string): Promise<BoostAnswer>;

  /** The chat's suggested questions on first open, for this asker's role (`TANYA_BOOST.SUGGESTIONS`). */
  abstract suggestions(ctx: RequestContext): Promise<string[]>;
}
