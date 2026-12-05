/**
 * ***Agency Update* and *Tanya Boost*** (Phase 19.40; ADR-0299; the 26 Nov report's R9, R10; UI-259, UI-261 (26 Nov);
 * `metrics-and-definitions.md` §B.54).
 *
 * Every number the two features read lives here, once (invariant §7), and is pinned by `agency-update.spec.ts`. The
 * frontend reads them from the API's answers (`isNew`, the Home card's presence, a refusal's `retryAfterSeconds`) and
 * never re-declares them.
 */

/**
 * **One post: a title and exactly one PDF** (R9: *"One post = a title + exactly 1 PDF. No text body, image or link"*).
 *
 * - `NEW_FOR_DAYS` — **7**: a post is *Baru* on the list, and the single newest one stands on Home under the quote, for
 *   seven days after it was posted (*"for 7 days after posting, then disappears from Home"*). Counted in the office's
 *   days (Asia/Jakarta, invariant §9): posted on the 24th, it is new through the 30th and gone on the 1st.
 * - `TITLE_MAX_LENGTH` — 120 characters: the list's one line and the Home card's, cut with an ellipsis where it is long.
 * - `MIME_TYPES` — **a PDF and nothing else**, refused before anything is signed and again against what storage holds
 *   (`415 ASSET_TYPE_NOT_ALLOWED`, ADR-0040); the size limit is every upload's (`ASSET_LIMITS.MAX_BYTES`, 25 MB).
 * - `UPLOAD_FOLDER` — the office's own folder the PDF is signed into.
 * - `LIST_LIMIT` — the list's newest posts; older ones stay stored and are not listed (OD-581).
 */
export const AGENCY_UPDATE = {
  NEW_FOR_DAYS: 7,
  TITLE_MAX_LENGTH: 120,
  MIME_TYPES: ['application/pdf'] as readonly string[],
  UPLOAD_FOLDER: 'agency-updates',
  LIST_LIMIT: 100,
} as const;

/**
 * ***Tanya Boost*, answered without a language model** (R10; ADR-0290 §4, OD-493; ADR-0299 §5).
 *
 * - `QUESTION_MAX_LENGTH` — 300 characters: a question, not a document.
 * - `ASKS_PER_WINDOW` / `WINDOW_SECONDS` — **30 questions per 10 minutes per account**: a person asking one question
 *   every 20 seconds never meets it; a script looping on the route does (`429 RATE_LIMITED`).
 * - `TEAM_NAMES_SHOWN` — a leader's *"Siapa yang belum lapor?"* names at most eight people, then *"+n lainnya"*.
 * - `PRODUCTS_SHOWN` — *"Produk apa saja?"* names at most eight of the catalogue's offered products, then *"+n lainnya"*.
 * - `TRAINING_SHOWN` — a training question names at most three modules.
 * - `SUGGESTIONS` — the chat opens with three suggested questions.
 * - `MATCH_THRESHOLD` — the share of a how-to entry's words a question must hold to be answered by it (0–1). Below it,
 *   the answer is the one line that says Boost does not know (`out_of_scope`), never the nearest guess.
 */
export const TANYA_BOOST = {
  QUESTION_MAX_LENGTH: 300,
  ASKS_PER_WINDOW: 30,
  WINDOW_SECONDS: 600,
  TEAM_NAMES_SHOWN: 8,
  PRODUCTS_SHOWN: 8,
  TRAINING_SHOWN: 3,
  SUGGESTIONS: 3,
  MATCH_THRESHOLD: 0.5,
} as const;

/** What kind of answer Boost gave: the screen draws each alike, with its source line under it. */
export const TANYA_BOOST_KINDS = [
  'howto', 'product', 'premium', 'training', 'numbers', 'team', 'ask_missing', 'refusal', 'out_of_scope',
] as const;
export type TanyaBoostKind = (typeof TANYA_BOOST_KINDS)[number];
