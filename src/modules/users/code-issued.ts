import type { Model } from 'mongoose';
import type { UserDocument } from './user.schema';

/** What a form or an invite says about when the agent code was issued: the day (owner, 24 Dec 2026), or only a month. */
export interface CodeIssued {
  codeIssuedOn?: string | null;
  companyJoinMonth?: string | null;
}

/**
 * **The day and month to write onto an account** for what a form gave: the day with its month, a month alone, or `null`
 * for nothing given.
 */
export function codeIssuedFields(given: CodeIssued): { codeIssuedOn: string | null; companyJoinMonth: string } | null {
  if (given.codeIssuedOn) return { codeIssuedOn: given.codeIssuedOn, companyJoinMonth: given.codeIssuedOn.slice(0, 7) };
  return given.companyJoinMonth ? { codeIssuedOn: null, companyJoinMonth: given.companyJoinMonth } : null;
}

/**
 * **What a form gave about the code, onto an account that knows less** (a global record, ADR-0002): written where the
 * account has no month, or has the same month and no day yet. An account's own day or another month is never
 * overwritten: the person's word, or the office's on the member page, stands.
 */
export async function fillCodeIssued(users: Model<UserDocument>, userId: string, given: CodeIssued): Promise<void> {
  const fields = codeIssuedFields(given);
  if (!fields) return;
  const knowsLess = fields.codeIssuedOn
    ? { codeIssuedOn: null, companyJoinMonth: { $in: [null, fields.companyJoinMonth] } }
    : { companyJoinMonth: null };
  await users.updateOne({ _id: userId, ...knowsLess }, { $set: fields }).exec();
}

/** **What a placement's joining is told about the code**: the day where given, else the month, else nothing (the account's). */
export function joiningIssued(given: CodeIssued): { codeIssuedOn: string } | { companyJoinMonth: string } | Record<string, never> {
  if (given.codeIssuedOn) return { codeIssuedOn: given.codeIssuedOn };
  return given.companyJoinMonth ? { companyJoinMonth: given.companyJoinMonth } : {};
}

/**
 * **What to write for a month given alone, over an account that may hold a day** (owner, 24 Dec 2026): the month, and the
 * day cleared when it is of another month — a stale day would outrank the month wherever the account is read.
 */
export function monthAloneFields(month: string, accountDay: string | null | undefined): { companyJoinMonth: string; codeIssuedOn?: null } {
  return accountDay && accountDay.slice(0, 7) !== month ? { companyJoinMonth: month, codeIssuedOn: null } : { companyJoinMonth: month };
}
