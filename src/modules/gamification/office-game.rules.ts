import { addDays, daysApart, type LocalDate } from '@/common/time/local-day';

/**
 * **The office game's rules** (*Kantor Agency Saya*; owner 18–24 Dec 2026, `AGENCYBOOST/tasks/feat-game-kantor`,
 * prototype v3): every point earned this year is also one **Boost Coin**. Coins build the office, five stages from a
 * *Kios* to a *Kantor Pusat*, and buy its decorations. Spending coins never lowers the points: the tier, the leaderboard
 * and *Bintang KPM* read the points, never the coins.
 *
 * Pure functions over one member's year, so every number is decided here and tested here; the service reads and writes.
 */
export const OFFICE_GAME = {
  /** Coins one tap of *Bangun* lays (fewer when fewer are left). */
  STEP: 5,
  /** The opening gift, once a year, with the intro sheet's *Ambil +10 coin & main*. */
  STARTER: 10,
  /** Coming back after ≥ `RETURN_AFTER_DAYS` days without a log: once a month. */
  RETURN_BONUS: 5,
  RETURN_AFTER_DAYS: 7,
  /** Days without a log: 1–2 *Berdebu* (a warning), 3–6 *Kotor* (−1 coin a day), 7+ *Perlu perbaikan* (building locked). */
  DUSTY_FROM: 1,
  DIRTY_FROM: 3,
  BROKEN_FROM: 7,
  /** Every `DROP_EVERY` days without a log the office goes down one stage and keeps half that stage's coins. */
  DROP_EVERY: 30,
} as const;

/** The five stages; `cost` is the coins that build it from the one before. */
export const OFFICE_STAGES = [
  { code: 'KIOS', name: 'Kios', cost: 0 },
  { code: 'RUKO', name: 'Ruko', cost: 10 },
  // Owner, 24 Dec 2026: harder from Ruko on (was 40 / 100 / 200): 840 coins to Kantor Pusat, some 4–5 months of steady work.
  { code: 'KANTOR', name: 'Kantor', cost: 80 },
  { code: 'CABANG', name: 'Kantor Cabang', cost: 250 },
  { code: 'PUSAT', name: 'Kantor Pusat', cost: 500 },
] as const;
export const LAST_STAGE = OFFICE_STAGES.length - 1;

/** The decorations, cheapest first; `min` is the stage (index) the office must have reached this year. */
export const OFFICE_DECOS = [
  { code: 'papan', name: 'Papan nama', price: 5, min: 1 },
  { code: 'pot', name: 'Pot bunga', price: 10, min: 1 },
  { code: 'bangku', name: 'Bangku taman', price: 15, min: 1 },
  { code: 'taman', name: 'Taman', price: 20, min: 1 },
  { code: 'lampu', name: 'Lampu jalan', price: 25, min: 2 },
  { code: 'motor', name: 'Parkir motor', price: 30, min: 2 },
  { code: 'bendera', name: 'Bendera', price: 40, min: 2 },
  { code: 'kopi', name: 'Kedai kopi', price: 50, min: 2 },
  { code: 'mobil', name: 'Mobil kantor', price: 60, min: 2 },
  { code: 'hias', name: 'Lampu hias gedung', price: 70, min: 3 },
  { code: 'kolam', name: 'Air mancur', price: 80, min: 3 },
  { code: 'atap', name: 'Taman atap', price: 100, min: 3 },
  { code: 'gerbang', name: 'Gerbang kantor', price: 120, min: 3 },
] as const;
export type OfficeDeco = (typeof OFFICE_DECOS)[number]['code'];
export const OFFICE_DECO_CODES = OFFICE_DECOS.map((d) => d.code) as OfficeDeco[];

export type OfficeCondition = 'clean' | 'dusty' | 'dirty' | 'broken';

/** A member's year in the game, as stored. */
export interface OfficeState {
  stage: number;
  /** The highest stage reached this year: what unlocks decorations, never lowered by a drop. */
  best: number;
  /** Coins laid toward the next stage. */
  built: number;
  /** Coins spent on building and decorations. */
  spent: number;
  /** Coins lost to a dirty office. */
  lost: number;
  /** The opening gift and the come-back bonuses. */
  bonus: number;
  owned: OfficeDeco[];
  /** The day the intro was taken (the game starts then); `null` before. */
  startedOn: LocalDate | null;
  /** The last day whose upkeep was charged. */
  chargedThrough: LocalDate | null;
  /** The log day the last come-back bonus was paid for. */
  bonusFor: LocalDate | null;
  /** The last drop: the stage it fell from and the day; `null` once a log came after it. */
  dropped: { from: number; on: LocalDate } | null;
}

export const NEW_OFFICE: OfficeState = {
  stage: 0, best: 0, built: 0, spent: 0, lost: 0, bonus: 0, owned: [],
  startedOn: null, chargedThrough: null, bonusFor: null, dropped: null,
};

/** The coins to spend: this year's points, less what was spent and lost, plus the bonuses. Never below 0. */
export function coinsOf(points: number, s: OfficeState): number {
  return Math.max(0, points - s.spent - s.lost + s.bonus);
}

/** The last day the office was looked after: the last log, or the day the game started when that is later. */
function lastCared(s: OfficeState, lastLog: LocalDate | null): LocalDate | null {
  if (!s.startedOn) return null;
  return lastLog && lastLog > s.startedOn ? lastLog : s.startedOn;
}

/**
 * **Days without a log**, as the office counts them: the full days after the last log (or the game's start) that are
 * over. Today never counts until it ends, and a log today makes it `0`.
 */
export function idleDays(s: OfficeState, lastLog: LocalDate | null, today: LocalDate): number {
  const cared = lastCared(s, lastLog);
  if (!cared || cared >= today) return 0;
  return Math.max(0, daysApart(cared, today) - 1);
}

export function conditionOf(idle: number): OfficeCondition {
  if (idle >= OFFICE_GAME.BROKEN_FROM) return 'broken';
  if (idle >= OFFICE_GAME.DIRTY_FROM) return 'dirty';
  if (idle >= OFFICE_GAME.DUSTY_FROM) return 'dusty';
  return 'clean';
}

/**
 * **The upkeep owed up to today, charged once** (owner 18 Dec: *"termotivasi main sekaligus ga sebel kalau kalah"*):
 * - every day without a log from the third on costs 1 coin, whether or not the game was opened in between — from the coins first, then from the coins laid toward the
 *   next stage;
 * - every 30th such day the office goes down one stage (never below *Kios*) and keeps half that stage's coins laid;
 * - a log after ≥ 7 days away pays +5, once a month.
 * Days already charged (`chargedThrough`) are never charged again. Decorations and points are never touched.
 */
export function settleUpkeep(points: number, s: OfficeState, logged: readonly LocalDate[], today: LocalDate): OfficeState {
  if (!s.startedOn) return s;
  const next: OfficeState = { ...s };
  const days = [...logged].filter((d) => d <= today).sort();
  const lastLog = days.length ? days[days.length - 1] : null;

  // The come-back bonus: every log that came after a gap of ≥ 7 days inside the game, not yet paid, at most once a month.
  // Each log is weighed against the log before it, so a second log before the game is opened does not hide the first.
  let prior: LocalDate = s.startedOn;
  for (const d of days) {
    if (d <= s.startedOn) continue;
    const paidThisMonth = next.bonusFor !== null && next.bonusFor.slice(0, 7) === d.slice(0, 7);
    if ((next.bonusFor === null || d > next.bonusFor) && !paidThisMonth && daysApart(prior, d) - 1 >= OFFICE_GAME.RETURN_AFTER_DAYS) {
      next.bonus += OFFICE_GAME.RETURN_BONUS;
      next.bonusFor = d;
    }
    prior = d;
  }
  if (lastLog && next.dropped && lastLog > next.dropped.on) next.dropped = null;

  // Every day over and not yet charged, counted from the last log on or before it (or the game's start).
  const lastOver = addDays(today, -1);
  let day = next.chargedThrough && next.chargedThrough >= s.startedOn ? addDays(next.chargedThrough, 1) : s.startedOn;
  let at = 0;
  let cared: LocalDate = s.startedOn;
  for (; day <= lastOver; day = addDays(day, 1)) {
    while (at < days.length && days[at] <= day) { if (days[at] > cared) cared = days[at]; at += 1; }
    const idle = daysApart(cared, day);
    if (idle < OFFICE_GAME.DIRTY_FROM) continue;
    if (coinsOf(points, next) > 0) next.lost += 1;
    else if (next.built > 0) next.built -= 1;
    if (idle % OFFICE_GAME.DROP_EVERY === 0 && next.stage > 0) {
      const from = next.stage;
      next.stage -= 1;
      next.built = Math.floor(OFFICE_STAGES[from].cost / 2);
      next.dropped = { from, on: day };
    }
  }
  if (!next.chargedThrough || lastOver > next.chargedThrough) next.chargedThrough = lastOver;
  return next;
}

/** Why a tap is refused, if it is. */
export type OfficeRefusal = 'notStarted' | 'started' | 'broken' | 'noCoins' | 'finished' | 'owned' | 'tooEarly';

/** *Bangun*: lays up to `STEP` coins toward the next stage; a full stage moves the office up. */
export function build(points: number, s: OfficeState, idle: number): { state: OfficeState; used: number; leveledUp: boolean } | OfficeRefusal {
  if (!s.startedOn) return 'notStarted';
  if (s.stage >= LAST_STAGE) return 'finished';
  if (conditionOf(idle) === 'broken') return 'broken';
  const cost = OFFICE_STAGES[s.stage + 1].cost;
  const used = Math.min(OFFICE_GAME.STEP, coinsOf(points, s), cost - s.built);
  if (used <= 0) return 'noCoins';
  const next: OfficeState = { ...s, spent: s.spent + used, built: s.built + used };
  const leveledUp = next.built >= cost;
  if (leveledUp) {
    next.stage += 1;
    next.built = 0;
    next.best = Math.max(next.best, next.stage);
  }
  return { state: next, used, leveledUp };
}

/** *Beli*: a decoration not owned, unlocked by the best stage reached, paid in full. */
export function buy(points: number, s: OfficeState, idle: number, code: OfficeDeco): OfficeState | OfficeRefusal {
  const deco = OFFICE_DECOS.find((d) => d.code === code)!;
  if (!s.startedOn) return 'notStarted';
  if (s.owned.includes(deco.code)) return 'owned';
  if (s.best < deco.min) return 'tooEarly';
  if (conditionOf(idle) === 'broken') return 'broken';
  if (coinsOf(points, s) < deco.price) return 'noCoins';
  return { ...s, owned: [...s.owned, deco.code], spent: s.spent + deco.price };
}

/** The intro's *Ambil +10 coin & main*: starts the game on `today`, once a year. */
export function start(s: OfficeState, today: LocalDate): OfficeState | OfficeRefusal {
  if (s.startedOn) return 'started';
  return { ...s, startedOn: today, chargedThrough: addDays(today, -1), bonus: s.bonus + OFFICE_GAME.STARTER };
}
