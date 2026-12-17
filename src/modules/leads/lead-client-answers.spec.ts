import { ageNextBirthday, clientAnswersAfter, clientAnswersView, sameClientAnswers, type LeadClientAnswers } from './lead-client-answers';

const NOW = new Date('2026-12-04T03:00:00Z');
const TODAY = '2026-12-04';

/**
 * **P19.42-T4 AC-1, AC-3 — the client's answers' rules** (`lead-client-answers.ts`; OD-618): a date of birth or an age,
 * the age read as today's, an unchanged answer writing nothing.
 */
describe('P19.42-T4 the client’s answers kept on the lead', () => {
  const stored: LeadClientAnswers = {
    age: 36, ageSetOn: '2025-12-04', birthDate: null, gender: 'male', smoker: false,
    married: null, children: null, job: null, dependants: null, setAt: new Date('2025-12-04T03:00:00Z'), from: 'proposal',
  };

  it('P19.42-T4 AC-1 the age at the next birthday from a date of birth, on the office’s day', () => {
    expect(ageNextBirthday('1991-05-14', '2026-11-26')).toBe(36);
    expect(ageNextBirthday('1990-12-04', TODAY)).toBe(37);
    expect(ageNextBirthday('1990-12-05', TODAY)).toBe(36);
  });

  it('P19.42-T4 AC-3 reads the age as today’s: moved up by the whole years since it was set, or from the date of birth', () => {
    expect(clientAnswersView(stored, TODAY)).toMatchObject({ age: 37, gender: 'male', smoker: false, from: 'proposal' });
    expect(clientAnswersView({ ...stored, birthDate: '1990-12-05' }, TODAY)!.age).toBe(36);
    expect(clientAnswersView(null, TODAY)).toBeNull();
    expect(clientAnswersView({ ...stored, age: null, ageSetOn: null }, TODAY)!.age).toBeNull();
  });

  it('P19.42-T4 AC-3 an age it already reads today keeps its day; another is dated today; null clears it', () => {
    expect(clientAnswersAfter(stored, { age: 37 }, TODAY, 'fna', NOW)).toMatchObject({ age: 36, ageSetOn: '2025-12-04', from: 'fna', setAt: NOW });
    expect(clientAnswersAfter(stored, { age: 40 }, TODAY, 'fna', NOW)).toMatchObject({ age: 40, ageSetOn: TODAY });
    expect(clientAnswersAfter(stored, { age: null }, TODAY, 'fna', NOW)).toMatchObject({ age: null, ageSetOn: null });
    expect(clientAnswersAfter(null, { gender: 'female' }, TODAY, 'fna', NOW)).toMatchObject({ age: null, gender: 'female', smoker: null });
  });

  it('P19.42-T4 AC-1 a date of birth sets the age and is kept; clearing it keeps the age', () => {
    const born = clientAnswersAfter(stored, { birthDate: '1990-12-05' }, TODAY, 'fna', NOW);
    expect(born).toMatchObject({ age: 36, ageSetOn: TODAY, birthDate: '1990-12-05' });
    expect(clientAnswersAfter(born, { birthDate: null }, TODAY, 'fna', NOW)).toMatchObject({ age: 36, birthDate: null });
  });

  it('P19.42-T4 AC-3 refuses an age outside 1–100 (422) and a date that is no day or after today (400)', () => {
    expect(() => clientAnswersAfter(null, { age: 101 }, TODAY, 'fna', NOW)).toThrow(expect.objectContaining({ code: 'LEAD_AGE_OUT_OF_RANGE' }));
    expect(() => clientAnswersAfter(null, { age: 3.5 }, TODAY, 'fna', NOW)).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
    expect(() => clientAnswersAfter(null, { birthDate: '2026-12-05' }, TODAY, 'fna', NOW)).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
    expect(() => clientAnswersAfter(null, { birthDate: '1900-01-01' }, TODAY, 'fna', NOW)).toThrow(expect.objectContaining({ code: 'LEAD_AGE_OUT_OF_RANGE' }));
    expect(() => clientAnswersAfter(null, { gender: 'x' as never }, TODAY, 'fna', NOW)).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
    expect(() => clientAnswersAfter(null, { smoker: 'ya' as never }, TODAY, 'fna', NOW)).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
  });

  it('P19.42-T4 AC-3 an answer that changes nothing is the same, whoever gave it and when', () => {
    expect(sameClientAnswers(stored, { ...stored, setAt: NOW, from: 'fna' })).toBe(true);
    expect(sameClientAnswers(stored, { ...stored, smoker: true })).toBe(false);
    expect(sameClientAnswers(null, stored)).toBe(false);
  });

  it('R2 (14 Dec) Tentang klien keeps all seven: Status, Anak, Pekerjaan and Ada tanggungan too, and a later write keeps them', () => {
    const now = new Date('2026-12-16T03:00:00Z');
    const after = clientAnswersAfter(stored, { married: false, children: 0, job: 'self_employed', dependants: false }, '2026-12-16', 'fna', now);
    expect(after).toMatchObject({ married: false, children: 0, job: 'self_employed', dependants: false, age: 36, smoker: false });
    expect(clientAnswersAfter(after, { smoker: true }, '2026-12-16', 'fna', now)).toMatchObject({ married: false, job: 'self_employed', dependants: false });
    expect(clientAnswersView(after, '2026-12-16')).toMatchObject({ married: false, children: 0, job: 'self_employed', dependants: false });
    expect(sameClientAnswers(after, { ...after, dependants: true })).toBe(false);
    expect(() => clientAnswersAfter(stored, { children: 11 }, '2026-12-16', 'fna', now)).toThrow();
  });
});
