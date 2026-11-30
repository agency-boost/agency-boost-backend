import { InvalidRequestException } from '@/common/errors/domain.exception';
import { plainText } from '@/common/validation/plain-text';
import {
  LEAD_AGE, LEAD_GENDERS, PROPOSAL, PROPOSAL_INSURED_RELATIONS,
  type LeadGender, type ProposalInsuredRelation,
} from '@/domain/constants';
import { ageToday, wholeYearsBetween } from '@/modules/leads/lead-age';
import type { ProposalClient } from './proposal-client';
import { checkedAge, type ItemInsured } from './proposal-items';
import { PROPOSAL_REFUSALS } from './proposals.messages';

/**
 * **② *Data*: who is insured, and what prices them** (P19.38-T2 AC-2; ADR-0297 §4; the 26 Nov package's R2 step ②).
 *
 * The lead is the policy holder (*pemegang polis*); **the age, the gender and *Merokok* belong to the *Tertanggung***:
 * *Diri sendiri* (the lead), *Pasangan*, *Anak* or *Lainnya*, anyone but the lead with a name. The age at the next
 * birthday **or** the birth date is typed — the other is worked out on the office's day (Asia/Jakarta). One per proposal,
 * every product priced for them; prefilled from the lead's last proposal and **never stored on the lead** (the 11 Nov
 * rule, ADR-0254 §1). Pure, so each rule is a unit test (`proposal-insured.spec.ts`).
 */

/** The insured, as `proposals.insured` stores it. */
export interface ProposalInsured {
  /** `client` is *Diri sendiri*: the lead. */
  relation: ProposalInsuredRelation;
  /** `null` for *Diri sendiri* (the lead's name is the client's); the spouse's, the child's or the person's otherwise. */
  name: string | null;
  /** The age at the next birthday on `ageSetOn`. */
  age: number;
  /** The office's day (`YYYY-MM-DD`) the age was entered or worked out; the prefill moves it up from here. */
  ageSetOn: string;
  /** Where the agent typed a birth date (`YYYY-MM-DD`): the age is worked out from it; `null` where an age was typed. */
  birthDate: string | null;
  gender: LeadGender;
  /** *Merokok*, always asked; changes a premium only where the table has smoker rates (R2; Case 7). */
  smoker: boolean;
}

/** What a write may send of ② *Data*. */
export interface InsuredInput {
  relation?: unknown;
  name?: unknown;
  age?: unknown;
  birthDate?: unknown;
  gender?: unknown;
  smoker?: unknown;
}

const SAY = PROPOSAL_REFUSALS.VALIDATION_FAILED;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

function refuse(field: string): never {
  throw new InvalidRequestException(SAY.insuredShape({ field }), { field });
}

/** A real calendar day, `YYYY-MM-DD`. */
export function isCalendarDay(value: string): boolean {
  const m = DAY.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/**
 * **The age at the next birthday on `today`** (R2: *"fill one; the other is computed, Asia/Jakarta"*): the whole years
 * from the birth date to today, plus one. Born 14 May 1991, on 26 November 2026: 35 whole years, so **36** (Case 3).
 */
export function ageAtNextBirthday(birthDate: string, today: string): number {
  return wholeYearsBetween(birthDate, today) + 1;
}

/**
 * **The insured a write leaves**: the stored one with what was sent laid over it.
 *
 * - *Tertanggung* (`relation`), *Diri sendiri* where neither says; anyone else needs a name (`400`, `insured.name`).
 * - **A birth date or an age.** A birth date sent works the age out (and keeps the date); an age sent clears a stored
 *   birth date — the agent typed the age instead. Out of 1–100 either way is `422 LEAD_AGE_OUT_OF_RANGE`.
 * - The gender is required; *Merokok* is `false` until said.
 * - An age that changes is dated today; one unchanged keeps its day. A birth date's age is always today's.
 */
export function insuredAfter(stored: ProposalInsured | null, input: InsuredInput, today: string): ProposalInsured {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) refuse('insured');
  const known = ['relation', 'name', 'age', 'birthDate', 'gender', 'smoker'];
  const unknown = Object.keys(input).find((key) => !known.includes(key) && (input as Record<string, unknown>)[key] !== undefined);
  if (unknown) refuse(`insured.${unknown}`);

  const relation = (input.relation ?? stored?.relation ?? 'client') as ProposalInsuredRelation;
  if (!(PROPOSAL_INSURED_RELATIONS as readonly unknown[]).includes(relation)) refuse('insured.relation');

  let name: string | null = null;
  if (relation !== 'client') {
    const sent = input.name === undefined ? (stored?.relation === relation ? stored.name : null) : input.name;
    if (sent !== null && typeof sent !== 'string') refuse('insured.name');
    const clean = sent === null ? '' : plainText(sent);
    if (clean.length === 0) throw new InvalidRequestException(SAY.insuredNeedsName, { field: 'insured.name' });
    if (clean.length > PROPOSAL.INSURED_NAME_MAX) {
      throw new InvalidRequestException(SAY.insuredName({ max: PROPOSAL.INSURED_NAME_MAX }), { field: 'insured.name' });
    }
    name = clean;
  }

  let birthDate: string | null;
  let age: number | null;
  if (input.birthDate !== undefined && input.birthDate !== null) {
    if (typeof input.birthDate !== 'string' || !isCalendarDay(input.birthDate) || input.birthDate > today) {
      throw new InvalidRequestException(SAY.birthDate, { field: 'insured.birthDate' });
    }
    birthDate = input.birthDate;
    age = checkedAge(ageAtNextBirthday(birthDate, today), 'insured.birthDate');
  } else if (input.age !== undefined) {
    birthDate = null;
    age = checkedAge(input.age, 'insured.age');
  } else if (input.birthDate === null) {
    birthDate = null;
    age = stored?.age ?? null;
  } else {
    birthDate = stored?.birthDate ?? null;
    age = birthDate ? ageAtNextBirthday(birthDate, today) : stored?.age ?? null;
  }

  const gender = input.gender === undefined ? stored?.gender ?? null : input.gender;
  if (gender !== null && !(LEAD_GENDERS as readonly unknown[]).includes(gender)) refuse('insured.gender');
  if (age === null || gender === null) {
    throw new InvalidRequestException(SAY.insuredNeedsAgeAndGender, { field: age === null ? 'insured.age' : 'insured.gender' });
  }
  const smoker = input.smoker === undefined ? stored?.smoker ?? false : input.smoker;
  if (typeof smoker !== 'boolean') refuse('insured.smoker');

  const ageSetOn = stored && stored.age === age && stored.ageSetOn && !birthDate ? stored.ageSetOn : today;
  return { relation, name, age, ageSetOn, birthDate, gender: gender as LeadGender, smoker };
}

/**
 * **The insured a proposal holds** — its own (since P19.38), or, on a proposal made before it, **the client** as step 1
 * entered them: *Diri sendiri*, their age and gender, not a smoker. `null` while neither is known (a draft just made).
 */
export function insuredOfProposal(doc: { insured?: ProposalInsured | null; client: Pick<ProposalClient, 'age' | 'ageSetOn' | 'gender'> }): ProposalInsured | null {
  if (doc.insured) return { ...doc.insured, birthDate: doc.insured.birthDate ?? null, smoker: doc.insured.smoker ?? false };
  const { age, ageSetOn, gender } = doc.client;
  if (age === null || age === undefined || !gender) return null;
  return { relation: 'client', name: null, age, ageSetOn: ageSetOn ?? '', birthDate: null, gender, smoker: false };
}

/**
 * **The insured a new proposal for the same lead starts from** (R2: *"prefilled from the lead's last proposal"*; Case 1):
 * the last one's insured, **its age today** — from the birth date where one was typed, else moved up by the whole years
 * since it was entered (`ageToday`, ADR-0254 §4). Held to `LEAD_AGE.MAX`.
 */
export function insuredPrefillOf(last: ProposalInsured, today: string): ProposalInsured {
  const age = last.birthDate ? ageAtNextBirthday(last.birthDate, today) : ageToday(last.age, last.ageSetOn || null, today) ?? last.age;
  return { ...last, age: Math.min(age, LEAD_AGE.MAX), ageSetOn: today };
}

/**
 * **What the client's age and gender read once the insured is known**: the insured's where the lead is insured
 * (*Diri sendiri*), so the PDF's *Bapak* / *Ibu* and every reader of `client` agree; left as they were otherwise — the
 * policy holder's own age is not asked (R2).
 */
export function clientWith(client: ProposalClient, insured: ProposalInsured): ProposalClient {
  if (insured.relation !== 'client') return client;
  return { ...client, age: insured.age, ageSetOn: insured.ageSetOn, gender: insured.gender };
}

/** **An item's *Tertanggung*, from the proposal's** (ADR-0255 §2's shape): the client's own fields stay empty. */
export function itemInsuredOf(insured: ProposalInsured): ItemInsured {
  if (insured.relation === 'client') return { relation: 'client', name: null, age: null, gender: null };
  return { relation: insured.relation, name: insured.name, age: insured.age, gender: insured.gender };
}

/** Two insured the same, as a write compares them. */
export function sameInsured(a: ProposalInsured | null, b: ProposalInsured | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
