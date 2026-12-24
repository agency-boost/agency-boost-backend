import { addDays, isLocalDate, type LocalDate } from '@/common/time/local-day';
import type { Sentence } from '@/common/i18n/sentence';
import { JOINING_REFUSALS } from './joining.messages';

/**
 * **A person's join date in an office, and who it makes them** (ADR-0169, P18.8-T2).
 *
 * `memberships.joinDate` is an office date the leader gives when the person is added or approved, the office's today
 * by default. `memberships.joinedAs` is decided from it **once**, when it is first set, and nothing recomputes it: a
 * later correction of the date does not reclassify. Documented once in the metric registry
 * and pinned by `joining.spec.ts`; the frontend re-declares none of it.
 */
export const JOINING = {
  /**
   * **A new hire joined no more than this many days before the office's today** when their join date was set
   * (ADR-0169 §3): 90 days back is `new_hire`, 91 is `existing_agent`. The 3M window's length, kept apart from the
   * office's `activationWindowDays` because it is not an office's to change.
   */
  NEW_HIRE_MAX_DAYS_BACK: 90,
  /**
   * **A new hire's agent code was issued no more than this many months before the month they join** (owner, 23 Dec 2026;
   * waiting for Ko Stefan): read with the month the code was issued, `joinedAsFor`.
   */
  NEW_HIRE_MONTHS: 12,
  /**
   * **The earliest join date anybody may give.** An existing agent may have joined decades ago, so there is no
   * bound but a sane one: a date before this is a mistyped year, not a career.
   */
  EARLIEST_JOIN_DATE: '1980-01-01',
} as const;

/**
 * **A leader's invite to somebody who is not in the office yet** (ADR-0170 §2, P18.8-T3 AC-2). Documented once in
 * the metric registry and pinned by `joining.spec.ts`.
 */
export const INVITES = {
  /**
   * **An invite may be accepted for this many days** from when it was made, or last resent: 14. *Resend* gives it a
   * new link and 14 days more; past them it reads *Invite expired* and its link opens nothing.
   */
  EXPIRY_DAYS: 14,
  /** The longest name the form takes, once trimmed: a person's full name, never a paragraph. */
  NAME_MAX: 120,
} as const;

/**
 * **Search, never browse** (ADR-0291 §3; P19.32-T2; UI-232 (24 Nov)): how a newcomer finds their KPM and, inside it, their
 * leader. A search answers only once something is typed — `MIN_QUERY` characters after trimming — and never more than
 * `MAX_SUGGESTIONS` rows, so no request lists every KPM, or every leader of a KPM. Enforced on the server
 * (`OnboardingService.searchKpms`, `leaders`); documented once in the metric registry and pinned
 * by `joining.spec.ts`.
 */
export const JOIN_SEARCH = {
  /** *1 huruf langsung menampilkan saran*: the first letter is enough; nothing typed answers nothing. */
  MIN_QUERY: 1,
  /** *Maks. 5 saran*. */
  MAX_SUGGESTIONS: 5,
} as const;

/**
 * **A KPM's office staff, invited as admins by email** (ADR-0291 §4; P19.32-T3; UI-221 (24 Nov)): the link works for
 * `EXPIRY_DAYS`, as a leader's invite does, and *Kirim ulang* gives it a new link and the days again. Documented once in
 * the metric registry and pinned by `joining.spec.ts`.
 */
export const STAFF_INVITES = {
  /** The link's lifetime, from when it was sent or last sent again: 14 days, `INVITES.EXPIRY_DAYS`. */
  EXPIRY_DAYS: 14,
  /** *Nama* as typed, at most: a person's full name, `INVITES.NAME_MAX`. */
  NAME_MAX: 120,
} as const;

/**
 * **Sign-ups from one address** (the P18.8 exit review, L2): `POST /auth/register` — on an invite's link or without
 * one — is limited per client address, as an invite link's banner is, so one place cannot script accounts or walk a
 * list of agent codes against `AGENT_CODE_TAKEN`. Twenty an hour lets an office's onboarding session sign up on one
 * Wi-Fi and stops a script within minutes. Documented once in the metric registry and pinned
 * by `joining.spec.ts`.
 */
export const REGISTRATION = {
  /** Sign-up attempts one client address may make in a window, refused or not. */
  MAX_PER_ADDRESS: 20,
  /** The window: one hour. */
  WINDOW_SECONDS: 60 * 60,
} as const;

/**
 * **Opening an invite link from one address** (ADR-0291 §1, OD-501; P19.32-T1, T3): `GET /join/invite` — a leader's
 * link — and `GET /staff-invites/:token` — a staff admin's — are public, since the person opening one may have no
 * account yet, so each is limited per client address, sixty openings an hour, as an invite's banner is. The sixty-first
 * in the hour is `429 AUTH_RATE_LIMITED`. Documented once in the metric registry and pinned by
 * `joining.spec.ts`.
 */
export const JOIN_LINK_READS = {
  /** Openings of one kind of invite link one client address may make in a window. */
  MAX_PER_ADDRESS: 60,
  /** The window: one hour. */
  WINDOW_SECONDS: 60 * 60,
} as const;

/**
 * **Redeeming a leader's code from one account** (P4-T13): `POST /join/redeem` is limited per signed-in account. The
 * code space is 32⁶ and a right guess joins a stranger's unit; somebody opening a link from a WhatsApp message gets it
 * wrong twice, not twenty times. Documented once in the metric registry and pinned by
 * `joining.spec.ts`.
 */
export const LEADER_CODE_REDEEMS = {
  /** Redeem attempts one account may make in a window, refused or not. */
  MAX_PER_ACCOUNT: 20,
  /** The window: one hour. */
  WINDOW_SECONDS: 60 * 60,
} as const;

/**
 * **3M activation** (ADR-0171 §2, ADR-0173; P18.8-T6). Documented once in the metric registry
 * (*3M activation*) and pinned by `activation-3m.spec.ts`; the frontend re-declares none of it.
 *
 * *Changed 2026-11-08 (ADR-0233, OD-288): `WINDOW_MONTHS` — the rolling twelve months `/new-hires` listed — is retired.
 * The page lists a calendar year (`newHiresYear`), which needs no number.*
 */
export const ACTIVATION_3M = {
  /**
   * **The last day a first sale activates a new hire**, counted from the join date as day 1: a first sale on day 90
   * is *activated*, on day 91 it is not. The client's *"first sale by day 90"*; not the office's `activationWindowDays`,
   * which paces the checklist and is the office's to change, and not `JOINING.NEW_HIRE_MAX_DAYS_BACK`, which classifies.
   */
  DAYS: 90,
} as const;

/** `memberships.joinedAs` (ADR-0169 §3). The screens say *New hire* and *Existing agent*. */
export const JOINED_AS = ['new_hire', 'existing_agent'] as const;
export type JoinedAs = (typeof JOINED_AS)[number];

/** A company join month as `users.companyJoinMonth` stores it, `YYYY-MM`. */
const COMPANY_JOIN_MONTH = /^\d{4}-\d{2}$/;

/** A real `YYYY-MM-DD` day, as a plain test: `isLocalDate` narrows, and a month must still read as a string after it. */
const isDay = (value: string): boolean => isLocalDate(value);

/**
 * **Who somebody is when they join an office** (ADR-0169 §3, amended by ADR-0264 and by the owner on 23 Dec 2026:
 * *"rekrutan baru = kode terbit ≤ 12 bulan"*, replacing the client's *"joined the company this year"* of 17 November;
 * **waiting for Ko Stefan's confirmation**):
 *
 * - **with the day the agent code was issued on file** (`users.codeIssuedOn`, owner 24 Dec 2026): `new_hire` when that
 *   day is **no more than 12 months before the join date** — the same day a year back counts, both ends included, so a
 *   code issued on 24 December 2025 makes a new hire of somebody joining on 24 December 2026 and one issued on the 23rd
 *   does not. A day after the join date (a leader's join date set years back) is an existing agent;
 * - **with only the month on file** (`users.companyJoinMonth`, written before the day was asked): the same rule in whole
 *   months — a code issued in November 2025 makes a new hire of somebody joining in November 2026, October 2025 does not;
 * - **with neither**: the 90-day rule — `new_hire` when the join date is no more than `JOINING.NEW_HIRE_MAX_DAYS_BACK`
 *   days before today.
 *
 * A roster import and a KPM's Owner never reach here: they are `existing_agent`, forced (ADR-0169 §6, ADR-0264 §1).
 *
 * Office dates and a month compared as strings — `YYYY-MM-DD` and `YYYY-MM` sort as the calendar does — so no instant and
 * no zone is involved here.
 */
export function joinedAsFor(joinDate: LocalDate, today: LocalDate, codeIssued: string | null = null): JoinedAs {
  if (codeIssued !== null && isDay(codeIssued)) {
    const earliest = `${Number(joinDate.slice(0, 4)) - JOINING.NEW_HIRE_MONTHS / 12}${joinDate.slice(4)}`;
    return codeIssued >= earliest && codeIssued <= joinDate ? 'new_hire' : 'existing_agent';
  }
  if (codeIssued !== null && COMPANY_JOIN_MONTH.test(codeIssued)) {
    const join = joinDate.slice(0, 7);
    const back = Number(join.slice(0, 4)) * 12 + Number(join.slice(5, 7)) - 1 - JOINING.NEW_HIRE_MONTHS;
    const earliest = `${Math.floor(back / 12)}-${String((back % 12) + 1).padStart(2, '0')}`;
    return codeIssued >= earliest && codeIssued <= join ? 'new_hire' : 'existing_agent';
  }
  return joinDate >= addDays(today, -JOINING.NEW_HIRE_MAX_DAYS_BACK) ? 'new_hire' : 'existing_agent';
}

/**
 * **Where 3M and a recruit's month start** (owner, 23 Dec 2026: two clocks): the day the code was issued where it is on
 * file, else the join date. The activation checklist and the +20 keep the join date.
 */
export function threeMStart(member: { codeIssuedOn?: string | null; joinDate?: string | null }): LocalDate {
  return (member.codeIssuedOn ?? member.joinDate) as LocalDate;
}

/**
 * **`memberships.codeIssuedOn` for what is on file about the code**: the day itself where one is given (owner,
 * 24 Dec 2026), the month's 1st where only the month is — an estimate — or `null` for neither.
 */
export function codeIssuedOnFor(issued: string | null | undefined): LocalDate | null {
  if (typeof issued !== 'string') return null;
  if (isLocalDate(issued)) return issued;
  return COMPANY_JOIN_MONTH.test(issued) ? `${issued}-01` : null;
}

/**
 * **What is wrong with a join date a leader gave**, or `null` when nothing is: a real calendar day, not after the
 * office's today, and not before `JOINING.EARLIEST_JOIN_DATE`. The sentence names the field, as the shared envelope's
 * other refusals do, in both languages (P18.10-T5 AC-3).
 */
export function joinDateViolation(value: unknown, today: LocalDate): Sentence<'VALIDATION_FAILED'> | null {
  if (!isLocalDate(value)) return JOINING_REFUSALS.VALIDATION_FAILED.notADate;
  if (value > today) return JOINING_REFUSALS.VALIDATION_FAILED.afterToday;
  if (value < JOINING.EARLIEST_JOIN_DATE) {
    return JOINING_REFUSALS.VALIDATION_FAILED.beforeEarliest({ year: JOINING.EARLIEST_JOIN_DATE.slice(0, 4) });
  }
  return null;
}
