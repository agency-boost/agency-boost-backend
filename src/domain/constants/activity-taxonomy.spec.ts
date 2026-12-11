import {
  ACTIVITY_TEXT, SEED_ACTIVITY_CATEGORIES, SEED_ACTIVITY_TYPES, SEED_LEAD_STATUSES, SEED_RATIO_DEFINITIONS, SEED_RATIO_PURPOSES,
  SEEDED_ACTIVITY_WORDINGS_BEFORE_ADR_0160, SEEDED_LEAD_STATUS_LABELS_BEFORE_ADR_0167, SEEDED_RATIO_VALUES_BEFORE_ADR_0160,
  SEEDED_ACTIVITY_WORDINGS_BEFORE_OD_238, SEEDED_LEAD_STATUS_LABELS_BEFORE_OD_238,
} from './activity-taxonomy';
import { RATIO_BENCHMARKS } from './benchmarks';

/**
 * The seeded taxonomy: the twelve activity types, the two lead pipelines, the five ratios and the summary tiles every
 * new office starts with. Transcribed from the KPM Owner prototype, with the client's named exceptions pinned by code
 * and by both wordings so that a fifth label drifting cannot hide among them.
 */

/**
 * **The seed in the English it gave before P18.10-T7** (OD-238): the platform's Default template is written in
 * Bahasa Indonesia, and the words it replaced are recorded for migration 0046.
 */
const englishStatus = (s: { pipeline: 'sales' | 'recruitment'; code: string; label: string }) =>
  SEEDED_LEAD_STATUS_LABELS_BEFORE_OD_238[s.pipeline][s.code] ?? s.label;

describe('the seeded activity taxonomy', () => {
  /*
   * **Three named exceptions, the client's** (2026-10-26, ADR-0160 §1, P18.5-T8 AC-4): item 3 reads *Set Appointment*,
   * item 7 *Melakukan presentasi recruitment* — the second time it is renamed, after P13.1-T3's *Proses pendaftaran
   * kode agen* — and item 8 says *recruitment* where the prototype says *NBO*. **And a fourth, the approved glossary's
   * §C1** (OD-237; P18.10-T7): item 10 says *the company* where the prototype names *Prudential* — our own words name
   * no company.
   */
  const RENAMED: Readonly<Record<string, { was: string; ours: string }>> = {
    LEADS_CONTACTED: { was: 'Menghubungi prospek yang sudah ada', ours: 'Set Appointment' },
    RECRUIT_PRESENTATION: { was: 'Presentasi NBO ke calon agen', ours: 'Melakukan presentasi recruitment' },
    RECRUIT_FOLLOWUP: {
      was: 'Melakukan diskusi follow up dari presentasi NBO sebelumnya',
      ours: 'Melakukan diskusi follow up dari presentasi recruitment sebelumnya',
    },
    DEV_TRAINING_ATTEND: {
      was: 'Menghadiri meeting atau training dari KPM atau Prudential',
      ours: 'Menghadiri meeting atau training dari KPM atau perusahaan',
    },
  };

  it('P18.5-T8 AC-4 renames items 3, 7 and 8 at the client’s request, and 10, and names no company', () => {
    for (const [code, { ours }] of Object.entries(RENAMED)) {
      const index = SEED_ACTIVITY_TYPES.findIndex((t) => t.code === code);
      expect({ code, label: SEED_ACTIVITY_TYPES[index].label }).toEqual({ code, label: ours });
    }
    expect(SEED_ACTIVITY_TYPES.filter((t) => t.code in RENAMED).map((t) => t.displayOrder)).toEqual([3, 7, 8, 10]);
    expect(SEEDED_ACTIVITY_WORDINGS_BEFORE_OD_238.types.DEV_TRAINING_ATTEND.label).toBe(RENAMED.DEV_TRAINING_ATTEND.was);
    expect(SEED_ACTIVITY_TYPES.map((t) => t.label).join(' ')).not.toContain('Prudential');
  });

  it('P18.5-T8 AC-3 keeps the earlier seeded wordings, for the migration to recognise', () => {
    // Item 7 was seeded with the prototype's words and then with P13.1-T3's; an office may hold either.
    expect(SEEDED_ACTIVITY_WORDINGS_BEFORE_ADR_0160).toEqual({
      LEADS_CONTACTED: { labels: [RENAMED.LEADS_CONTACTED.was] },
      RECRUIT_PRESENTATION: {
        labels: [RENAMED.RECRUIT_PRESENTATION.was, 'Proses pendaftaran kode agen'],
        description: 'secara mandiri atau melalui BOP',
      },
      RECRUIT_FOLLOWUP: { labels: [RENAMED.RECRUIT_FOLLOWUP.was] },
    });
  });

  it('P18.5-T8 AC-2 drops item 7’s description with its rename, and item 3 keeps its own', () => {
    // Item 7's note, *secara mandiri atau melalui BOP*, described registering an agent code (ADR-0160 §1).
    expect(SEED_ACTIVITY_TYPES.find((t) => t.code === 'RECRUIT_PRESENTATION')!.description).toBeNull();
    expect(SEED_ACTIVITY_TYPES.find((t) => t.code === 'LEADS_CONTACTED')!.description).toBe('telepon, WhatsApp, tatap muka, dll');
  });

  it('keeps display order 1–12', () => {
    expect(SEED_ACTIVITY_TYPES.map((t) => t.displayOrder)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });
});

describe('the seeded lead pipelines', () => {
  /*
   * **One named exception, the client's** (2026-10-26, ADR-0167 §10, OD-205, UI-027; P18.7-T9 AC-6): the recruitment
   * pipeline's first status reads *Not yet approached*, the sales pipeline's words, where both prototypes say *Not
   * approached*.
   */
  it('P18.7-T9 AC-6 starts the recruitment pipeline in the sales pipeline’s words, renamed at the client’s request', () => {
    expect(SEEDED_LEAD_STATUS_LABELS_BEFORE_ADR_0167).toEqual({
      NOT_APPROACHED: { pipeline: 'recruitment', labels: ['Not approached'] },
    });
    const recruitment = SEED_LEAD_STATUSES.filter((l) => l.pipeline === 'recruitment');
    expect(recruitment[0]).toMatchObject({ code: 'NOT_APPROACHED', rank: 1 });
    expect(englishStatus(recruitment[0])).toBe('Not yet approached');
    expect(englishStatus(recruitment[0])).toBe(englishStatus(SEED_LEAD_STATUSES[0]));
    // In Bahasa Indonesia since P18.10-T7, still the sales pipeline's first words.
    expect(recruitment[0].label).toBe(SEED_LEAD_STATUSES[0].label);
  });

  it('has the agent app’s seven recruitment stages — ratified by ADR-0043', () => {
    // The Owner's settings screen in the prototype lists six; the agent app, where leads are worked, seven.
    const ours = SEED_LEAD_STATUSES.filter((l) => l.pipeline === 'recruitment');
    expect(ours).toHaveLength(7);
    expect(ours.map(englishStatus)).toEqual(expect.arrayContaining(['Agent code created']));
    // The terminal stage is the one both agree on, and the one everything downstream reads.
    expect(ours.filter((l) => l.isTerminal).map(englishStatus)).toEqual(['New active agent']);
  });

  it('flags the stages after which the work is the counterparty’s (ADR-0043)', () => {
    /*
     * OD-12's second half. `RECRUITMENT_EXPECTED_TO_CLOSE` counts these, and it is the
     * KPM Overview tile that could not be computed before this field existed.
     *
     * Pinned by code rather than by count, because which stages these are is the decision
     * — an office may change its own copy, but changing what a new office starts with is
     * a change to the ADR.
     */
    const late = SEED_LEAD_STATUSES.filter((l) => l.isLateStage).map((l) => l.code);

    expect(late).toEqual([
      'POLICY_SUBMITTED', 'APPROVED_NOT_PAID',
      'AGENT_CODE_CREATED', 'AAJI_LICENSED', 'JOINT_FIELD_WORK_PLANNED',
    ]);
  });

  it('never flags a terminal stage, in either pipeline', () => {
    // A lead that has closed is not expected to close. Both flags on one stage would
    // double it against the previous period's figure.
    expect(SEED_LEAD_STATUSES.filter((l) => l.isTerminal && l.isLateStage)).toEqual([]);
  });
});

describe('the seeded ratios', () => {
  it('P18.5-T9 AC-3 carries the five, with every benchmark but the band’s raised at the client’s request', () => {
    /*
     * **Four named exceptions** (ADR-0160 §2, 2026-10-26): the client raised every benchmark but the band's. The
     * success rates are stored as the proportion, not the whole percent a screen shows.
     */
    expect(SEED_RATIO_DEFINITIONS.map((r) => SEEDED_RATIO_VALUES_BEFORE_ADR_0160[r.code as keyof typeof SEEDED_RATIO_VALUES_BEFORE_ADR_0160]?.benchmark ?? r.benchmark))
      .toEqual([30, 0.15, 0.15, 0.30, 1.50]);
    expect(SEED_RATIO_DEFINITIONS.map((r) => r.benchmark)).toEqual([30, 0.3, 0.3, 1, 0.5]);
    expect(SEED_RATIO_DEFINITIONS.map((r) => r.benchmark)).toEqual([
      RATIO_BENCHMARKS.BALANCE_BAND_PP, RATIO_BENCHMARKS.SELLING_SUCCESS_RATE,
      RATIO_BENCHMARKS.RECRUITMENT_SUCCESS_RATE, RATIO_BENCHMARKS.LEADS_PER_ACTIVITY,
      RATIO_BENCHMARKS.MEETING_PER_APPROACH,
    ]);
  });

  it('P18.5-T9 AC-1 names them, the fifth by the client’s Set appointment to meeting', () => {
    // Ours drops the prototype's trailing "balance", and the fifth is the client's name (ADR-0160 §2).
    expect(SEED_RATIO_DEFINITIONS.map((r) => r.label)).toEqual([
      'Selling vs Recruitment',
      'Selling success rate',
      'Recruitment success rate',
      'Leads per activity',
      'Set appointment to meeting',
    ]);
    expect(SEEDED_RATIO_VALUES_BEFORE_ADR_0160.MEETING_PER_APPROACH.label).not.toBe('Set appointment to meeting');
  });

  it('P18.5-T9 AC-1 says what Set appointment to meeting measures in its own words', () => {
    const ours = SEED_RATIO_DEFINITIONS.map((r) => SEED_RATIO_PURPOSES[r.code]);
    expect(ours).toHaveLength(5);
    expect(ours[4]).toBe('Mengukur efektivitas set appointment dalam menghasilkan pertemuan');
  });

  it('P18.5-T9 AC-1 shows Set appointment to meeting as a percent, its formula unchanged', () => {
    const mpa = SEED_RATIO_DEFINITIONS.find((r) => r.code === 'MEETING_PER_APPROACH')!;
    expect(mpa).toMatchObject({
      numerator: ['SELL_PRESENTATION', 'RECRUIT_PRESENTATION'],
      denominator: ['LEADS_CONTACTED'],
      comparison: 'gte',
      displayUnit: 'percent',
    });
    expect(SEEDED_RATIO_VALUES_BEFORE_ADR_0160.MEETING_PER_APPROACH.displayUnit).toBe('decimal');
  });
});

describe('the seeded summary tiles (ADR-0064)', () => {
  it('gives every section both fields or neither, and one label per group', () => {
    for (const c of SEED_ACTIVITY_CATEGORIES) {
      expect(c.summaryGroupCode === null).toBe(c.summaryGroupLabel === null);
    }
    const labels = new Map<string, Set<string>>();
    for (const c of SEED_ACTIVITY_CATEGORIES) {
      if (!c.summaryGroupCode) continue;
      labels.set(c.summaryGroupCode, (labels.get(c.summaryGroupCode) ?? new Set()).add(c.summaryGroupLabel!));
    }
    expect([...labels.values()].every((set) => set.size === 1)).toBe(true);
    // Only a tile of two or more sections carries a code (OD-101): a tile of one is the section's
    // own, and follows its name.
    expect([...labels.keys()]).toEqual(['DEVELOPMENT']);
    for (const [code, members] of [...labels.keys()].map((k) => [k, SEED_ACTIVITY_CATEGORIES.filter((c) => c.summaryGroupCode === k)] as const)) {
      expect({ code, members: members.length }).toEqual({ code, members: 2 });
    }
  });
});

/*
 * **The platform's Default template in Bahasa Indonesia** (P18.10-T7; OD-238, option 1; ADR-0179 §5). The words every
 * new office starts with, pinned word for word: *Recruitment*, *Follow-up* and *AAJI* kept English by the approved
 * glossary (§A.6, §C11), *Dibayar dan diterbitkan* and *Agen aktif baru* its §B.10 words. The English recorded for
 * migration 0046 is exactly what changed — a code the seed no longer has, or a word it never changed, fails here.
 */
describe('P18.10-T7 the seeded taxonomy and pipelines in Bahasa Indonesia (OD-238)', () => {
  it('names the five sections and the Development tile in Bahasa Indonesia', () => {
    expect(SEED_ACTIVITY_CATEGORIES.map((c) => [c.label, c.summaryGroupLabel])).toEqual([
      ['Pencarian leads', null],
      ['Penjualan', null],
      ['Recruitment', null],
      ['Pengembangan diri', 'Pengembangan'],
      ['Pengembangan tim', 'Pengembangan'],
    ]);
    for (const [code, was] of Object.entries(SEEDED_ACTIVITY_WORDINGS_BEFORE_OD_238.categories)) {
      const now = SEED_ACTIVITY_CATEGORIES.find((c) => c.code === code)!;
      expect(now.label).not.toBe(was.label);
      // A tile's English is recorded only where it had one, and the Indonesian is not it.
      expect(now.summaryGroupLabel === (was.summaryGroupLabel ?? null)).toBe(now.summaryGroupLabel === null);
    }
    expect(Object.keys(SEEDED_ACTIVITY_WORDINGS_BEFORE_OD_238.types)).toEqual(['DEV_TRAINING_ATTEND']);
  });

  it('names the twelve statuses in Bahasa Indonesia, both first ones alike, and records the English of every one it changed', () => {
    expect(SEED_LEAD_STATUSES.map((s) => [s.pipeline, s.code, s.label])).toEqual([
      ['sales', 'NOT_YET_APPROACHED', 'Belum didekati'],
      ['sales', 'FOLLOW_UP', 'Follow-up'],
      ['sales', 'POLICY_SUBMITTED', 'Polis diajukan'],
      ['sales', 'APPROVED_NOT_PAID', 'Disetujui, belum dibayar'],
      ['sales', 'PAID_AND_ISSUED', 'Dibayar dan diterbitkan'],
      ['recruitment', 'NOT_APPROACHED', 'Belum didekati'],
      ['recruitment', 'MEETING_SCHEDULED', 'Pertemuan dijadwalkan'],
      ['recruitment', 'RECRUITMENT_PRESENTATION', 'Presentasi recruitment'],
      ['recruitment', 'AGENT_CODE_CREATED', 'Kode agen dibuat'],
      ['recruitment', 'AAJI_LICENSED', 'Berlisensi AAJI'],
      ['recruitment', 'JOINT_FIELD_WORK_PLANNED', 'Joint field work direncanakan'],
      ['recruitment', 'NEW_ACTIVE_AGENT', 'Agen aktif baru'],
    ]);
    // Recorded exactly where the words changed: *Follow-up* is kept, so it is the one status with no English recorded.
    expect(SEED_LEAD_STATUSES.filter((s) => englishStatus(s) === s.label).map((s) => s.code)).toEqual(['FOLLOW_UP']);
    for (const [pipeline, codes] of Object.entries(SEEDED_LEAD_STATUS_LABELS_BEFORE_OD_238)) {
      for (const code of Object.keys(codes)) {
        expect(SEED_LEAD_STATUSES.some((s) => s.pipeline === pipeline && s.code === code)).toBe(true);
      }
    }
  });
});

/**
 * **The activity types' *Nama singkat*** (P19.8-T4, ADR-0229 §5): the owner's approved words of 7 November 2026 (MOB
 * UI-180; the *Aktivitas* mockup's table), by code — pinned here word for word, as the
 * Indonesian labels are — and the bound an office's and a template's writes refuse past.
 */
describe('P19.8-T4 AC-13 MOB UI-180 the short names', () => {
  it('P19.8-T4 AC-13 MOB UI-180 holds the bound at 20 characters', () => {
    expect(ACTIVITY_TEXT.SHORT_LABEL_MAX).toBe(20);
  });

  it('P19.8-T4 AC-13 MOB UI-180 seeds the twelve by code with the approved words, each within the bound', () => {
    expect(Object.fromEntries(SEED_ACTIVITY_TYPES.map((t) => [t.code, t.shortLabel]))).toEqual({
      LEADS_GEN_ACTIVITY: 'Leads generation',
      LEADS_NEW_PROSPECT: 'Prospek baru',
      LEADS_CONTACTED: 'Set appointment',
      SELL_PRESENTATION: 'Presentasi',
      SELL_FOLLOWUP: 'Follow up',
      SELL_SUBMISSION: 'Submission polis',
      RECRUIT_PRESENTATION: 'Presentasi rekrut',
      RECRUIT_FOLLOWUP: 'Follow up rekrut',
      RECRUIT_AGENT_CODE: 'Proses NPA',
      DEV_TRAINING_ATTEND: 'Meeting / training',
      DEV_COACHING_RECEIVED: '1-on-1 dgn leader',
      DEV_TEAM_ACTIVITY: 'Team development',
    });
    for (const t of SEED_ACTIVITY_TYPES) expect(t.shortLabel!.length).toBeLessThanOrEqual(ACTIVITY_TEXT.SHORT_LABEL_MAX);
  });
});
