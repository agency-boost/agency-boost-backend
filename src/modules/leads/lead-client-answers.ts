import { HttpStatus } from '@nestjs/common';
import { DomainException, InvalidRequestException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { LEAD_AGE, LEAD_GENDERS, type LeadGender } from '@/domain/constants';
import { FNA, FNA_JOBS, type FnaJob } from '@/domain/constants/fna';
import { ageToday, wholeYearsBetween } from './lead-age';
import { LEAD_REFUSALS } from './leads.messages';

/**
 * **The client's answers the two flows share, kept on the lead** (P19.42-T4 AC-3; ADR-0302 §6;
 * OD-618; §3 (2 Dec): *"Answering in one fills in the other"*; P0-1 (2 Dec)). *Umur* — the age at the next birthday
 * with the office's day it was set, or the date of birth it was worked out from — *Kelamin* and *Merokok*, written by
 * whichever flow answered last: Proposal ② when the insured is *Diri sendiri*, or the Financial Needs Analysis' *Tentang
 * klien*. **The latest answer wins.** Read by both: Proposal ② starts from it (`prefill`), the analysis' questions too.
 *
 * Supersedes ADR-0297 §4's *never stored on the lead* for these three (and ADR-0254 §1's for the age and gender) — the
 * lead's old `age`, `ageRecordedOn` and `gender` keys (5–12 November) stay unread: this is a new key, `clientAnswers`.
 * **The owner's alone**: written only by the lead's owner, answered only to them (a leader never reads a downline's
 * client's details), tenant-scoped like every lead read. Pure, so each rule is a unit test.
 */

export const LEAD_CLIENT_ANSWER_SOURCES = ['proposal', 'fna'] as const;
export type LeadClientAnswerSource = (typeof LEAD_CLIENT_ANSWER_SOURCES)[number];

/** As `leads.clientAnswers` stores it. */
export interface LeadClientAnswers {
  /** The age at the next birthday on `ageSetOn`; `null` until one is given. */
  age: number | null;
  /** The office's day (`YYYY-MM-DD`, Asia/Jakarta) the age was given or worked out. */
  ageSetOn: string | null;
  /** The date of birth the age was worked out from (*Umur*'s calendar), or `null` where the age was stepped. */
  birthDate: string | null;
  gender: LeadGender | null;
  smoker: boolean | null;
  /** *Tentang klien*'s *Status*, *Anak*, *Pekerjaan*, *Ada tanggungan* (R2, 14 Dec): the analysis' alone; `null` unanswered. */
  married: boolean | null;
  children: number | null;
  job: FnaJob | null;
  dependants: boolean | null;
  /** When the latest answer was given — what *"the latest wins"* compares. */
  setAt: Date;
  /** Which flow gave it. */
  from: LeadClientAnswerSource;
}

/** **What both flows read** (`GET /leads/:id`'s `clientAnswers`): the age as it is today. */
export interface LeadClientAnswersView {
  /** The age at the next birthday **today**: from the date of birth, else moved up by the years since it was set. */
  age: number | null;
  birthDate: string | null;
  gender: LeadGender | null;
  smoker: boolean | null;
  married: boolean | null;
  children: number | null;
  job: FnaJob | null;
  dependants: boolean | null;
  setAt: string;
  from: LeadClientAnswerSource;
}

/** What a write may send: any of them; the rest stays as stored. */
export interface LeadClientAnswersInput {
  age?: number | null;
  birthDate?: string | null;
  gender?: LeadGender | null;
  smoker?: boolean | null;
  married?: boolean | null;
  children?: number | null;
  job?: FnaJob | null;
  dependants?: boolean | null;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day, `YYYY-MM-DD`. */
function isCalendarDay(value: string): boolean {
  const m = DAY.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** An age, whole and within 1–100 — `422 LEAD_AGE_OUT_OF_RANGE` as a proposal's (ADR-0224 §7), else `400`. */
function checkedAge(age: unknown, field: string): number {
  if (typeof age !== 'number' || !Number.isInteger(age)) {
    throw new InvalidRequestException(LEAD_REFUSALS.VALIDATION_FAILED.ageShape, { field });
  }
  if (age < LEAD_AGE.MIN || age > LEAD_AGE.MAX) {
    throw new DomainException(ErrorCode.LEAD_AGE_OUT_OF_RANGE, LEAD_REFUSALS.LEAD_AGE_OUT_OF_RANGE.between({ min: LEAD_AGE.MIN, max: LEAD_AGE.MAX }),
      HttpStatus.UNPROCESSABLE_ENTITY, { min: LEAD_AGE.MIN, max: LEAD_AGE.MAX, field });
  }
  return age;
}

/** **The age at the next birthday on `today`** for a date of birth: whole years, plus one (born 14 May 1991, 26 Nov 2026: 36). */
export function ageNextBirthday(birthDate: string, today: string): number {
  return wholeYearsBetween(birthDate, today) + 1;
}

/**
 * **The answers a write leaves** — the stored ones with what was sent laid over them, dated `now`, from `from`.
 *
 * - **A date of birth** works the age out on `today` and is kept; **an age** clears a stored date of birth (the age was
 *   stepped instead). Either outside 1–100 is `422 LEAD_AGE_OUT_OF_RANGE`; a date that is not a day, or after today,
 *   `400`. An age that is unchanged keeps its day.
 * - *Kelamin* `male | female`, *Merokok* a boolean; `null` clears one.
 */
export function clientAnswersAfter(
  stored: LeadClientAnswers | null, input: LeadClientAnswersInput, today: string, from: LeadClientAnswerSource, now: Date,
): LeadClientAnswers {
  let age = stored?.age ?? null;
  let ageSetOn = stored?.ageSetOn ?? null;
  let birthDate = stored?.birthDate ?? null;
  if (input.birthDate !== undefined && input.birthDate !== null) {
    if (typeof input.birthDate !== 'string' || !isCalendarDay(input.birthDate) || input.birthDate > today) {
      throw new InvalidRequestException(LEAD_REFUSALS.VALIDATION_FAILED.birthDateShape, { field: 'birthDate' });
    }
    birthDate = input.birthDate;
    age = checkedAge(ageNextBirthday(birthDate, today), 'birthDate');
    ageSetOn = today;
  } else if (input.age !== undefined) {
    birthDate = null;
    if (input.age === null) {
      age = null;
      ageSetOn = null;
    } else {
      const next = checkedAge(input.age, 'age');
      // The age it already reads today keeps its day; another one is dated today.
      const unchanged = stored?.age != null && next === ageToday(stored.age, stored.ageSetOn, today);
      age = unchanged ? stored!.age : next;
      ageSetOn = unchanged ? stored!.ageSetOn ?? today : today;
    }
  } else if (input.birthDate === null) {
    birthDate = null;
  }
  const gender = input.gender === undefined ? stored?.gender ?? null : input.gender;
  if (gender !== null && !(LEAD_GENDERS as readonly unknown[]).includes(gender)) {
    throw new InvalidRequestException(LEAD_REFUSALS.VALIDATION_FAILED.genderShape, { field: 'gender' });
  }
  const smoker = input.smoker === undefined ? stored?.smoker ?? null : input.smoker;
  if (smoker !== null && typeof smoker !== 'boolean') {
    throw new InvalidRequestException(LEAD_REFUSALS.VALIDATION_FAILED.smokerShape, { field: 'smoker' });
  }
  const flag = (key: 'married' | 'dependants'): boolean | null => {
    const v = input[key] === undefined ? stored?.[key] ?? null : input[key];
    if (v !== null && typeof v !== 'boolean') throw new InvalidRequestException(LEAD_REFUSALS.VALIDATION_FAILED.fnaClientShape, { field: key });
    return v;
  };
  const married = flag('married');
  const dependants = flag('dependants');
  const children = input.children === undefined ? stored?.children ?? null : input.children;
  if (children !== null && (typeof children !== 'number' || !Number.isInteger(children) || children < 0 || children > FNA.CHILDREN_MAX)) {
    throw new InvalidRequestException(LEAD_REFUSALS.VALIDATION_FAILED.fnaClientShape, { field: 'children' });
  }
  const job = input.job === undefined ? stored?.job ?? null : input.job;
  if (job !== null && !(FNA_JOBS as readonly unknown[]).includes(job)) {
    throw new InvalidRequestException(LEAD_REFUSALS.VALIDATION_FAILED.fnaClientShape, { field: 'job' });
  }
  return { age, ageSetOn, birthDate, gender, smoker, married, children, job, dependants, setAt: now, from };
}

/** **The answers as both flows read them today** — `null` where the lead holds none. */
export function clientAnswersView(stored: LeadClientAnswers | null | undefined, today: string): LeadClientAnswersView | null {
  if (!stored) return null;
  const age = stored.birthDate ? ageNextBirthday(stored.birthDate, today) : ageToday(stored.age, stored.ageSetOn, today);
  return {
    age: age === null ? null : Math.min(age, LEAD_AGE.MAX),
    birthDate: stored.birthDate ?? null,
    gender: stored.gender ?? null,
    smoker: stored.smoker ?? null,
    married: stored.married ?? null,
    children: stored.children ?? null,
    job: stored.job ?? null,
    dependants: stored.dependants ?? null,
    setAt: new Date(stored.setAt).toISOString(),
    from: stored.from,
  };
}

/** Two answers the same, `setAt` and `from` aside: a write that changes nothing writes nothing. */
export function sameClientAnswers(a: LeadClientAnswers | null, b: LeadClientAnswers): boolean {
  return !!a && a.age === b.age && a.ageSetOn === b.ageSetOn && (a.birthDate ?? null) === b.birthDate
    && (a.gender ?? null) === b.gender && (a.smoker ?? null) === b.smoker
    && (a.married ?? null) === (b.married ?? null) && (a.children ?? null) === (b.children ?? null)
    && (a.job ?? null) === (b.job ?? null) && (a.dependants ?? null) === (b.dependants ?? null);
}
