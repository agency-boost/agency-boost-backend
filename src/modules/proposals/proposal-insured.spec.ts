import { DomainException, InvalidRequestException } from '@/common/errors/domain.exception';
import {
  ageAtNextBirthday, clientWith, insuredAfter, insuredOfProposal, insuredPrefillOf, isCalendarDay, itemInsuredOf, type ProposalInsured,
} from './proposal-insured';
import { EMPTY_CLIENT_DETAILS } from './proposal-client';

const TODAY = '2026-11-26';
const SELF: ProposalInsured = { relation: 'client', name: null, age: 36, ageSetOn: '2026-11-20', birthDate: null, gender: 'male', smoker: false };

/**
 * **② *Data*** (P19.38-T2 AC-2; ADR-0297 §4; the 26 Nov package's R2 step ②, Cases 1, 2b, 3, 7): who is insured, the age
 * or the birth date — the other worked out on the office's day — the gender and *Merokok*; never the lead's.
 */
describe('P19.38 proposal-insured', () => {
  it('P19.38-T2 AC-2 Case 3: born 14 May 1991 is 36 at the next birthday on 26 November 2026', () => {
    expect(ageAtNextBirthday('1991-05-14', TODAY)).toBe(36);
    // The birthday not yet come this year: still the same next-birthday age the day before it.
    expect(ageAtNextBirthday('1991-11-27', TODAY)).toBe(35);
    expect(ageAtNextBirthday('1991-11-26', TODAY)).toBe(36);
    const written = insuredAfter(null, { birthDate: '1991-05-14', gender: 'male' }, TODAY);
    expect(written).toEqual({ relation: 'client', name: null, age: 36, ageSetOn: TODAY, birthDate: '1991-05-14', gender: 'male', smoker: false });
  });

  it('P19.38-T2 AC-2 an age typed clears the birth date; neither keeps what was stored', () => {
    const withDate = insuredAfter(null, { birthDate: '1991-05-14', gender: 'male' }, TODAY);
    const typed = insuredAfter(withDate, { age: 40 }, TODAY);
    expect(typed).toMatchObject({ age: 40, birthDate: null });
    expect(insuredAfter(withDate, { smoker: true }, '2027-06-01')).toMatchObject({ age: 37, birthDate: '1991-05-14', smoker: true });
    expect(insuredAfter(SELF, { smoker: true }, TODAY)).toMatchObject({ age: 36, ageSetOn: '2026-11-20' });
  });

  it('P19.38-T2 AC-2 Case 2b: anyone but the lead needs a name; the lead takes none', () => {
    expect(insuredAfter(null, { relation: 'child', name: '  ALYA ', age: 8, gender: 'female' }, TODAY))
      .toMatchObject({ relation: 'child', name: 'ALYA', age: 8 });
    expect(insuredAfter(null, { relation: 'client', name: 'X', age: 30, gender: 'male' }, TODAY).name).toBeNull();
    expect(() => insuredAfter(null, { relation: 'spouse', age: 30, gender: 'female' }, TODAY)).toThrow(InvalidRequestException);
    // Switching *Tertanggung* asks the new person's name again.
    const child = insuredAfter(null, { relation: 'child', name: 'ALYA', age: 8, gender: 'female' }, TODAY);
    expect(() => insuredAfter(child, { relation: 'spouse' }, TODAY)).toThrow(InvalidRequestException);
  });

  it('P19.38-T2 AC-2 refuses what it cannot take, naming the field', () => {
    const field = (fn: () => unknown) => {
      try { fn(); } catch (err) { return { code: (err as DomainException).code, details: (err as DomainException).details }; }
      return null;
    };
    expect(field(() => insuredAfter(null, { age: 30 }, TODAY))).toMatchObject({ details: { field: 'insured.gender' } });
    expect(field(() => insuredAfter(null, { gender: 'male' }, TODAY))).toMatchObject({ details: { field: 'insured.age' } });
    expect(field(() => insuredAfter(null, { relation: 'pet', age: 3, gender: 'male' }, TODAY))).toMatchObject({ details: { field: 'insured.relation' } });
    expect(field(() => insuredAfter(null, { birthDate: '2027-01-01', gender: 'male' }, TODAY))).toMatchObject({ details: { field: 'insured.birthDate' } });
    expect(field(() => insuredAfter(null, { birthDate: '1991-02-30', gender: 'male' }, TODAY))).toMatchObject({ details: { field: 'insured.birthDate' } });
    expect(field(() => insuredAfter(null, { age: 30, gender: 'male', smoker: 'ya' }, TODAY))).toMatchObject({ details: { field: 'insured.smoker' } });
    expect(field(() => insuredAfter(null, { age: 30, gender: 'male', height: 170 } as never, TODAY))).toMatchObject({ details: { field: 'insured.height' } });
    // Out of 1–100, by age or by birth date: the lead's age refusal.
    expect(field(() => insuredAfter(null, { age: 101, gender: 'male' }, TODAY))).toMatchObject({ code: 'LEAD_AGE_OUT_OF_RANGE' });
    expect(field(() => insuredAfter(null, { birthDate: '1900-01-01', gender: 'male' }, TODAY))).toMatchObject({ code: 'LEAD_AGE_OUT_OF_RANGE' });
  });

  it('P19.38-T2 AC-2 Case 1: the next proposal starts from the last one — the age today', () => {
    expect(insuredPrefillOf({ ...SELF, ageSetOn: '2025-11-20' }, TODAY)).toMatchObject({ age: 37, ageSetOn: TODAY });
    expect(insuredPrefillOf({ ...SELF, birthDate: '1991-05-14', age: 30 }, TODAY)).toMatchObject({ age: 36 });
  });

  it('P19.38 a proposal made before reads its client as the insured; the lead is mirrored only when insured', () => {
    const client = { name: 'Budi Contoh', age: 36, ageSetOn: '2026-11-20', gender: 'male' as const, details: EMPTY_CLIENT_DETAILS };
    expect(insuredOfProposal({ client })).toMatchObject({ relation: 'client', age: 36, smoker: false });
    expect(insuredOfProposal({ client: { ...client, age: null } })).toBeNull();
    expect(clientWith({ ...client, age: null, gender: null }, SELF)).toMatchObject({ age: 36, gender: 'male' });
    const child: ProposalInsured = { ...SELF, relation: 'child', name: 'ALYA', age: 8, gender: 'female' };
    expect(clientWith({ ...client, age: null, gender: null }, child)).toMatchObject({ age: null, gender: null });
    expect(itemInsuredOf(SELF)).toEqual({ relation: 'client', name: null, age: null, gender: null });
    expect(itemInsuredOf(child)).toEqual({ relation: 'child', name: 'ALYA', age: 8, gender: 'female' });
  });

  it('P19.38 a calendar day is a real one', () => {
    expect(isCalendarDay('2024-02-29')).toBe(true);
    expect(isCalendarDay('2025-02-29')).toBe(false);
    expect(isCalendarDay('2025-2-1')).toBe(false);
  });
});
