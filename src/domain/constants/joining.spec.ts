import { english, indonesian } from '../../../test/i18n';
import {
  INVITES,
  JOINED_AS,
  JOINING,
  JOIN_LINK_READS,
  JOIN_SEARCH,
  LEADER_CODE_REDEEMS,
  REGISTRATION,
  STAFF_INVITES,
  codeIssuedOnFor,
  joinDateViolation,
  joinedAsFor,
} from './index';

/**
 * Who a join date makes somebody (ADR-0169, P18.8-T2), pinned so a change fails here before it reaches an approval,
 * a tag, a leader's code or the migration. Documented once in the metric registry.
 */
describe('the join date and its classification (ADR-0169)', () => {
  it('P18.8-T2 AC-1 pins a new hire at 90 days back at most, and the earliest join date at 1980', () => {
    expect(JOINING.NEW_HIRE_MAX_DAYS_BACK).toBe(90);
    expect(JOINING.EARLIEST_JOIN_DATE).toBe('1980-01-01');
    expect([...JOINED_AS]).toEqual(['new_hire', 'existing_agent']);
  });

  it('P18.8-T2 AC-1 classifies 90 days back as a new hire and 91 as an existing agent', () => {
    const today = '2026-10-27';
    expect(joinedAsFor('2026-10-27', today)).toBe('new_hire');
    expect(joinedAsFor('2026-07-29', today)).toBe('new_hire'); // 90 days before
    expect(joinedAsFor('2026-07-28', today)).toBe('existing_agent'); // 91 days before
    expect(joinedAsFor('2015-03-01', today)).toBe('existing_agent');
  });

  it('with the month the code was issued on file: a new hire when it is no more than 12 months before the join month (owner, 23 Dec 2026)', () => {
    const today = '2026-11-17';
    expect(JOINING.NEW_HIRE_MONTHS).toBe(12);
    // Code issued this year, or late last year: a new hire — the calendar year no longer decides.
    expect(joinedAsFor('2026-11-17', today, '2026-03')).toBe('new_hire');
    expect(joinedAsFor('2026-11-17', today, '2025-12')).toBe('new_hire');
    // Twelve months back is still a new hire; thirteen is an existing agent.
    expect(joinedAsFor('2026-11-17', today, '2025-11')).toBe('new_hire');
    expect(joinedAsFor('2026-11-17', today, '2025-10')).toBe('existing_agent');
    expect(joinedAsFor('2026-11-17', today, '2019-06')).toBe('existing_agent');
    // Across the new year: a December code joining in January is a new hire (the old rule said existing agent).
    expect(joinedAsFor('2027-01-05', '2027-01-05', '2026-12')).toBe('new_hire');
    // A join date a leader set back is the one counted from.
    expect(joinedAsFor('2025-12-15', today, '2025-12')).toBe('new_hire');
    // A join date set before the month: their word that the person has been with them that long.
    expect(joinedAsFor('2009-03-01', today, '2021-07')).toBe('existing_agent');
    expect(joinedAsFor('2025-12-15', today, '2026-01')).toBe('existing_agent');
  });

  it('P19.16-T2 AC-1 with no month on file (or none readable): the 90-day rule', () => {
    const today = '2026-11-17';
    expect(joinedAsFor('2026-11-17', today, null)).toBe('new_hire');
    expect(joinedAsFor('2026-11-17', today, '2026-3')).toBe('new_hire');
    expect(joinedAsFor('2015-03-01', today, '')).toBe('existing_agent');
    expect(joinedAsFor('2026-07-28', today, null)).toBe('existing_agent');
  });

  it('P18.8-T2 AC-1 counts across a month and a leap day by the calendar, not by milliseconds', () => {
    // 2028 is a leap year: 90 days before 2028-05-29 is 2028-02-29.
    expect(joinedAsFor('2028-02-29', '2028-05-29')).toBe('new_hire');
    expect(joinedAsFor('2028-02-28', '2028-05-29')).toBe('existing_agent');
  });

  it('P18.8-T2 AC-1 takes a real day up to today, refuses a future day, a non-day and one before 1980', () => {
    const today = '2026-10-27';
    expect(joinDateViolation('2026-10-27', today)).toBeNull();
    expect(joinDateViolation('1980-01-01', today)).toBeNull();
    expect(joinDateViolation('2004-06-15', today)).toBeNull();
    expect(english(joinDateViolation('2026-10-28', today))).toBe('joinDate cannot be after today.');
    expect(english(joinDateViolation('1979-12-31', today))).toBe('joinDate cannot be before 1980.');
    for (const no of ['2026-02-30', '27/10/2026', '', 20261027, null]) {
      expect(english(joinDateViolation(no, today))).toBe('joinDate must be a real date, written YYYY-MM-DD.');
    }
  });

  it('owner 24 Dec 2026: with the day the code was issued, new hire up to the same day a year back, both ends in', () => {
    const today = '2026-12-24';
    expect(joinedAsFor('2026-12-24', today, '2025-12-24')).toBe('new_hire');
    expect(joinedAsFor('2026-12-24', today, '2025-12-23')).toBe('existing_agent');
    expect(joinedAsFor('2026-12-24', today, '2026-12-24')).toBe('new_hire');
    // A code issued after the join date (a leader's join date set back): an existing agent.
    expect(joinedAsFor('2026-12-01', today, '2026-12-02')).toBe('existing_agent');
    // A leap day a year back has no twin: the 28th still counts, the 29th of the year before the join date's is gone.
    expect(joinedAsFor('2029-02-28', '2029-03-01', '2028-02-28')).toBe('new_hire');
    expect(joinedAsFor('2029-02-28', '2029-03-01', '2028-02-27')).toBe('existing_agent');
    // The month alone still decides by whole months.
    expect(joinedAsFor('2026-12-24', today, '2025-12')).toBe('new_hire');
    expect(joinedAsFor('2026-12-24', today, '2025-11')).toBe('existing_agent');
  });

  it('owner 24 Dec 2026: memberships.codeIssuedOn is the day where given, the month’s 1st where only the month is', () => {
    expect(codeIssuedOnFor('2025-11-03')).toBe('2025-11-03');
    expect(codeIssuedOnFor('2025-11')).toBe('2025-11-01');
    expect(codeIssuedOnFor(null)).toBeNull();
    expect(codeIssuedOnFor('03/11/2025')).toBeNull();
  });

  it('P18.10-T5 AC-3 says each refusal in Indonesian too, the field named as the API names it', () => {
    const today = '2026-10-27';
    expect(indonesian(joinDateViolation('2026-10-28', today))).toBe('joinDate tidak boleh setelah hari ini.');
    expect(indonesian(joinDateViolation('1979-12-31', today))).toBe('joinDate tidak boleh sebelum tahun 1980.');
    expect(indonesian(joinDateViolation('27/10/2026', today)))
      .toBe('joinDate harus berupa tanggal yang benar, dengan format YYYY-MM-DD.');
  });
});

describe('sign-ups from one address (the P18.8 exit review)', () => {
  it('P18.8-T8 L2 pins twenty sign-ups an hour per client address', () => {
    expect(REGISTRATION).toEqual({ MAX_PER_ADDRESS: 20, WINDOW_SECONDS: 3600 });
  });
});

describe('a public invite link’s openings, and a leader code’s redeems', () => {
  it('P19.32-T1 AC-1 pins sixty openings an hour per client address, for a leader’s link and a staff admin’s alike', () => {
    expect(JOIN_LINK_READS).toEqual({ MAX_PER_ADDRESS: 60, WINDOW_SECONDS: 3600 });
  });

  it('P4-T13 pins twenty redeems of a leader’s code an hour per account', () => {
    expect(LEADER_CODE_REDEEMS).toEqual({ MAX_PER_ACCOUNT: 20, WINDOW_SECONDS: 3600 });
  });
});

describe('an invite (ADR-0170 §2)', () => {
  it('P18.8-T3 AC-2 pins an invite’s 14 days and the name’s 120 characters', () => {
    expect(INVITES.EXPIRY_DAYS).toBe(14);
    expect(INVITES.NAME_MAX).toBe(120);
  });
});

describe('search, never browse, and a staff admin’s link (ADR-0291)', () => {
  it('P19.32-T2 AC-2 pins a search answering from the first letter, five suggestions at most', () => {
    expect(JOIN_SEARCH).toEqual({ MIN_QUERY: 1, MAX_SUGGESTIONS: 5 });
  });

  it('P19.32-T3 AC-1 pins a staff admin’s link at 14 days, as a leader’s invite, and the name at 120 characters', () => {
    expect(STAFF_INVITES).toEqual({ EXPIRY_DAYS: 14, NAME_MAX: 120 });
    expect(STAFF_INVITES.EXPIRY_DAYS).toBe(INVITES.EXPIRY_DAYS);
  });
});
