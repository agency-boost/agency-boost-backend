import type { Model } from 'mongoose';
import type { UserDocument } from './user.schema';

/** What a form or an invite says about when the agent code was issued: the day (owner, 24 Dec 2026), or only a month. */
export interface CodeIssued {
  codeIssuedOn?: string | null;
  companyJoinMonth?: string | null;
}

/**
 * **The one rule for writing the code's day and month onto an account** (owner, 24 Dec 2026): a day brings its month; a
 * month alone is written, and drops the account's day (`accountDay`) when that day is of another month — a stale day
 * would outrank the month wherever the account is read. Nothing given: nothing to write.
 */
export function codeIssuedSet(
  given: CodeIssued, accountDay?: string | null,
): { companyJoinMonth?: string; codeIssuedOn?: string | null } {
  if (given.codeIssuedOn) return { codeIssuedOn: given.codeIssuedOn, companyJoinMonth: given.codeIssuedOn.slice(0, 7) };
  const month = given.companyJoinMonth;
  if (!month) return {};
  return accountDay && accountDay.slice(0, 7) !== month ? { companyJoinMonth: month, codeIssuedOn: null } : { companyJoinMonth: month };
}

/**
 * **What a form gave about the code, onto an account that knows less** (a global record, ADR-0002): written where the
 * account has no month, or has the same month and no day yet. An account's own day or another month is never
 * overwritten: the person's word, or the office's on the member page, stands.
 */
export async function fillCodeIssued(users: Model<UserDocument>, userId: string, given: CodeIssued): Promise<void> {
  const fields = codeIssuedSet(given);
  if (!fields.companyJoinMonth) return;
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

