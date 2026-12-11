import { CODE_PATTERN } from '@/common/validation/fields';
import {
  MOTIVATION_CATEGORY, SEED_TRAINING_CATEGORIES, SEED_TRAINING_MODULES, SEED_TRAINING_SKILLS,
  SEEDED_TRAINING_WORDINGS_BEFORE_OD_238, TRAINING_TEXT, splitTrainingTitle,
} from './training-taxonomy';

/** The prototype's six: every seeded category but the owner's *Motivation* (UI V1, UI-063), which no prototype draws. */
const PROTOTYPE_SIX = SEED_TRAINING_CATEGORIES.filter((c) => c.code !== MOTIVATION_CATEGORY.code);

/**
 * **The seed in the prototype's English** (P18.10-T7, OD-238): the words it gave before it was written in Bahasa
 * Indonesia, where it changed one, and its own where it kept one English.
 */
const WAS = SEEDED_TRAINING_WORDINGS_BEFORE_OD_238;
const englishCategory = (c: { code: string; label: string }) => WAS.categories[c.code]?.label ?? c.label;

/**
 * The seeded training taxonomy (P5-T1, ADR-0029): the shape every write and every screen relies on.
 */
describe('the seeded training taxonomy (P5-T1)', () => {
  /*
   * **UI V1 (Phase 18.11 T10; UI-063): the owner's seventh, *Motivation*,** fifth in the category row — *Sales · Product ·
   * Recruiting · Team Management · Motivation · Soft Skills · Company and KPM* — a stable code, *Motivasi* in the
   * approved glossary's word, empty as the five after Sales are.
   */
  it('UI-063 seeds Motivation fifth, between Team Management and Soft Skills, with nothing in it', () => {
    expect(SEED_TRAINING_CATEGORIES.map((c) => c.code)).toEqual([
      'SALES', 'PRODUCT', 'RECRUITING', 'TEAM_MANAGEMENT', 'MOTIVATION', 'SOFT_SKILLS', 'COMPANY_AND_KPM',
    ]);
    expect(SEED_TRAINING_CATEGORIES.map((c) => c.displayOrder)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(MOTIVATION_CATEGORY).toEqual({
      code: 'MOTIVATION', label: 'Motivasi',
      description: 'Semangat, tujuan, dan kebiasaan yang membuat Anda terus bergerak setiap hari.', displayOrder: 5,
    });
    expect(SEED_TRAINING_SKILLS.some((s) => s.categoryCode === 'MOTIVATION')).toBe(false);
  });

  it('seeds Sales’s six skills, in its order, and nothing in the other five', () => {
    expect(new Set(SEED_TRAINING_SKILLS.map((s) => s.categoryCode))).toEqual(new Set(['SALES']));
    expect(SEED_TRAINING_SKILLS.map((s) => s.displayOrder)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  /*
   * **The platform's Default template in Bahasa Indonesia** (P18.10-T7; OD-238, option 1; ADR-0179 §5). Pinned here,
   * word for word, because these are the words every new office starts with: *Sales*, *Recruitment* and *Closing* kept
   * English by the approved glossary (§A.3, §A.6), every other one Indonesian, and the English recorded for migration
   * 0046 is exactly what the seed changed.
   */
  it('P18.10-T7 writes the six categories, the skills and the modules in Bahasa Indonesia', () => {
    expect(PROTOTYPE_SIX.map((c) => c.label)).toEqual([
      'Sales', 'Produk', 'Recruitment', 'Manajemen tim', 'Soft skills', 'Perusahaan dan KPM',
    ]);
    expect(PROTOTYPE_SIX.map((c) => c.description)).toEqual([
      'Temukan prospek, gali kebutuhannya, jawab keberatan, dan lakukan closing.',
      'Apa yang dilindungi setiap produk, untuk siapa produk itu cocok, dan cara menjelaskannya.',
      'Temukan, dekati, dan rekrut orang-orang yang akan membangun tim Anda.',
      'Pimpin unit Anda: tetapkan goal, beri coaching kepada agen Anda, dan bantu agen baru memulai.',
      'Komunikasi, rasa percaya diri, dan kebiasaan harian di balik penjualan yang konsisten.',
      'Cara kerja perusahaan asuransi Anda dan KPM ini, serta kepada siapa bertanya untuk setiap hal.',
    ]);
    expect(SEED_TRAINING_SKILLS.map((s) => s.label)).toEqual([
      'Pencarian prospek', 'Analisis kebutuhan', 'Penanganan keberatan', 'Closing', 'Penjualan silang', 'Retensi nasabah',
    ]);
    expect(SEED_TRAINING_MODULES.map((m) => m.title)).toEqual([
      'Menyusun daftar prospek Anda', 'Teknik mendapatkan referensi', 'Script pendekatan prospek baru',
      'Melakukan analisis kebutuhan finansial', 'Mengajukan pertanyaan penggalian yang tepat',
      'Dasar-dasar penanganan keberatan', 'Teknik closing yang efektif', 'Menangani keberatan soal harga',
      'Mengenali peluang penjualan silang', 'Praktik terbaik mempertahankan nasabah',
    ]);
    // Every English word recorded is one the seed changed, and every one it changed is recorded.
    for (const c of PROTOTYPE_SIX) {
      expect({ code: c.code, kept: WAS.categories[c.code].label === undefined }).toEqual({ code: c.code, kept: c.label === 'Sales' });
      expect(englishCategory(c) === c.label).toBe(c.label === 'Sales');
      expect(WAS.categories[c.code].description).not.toBe(c.description);
    }
    for (const s of SEED_TRAINING_SKILLS) expect({ code: s.code, kept: !(s.code in WAS.skills) }).toEqual({ code: s.code, kept: s.label === 'Closing' });
    for (const m of SEED_TRAINING_MODULES) expect(WAS.modules[m.code]).not.toBe(m.title);
  });

  it('numbers modules within their own skill, in the prototype’s order', () => {
    const bySkill = new Map<string, number[]>();
    for (const m of SEED_TRAINING_MODULES) {
      bySkill.set(m.skillCode, [...(bySkill.get(m.skillCode) ?? []), m.displayOrder]);
    }
    for (const orders of bySkill.values()) {
      expect(orders).toEqual(orders.map((_, i) => i + 1));
    }
  });

  it('holds codes a write would accept, never twice in one level, and every reference resolves', () => {
    for (const rows of [SEED_TRAINING_CATEGORIES, SEED_TRAINING_SKILLS, SEED_TRAINING_MODULES]) {
      const codes = rows.map((r) => r.code);
      expect(new Set(codes).size).toBe(codes.length);
      for (const code of codes) expect(code).toMatch(CODE_PATTERN);
      for (const code of codes) expect(code).toBe(code.toUpperCase());
    }
    const categories = new Set(SEED_TRAINING_CATEGORIES.map((c) => c.code));
    const skills = new Set(SEED_TRAINING_SKILLS.map((s) => s.code));
    expect(SEED_TRAINING_SKILLS.filter((s) => !categories.has(s.categoryCode))).toEqual([]);
    expect(SEED_TRAINING_MODULES.filter((m) => !skills.has(m.skillCode))).toEqual([]);
  });
});

/** P19.6-T4 (ADR-0220 §1, §3; UI-161): a skill's and a module's short description, and the rule that splits a title. */
describe('short descriptions and the split rule (P19.6-T4)', () => {
  it('P19.6-T4 AC-1 pins the description at 160 characters (TRAINING_TEXT)', () => {
    expect(TRAINING_TEXT.DESCRIPTION_MAX).toBe(160);
  });

  it('P19.6-T4 AC-2 splits "Name: description" at the first colon followed by a space, both halves trimmed', () => {
    expect(splitTrainingTitle('Leads generation: 8 cara mendapat calon nasabah')).toEqual({
      split: true, name: 'Leads generation', description: '8 cara mendapat calon nasabah',
    });
    expect(splitTrainingTitle('  Fact finding :  menghitung: kebutuhan  ')).toEqual({
      split: true, name: 'Fact finding', description: 'menghitung: kebutuhan',
    });
  });

  it('P19.6-T4 AC-2 leaves a title whole with no colon-and-space, an empty half, or a description past the limit', () => {
    expect(splitTrainingTitle('Closing')).toEqual({ split: false, reason: 'no_colon' });
    expect(splitTrainingTitle('Jam 10:30 pagi')).toEqual({ split: false, reason: 'no_colon' });
    expect(splitTrainingTitle(': hanya deskripsi')).toEqual({ split: false, reason: 'empty_half' });
    expect(splitTrainingTitle('Nama:  ')).toEqual({ split: false, reason: 'empty_half' });
    expect(splitTrainingTitle('Nama: ')).toEqual({ split: false, reason: 'empty_half' });
    expect(splitTrainingTitle(`Nama: ${'x'.repeat(161)}`)).toEqual({ split: false, reason: 'too_long' });
    expect(splitTrainingTitle(`Nama: ${'x'.repeat(160)}`)).toMatchObject({ split: true });
  });
});
