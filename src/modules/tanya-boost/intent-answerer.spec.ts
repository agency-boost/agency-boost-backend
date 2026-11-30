import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RequestContext } from '@/common/context/request-context';
import { TANYA_BOOST } from '@/domain/constants';
import type { PremiumQuoteView } from '@/modules/product-data/premium-quote.service';
import type { QuoteRequest } from '@/modules/product-data/premium-quote';
import { AB, AGENT, FIXTURE_KPM, OWNER } from '../../../test/http-permissions';
import type { BoostAnswer } from './boost-answerer.port';
import type { BoostFacts, BoostProduct, BoostTable, MyNumbers, MyPoints, TeamToday } from './boost-facts';
import { BOOST_GUIDES } from './boost-guides';
import { guideFor, IntentBoostAnswerer, isNumbersQuestion, isTeamQuestion, payTermIn, productIn } from './intent-answerer';
import { wordsOf } from './boost-text';

const TODAY = '2026-11-26';
const PRUCINTA: BoostProduct = {
  productId: 'p-cinta', code: 'PRUCINTA', name: 'PRUCinta', syariahName: null, category: 'life', entryAge: null,
};
const PRUWELL: BoostProduct = {
  productId: 'p-well', code: 'PRUWELL', name: 'PRUWell Medical', syariahName: 'PRUWell Medical Syariah', category: 'health',
  entryAge: { min: 1, max: 65 },
};
const CINTA_TABLE: BoostTable = {
  effectiveFrom: '2026-04-01',
  format: 'package',
  summary: {
    kind: 'premium_by_up', rows: 10, variants: [], plans: [], options: [], ups: [250_000_000_00, 500_000_000_00],
    ages: { min: 21, max: 60 }, terms: [], genders: ['male', 'female'], smokerRated: false,
    frequencies: ['annual'], fixedPremiumMinor: null,
  } as unknown as BoostTable['summary'],
};

const okQuote = (req: QuoteRequest, premiumMinor: number): PremiumQuoteView => ({
  state: 'ok', missing: null, kind: 'premium_by_up', currency: 'IDR', premiumMinor, annualPremiumMinor: null,
  upMinor: req.upMinor ?? null, variant: null, plan: null, option: null, payTerm: null, frequency: req.frequency ?? null,
  derivedBy: null, smokerRated: false, ages: { min: 21, max: 60 },
  choices: { variants: [], plans: [], options: [], ups: [], payTerms: [], frequencies: [] },
  productId: 'p-cinta', table: { id: 't1', version: 1, effectiveFrom: '2026-04-01' },
} as unknown as PremiumQuoteView);

const NUMBERS: MyNumbers = {
  today: TODAY,
  activity: { today: 0, week: 12, month: 45 },
  closing: { uploaded: 2, target: 3 },
  submission: { logged: 5, target: 3 },
  apeMonth: { minor: 14_400_000_00, targetMinor: 20_000_000_00 },
  apeYear: { minor: 120_000_000_00, targetMinor: 240_000_000_00 },
  leads: 6,
  goalSet: true,
};

function fakeFacts(over: Partial<Record<keyof BoostFacts, unknown>> = {}) {
  const quotes: QuoteRequest[] = [];
  const teamReads: RequestContext[] = [];
  const facts = {
    office: async () => ({ today: TODAY, companyId: 'co-1' }),
    products: async () => [PRUCINTA, PRUWELL],
    table: async (productId: string) => (productId === 'p-cinta' ? CINTA_TABLE : null),
    quote: async (_c: string, _p: string, req: QuoteRequest) => {
      quotes.push(req);
      if (!req.frequency) {
        return { ...okQuote(req, 0), state: 'needs_choice', missing: 'frequency', premiumMinor: null,
          choices: { variants: [], plans: [], options: [], ups: [], payTerms: [],
            frequencies: [{ value: 'annual', available: true }, { value: 'monthly', available: true }] } } as unknown as PremiumQuoteView;
      }
      return okQuote(req, req.frequency === 'annual' ? 3_720_000_00 : 310_000_00);
    },
    modules: async () => [
      { title: 'Closing yang efektif', code: 'CLOSE_1', categoryCode: 'SALES' },
      { title: 'Prospecting dasar', code: 'PROS_1', categoryCode: 'SALES' },
    ],
    mine: async () => NUMBERS,
    myActivity: async () => ({ today: TODAY, counts: NUMBERS.activity }),
    myPoints: async (): Promise<MyPoints | null> => ({
      points: 820, tier: 'Gold', next: 'Platinum', toNext: 180, streak: 5, record: 12, loggedToday: false,
    }),
    team: async (ctx: RequestContext): Promise<TeamToday | null> => {
      teamReads.push(ctx);
      if (!['ab', 'aab'].includes(ctx.membership?.hierarchyRole ?? '') && !ctx.membership?.isKpmOwner) return null;
      return {
        today: TODAY,
        people: [
          { membershipId: 'm1', name: 'Rina Wijaya', today: null },
          { membershipId: 'm2', name: 'Budi Santoso', today: 4 },
          { membershipId: 'm3', name: 'Dimas Pratama', today: null },
        ],
      };
    },
    ...over,
  };
  return { facts: facts as unknown as BoostFacts, quotes, teamReads };
}

const ask = (question: string, ctx: RequestContext = AGENT, over = {}) => {
  const { facts, quotes, teamReads } = fakeFacts(over);
  return new IntentBoostAnswerer(facts).answer(ctx, question).then((answer) => ({ answer, quotes, teamReads }));
};

/** Every answer ends with its source line (UI-261 *Done when*). */
const sourced = (answer: BoostAnswer) => {
  expect(answer.source.length).toBeGreaterThan(5);
  expect(answer.lines.length).toBeGreaterThan(0);
  expect(answer.lines.length).toBeLessThanOrEqual(3);
};

describe('P19.40-T3 Tanya Boost, answered without a language model (ADR-0299 §5; OD-493; R10)', () => {
  describe('Case 14: an agent asks for team data', () => {
    it('declines in one line and offers their own numbers, with their own source line', async () => {
      const { answer } = await ask('Siapa di tim yang belum lapor?', AGENT);
      expect(answer).toEqual({
        kind: 'refusal',
        lines: ['Data tim hanya untuk leader.', 'Aktivitas Anda hari ini: **0**.'],
        source: 'Data Anda · 26 Nov 2026',
        link: { href: '/activity/log', label: 'Buka Log Activity' },
      });
    });

    it.each([
      'siapa yg blm lapor di tim saya',
      'aktivitas tim hari ini berapa',
      'closing unit saya bulan ini',
      'submission tim saya bulan ini',
    ])('declines “%s” the same way — no name of anybody else', async (question) => {
      const { answer } = await ask(question, AGENT);
      expect(answer.kind).toBe('refusal');
      expect(answer.lines.join(' ')).not.toMatch(/RINA|BUDI|DIMAS/);
    });
  });

  describe('a leader gets their downline', () => {
    it('names who has not reported today, in capitals, out of the team', async () => {
      const { answer } = await ask('Siapa di tim yang belum lapor?', AB);
      expect(answer).toEqual({
        kind: 'team',
        lines: ['**2 dari 3** belum lapor hari ini:', 'RINA WIJAYA, DIMAS PRATAMA.'],
        source: 'Data tim Anda · 26 Nov 2026',
        link: { href: '/unit/dashboard', label: 'Buka Unit' },
      });
    });

    it('sums the team’s day for the Owner, the whole KPM', async () => {
      const { answer } = await ask('aktivitas tim hari ini', OWNER);
      expect(answer.lines).toEqual(['Tim Anda hari ini: **1 dari 3** sudah lapor, total **4** aktivitas.']);
      sourced(answer);
    });

    it(`names at most ${TANYA_BOOST.TEAM_NAMES_SHOWN}, then +n lainnya`, async () => {
      const people = Array.from({ length: 11 }, (_, i) => ({ membershipId: `m${i}`, name: `Orang ${i}`, today: null }));
      const { answer } = await ask('siapa belum lapor', AB, { team: async () => ({ today: TODAY, people }) });
      expect(answer.lines[1]).toMatch(/\+3 lainnya\.$/);
    });
  });

  describe('my numbers', () => {
    it('answers Closing saya bulan ini? as the stop motion draws it — the upload’s closings, citing the upload', async () => {
      const { answer } = await ask('Closing saya bulan ini?');
      expect(answer).toEqual({
        kind: 'numbers',
        lines: ['**2 closing** bulan ini · APE **Rp 14,4 Jt**.', 'Target 3. Kurang **1**.'],
        source: 'Data Anda · Unggahan KPM · 26 Nov 2026',
        link: { href: '/summary', label: 'Buka Summary' },
      });
    });

    it('never answers a closing with the Submission polis logged: 5 logged, 2 uploaded is “2 closing” (walk 19.41, finding 1)', async () => {
      for (const question of ['closing saya bulan ini', 'brp polis saya bln ini', 'penjualan saya bulan ini']) {
        const { answer } = await ask(question);
        expect(answer.lines[0]).toBe('**2 closing** bulan ini · APE **Rp 14,4 Jt**.');
      }
      const none = await ask('closing saya bulan ini', AGENT, { mine: async () => ({ ...NUMBERS, closing: { uploaded: 0, target: 3 } }) });
      expect(none.answer.lines).toEqual(['**0 closing** bulan ini · APE **Rp 14,4 Jt**.', 'Target 3. Kurang **3**.']);
    });

    it('answers a submission as a submission: the Submission polis logged, never called a closing', async () => {
      const { answer } = await ask('submission saya bulan ini');
      expect(answer).toEqual({
        kind: 'numbers',
        lines: ['**5 submission polis** bulan ini.', 'Target 3: **tercapai**.'],
        source: 'Data Anda · 26 Nov 2026',
        link: { href: '/summary', label: 'Buka Summary' },
      });
      expect(answer.lines.join(' ')).not.toMatch(/closing/i);
    });

    it('says in one line when the closings cannot be counted here (no Phase 19.35): never the submissions instead', async () => {
      const { answer } = await ask('closing saya bulan ini', AGENT, { mine: async () => ({ ...NUMBERS, closing: { uploaded: null, target: 3 } }) });
      expect(answer).toEqual({ kind: 'numbers', lines: ['Closing Anda belum tersedia.'], source: 'Data Anda · 26 Nov 2026', link: null });
    });

    it('answers activity by the period asked', async () => {
      expect((await ask('aktivitas saya minggu ini')).answer.lines).toEqual(['Aktivitas Anda minggu ini: **12**.']);
      expect((await ask('berapa aktivitas saya')).answer.lines)
        .toEqual(['Aktivitas Anda: hari ini **0** · minggu ini **12** · bulan ini **45**.']);
    });

    it('answers leads, goal progress, points and the streak', async () => {
      expect((await ask('berapa leads saya')).answer.lines).toEqual(['Anda punya **6 lead** terbuka.']);
      expect((await ask('progres goal saya')).answer.lines[0]).toBe('Goal tahun ini: **Rp 120 Jt** dari Rp 240 Jt (**50%**).');
      expect((await ask('poin saya')).answer.lines).toEqual(['**820 poin** tahun ini · tier **Gold**.', '**180 poin** lagi ke Platinum.']);
      expect((await ask('streak saya')).answer.lines[0]).toBe('Streak Anda **5 hari** (rekor 12). Isi aktivitas hari ini agar tetap aman.');
    });

    it('says in one line when the points are not there', async () => {
      const { answer } = await ask('poin saya', AGENT, { myPoints: async () => null });
      expect(answer.lines).toEqual(['Poin dan streak belum tersedia untuk Anda.']);
      sourced(answer);
    });

    it('says in one line when the asker’s numbers cannot be read, never a guess', async () => {
      const { answer } = await ask('closing saya bulan ini', AGENT, { mine: async () => { throw new Error('403'); } });
      expect(answer).toEqual({ kind: 'numbers', lines: ['Angka Anda belum tersedia.'], source: 'Data Anda · 26 Nov 2026', link: null });
    });

    it('points to Goal Setting when there is no goal', async () => {
      const { answer } = await ask('closing saya bulan ini', AGENT, {
        mine: async () => ({ ...NUMBERS, closing: { uploaded: 0, target: null }, submission: { logged: 0, target: null }, goalSet: false }),
      });
      expect(answer.lines[1]).toBe('Belum ada goal tahun ini: isi di **Lainnya › Saya › Goal Setting**.');
      expect(answer.link).toEqual({ href: '/goals', label: 'Buka Goal Setting' });
    });
  });

  describe('products and premiums', () => {
    it('answers Usia masuk PRUCinta? from the table in force, citing it', async () => {
      const { answer } = await ask('Usia masuk PRUCinta?');
      expect(answer.kind).toBe('product');
      expect(answer.lines[0]).toBe('Usia masuk PRUCinta: **21 – 60 tahun** (umur ulang tahun berikutnya).');
      expect(answer.source).toBe('Tabel premi PRUCinta · 1 Apr 2026');
    });

    it('answers entry age from the catalogue where no table is in force', async () => {
      const { answer } = await ask('umur masuk pruwell medical');
      expect(answer.lines).toEqual(['Usia masuk PRUWell Medical: **1 – 65 tahun**.']);
      expect(answer.source).toBe('Katalog produk · 26 Nov 2026');
    });

    it('asks, in one line, for what a premium still needs', async () => {
      const { answer, quotes } = await ask('premi prucinta 36 tahun');
      expect(answer).toEqual({
        kind: 'ask_missing',
        lines: ['Untuk premi PRUCinta, sebutkan jenis kelamin dan UP. Contoh: *pria 36 tahun UP 250 juta*.'],
        source: 'Tabel premi PRUCinta · 1 Apr 2026',
        link: null,
      });
      expect(quotes).toEqual([]);
    });

    it('quotes through the one calculation, every Cara bayar priced, and ends with cek ilustrasi resmi', async () => {
      const { answer, quotes } = await ask('premi PRUCinta pria 36 tahun UP 250 juta');
      expect(answer.kind).toBe('premium');
      expect(answer.lines).toEqual([
        'Premi PRUCinta, pria 36 th, UP Rp 250 Jt: **Rp 3.720.000 / tahun** · **Rp 310.000 / bulan**.',
        'Angka dari tabel premi, cek ilustrasi resmi.',
      ]);
      expect(answer.source).toBe('Tabel premi PRUCinta · 1 Apr 2026');
      expect(quotes[0]).toMatchObject({ age: 36, gender: 'male', upMinor: 250_000_000_00, frequency: null });
    });

    it('quotes the one Cara bayar asked', async () => {
      const { answer } = await ask('berapa premi pru cinta wanita 40 th up 500 juta bulanan');
      expect(answer.lines[0]).toBe('Premi PRUCinta, wanita 40 th, UP Rp 500 Jt: **Rp 310.000 / bulan**.');
    });

    it('never quotes a product with no table: it says so, cek ilustrasi resmi', async () => {
      const { answer } = await ask('premi PRUWell Medical pria 30 tahun');
      expect(answer.lines).toEqual(['PRUWell Medical belum punya tabel premi di AgencyBoost: cek ilustrasi resmi.']);
      sourced(answer);
    });

    it('Case 12: a product not offered is not found — Boost asks which, never quotes it', async () => {
      const { answer } = await ask('premi PRULink Generasi Baru pria 30 tahun', AGENT, { products: async () => [PRUCINTA] });
      expect(answer.kind).toBe('ask_missing');
      expect(answer.source).toBe('Katalog produk · 26 Nov 2026');
    });

    it('lists the offered catalogue for Produk apa saja?', async () => {
      const { answer } = await ask('produk apa saja yang dijual?');
      expect(answer.lines).toEqual(['**2 produk** aktif: PRUCinta, PRUWell Medical.']);
      expect(answer.source).toBe('Katalog produk · 26 Nov 2026');
    });

    it('finds the longest name: the syariah product over the conventional one', () => {
      expect(productIn('PRUWell Medical Syariah untuk 40 tahun', [PRUCINTA, PRUWELL])).toBe(PRUWELL);
      expect(productIn('pru cinta', [PRUCINTA, PRUWELL])).toBe(PRUCINTA);
      expect(productIn('premi apa', [PRUCINTA, PRUWELL])).toBeNull();
    });

    it('reads a pay term when the question gives one', () => {
      expect(payTermIn('masa bayar 10 tahun')).toBe('10');
      expect(payTermIn('bayar sampai usia 60')).toBe('to60');
      expect(payTermIn('pria 36 tahun')).toBeNull();
    });
  });

  describe('training', () => {
    it('names the offered modules whose title the question holds', async () => {
      const { answer } = await ask('training tentang closing');
      expect(answer).toEqual({
        kind: 'training',
        lines: ['Modul training yang cocok: **Closing yang efektif**.', 'Buka di **Lainnya › Saya › Training**.'],
        source: 'Training KPM · 26 Nov 2026',
        link: { href: '/training/SALES/CLOSE_1', label: 'Buka Closing yang efektif' },
      });
    });
  });

  describe('how to use the app', () => {
    it('answers Cara buat proposal? from the guide, naming where to tap', async () => {
      const { answer } = await ask('Cara buat proposal?');
      expect(answer.kind).toBe('howto');
      expect(answer.lines[0]).toContain('**Buat proposal**');
      expect(answer.source).toBe('Panduan · Proposal');
      expect(answer.link).toEqual({ href: '/proposal', label: 'Buka Proposal' });
    });

    it.each([
      ['gimana caranya isi aktivitas', 'log-activity'],
      ['cara tambah lead baru', 'add-lead'],
      ['ganti password', 'password'],
      ['dimana lihat agency update', 'agency-update-read'],
      ['cara kirim agency update', 'agency-update-post'],
      ['cara isi survei', 'surveys'],
      ['ganti bahasa ke inggris', 'language'],
    ])('reads “%s” as the %s guide', (question, id) => {
      expect(guideFor(wordsOf(question))?.id).toBe(id);
    });

    it('tells an agent who posts an Agency Update, and where to read one; an author how to post', async () => {
      const agent = (await ask('cara kirim agency update', AGENT)).answer;
      expect(agent.lines[0]).toBe('Agency Update dikirim oleh KPM Owner, KPM Admin dan core leader.');
      expect(agent.link).toBeNull();
      const owner = (await ask('cara kirim agency update', OWNER)).answer;
      expect(owner.lines[0]).toContain('ketuk **+**');
      expect(owner.link).toEqual({ href: '/agency-update/new', label: 'Buat Agency Update' });
    });
  });

  describe('out of scope or no data: one line, never a guess', () => {
    it.each(['siapa presiden indonesia', 'resep nasi goreng', 'halo'])('answers “%s” with the one line and where Boost looked', async (q) => {
      const { answer } = await ask(q);
      expect(answer).toEqual({
        kind: 'out_of_scope',
        lines: ['Maaf, Boost belum bisa menjawab itu. Tanya cara pakai app, produk dan training, atau angka Anda.'],
        source: 'Dicari di: Panduan · Katalog produk · Data Anda',
        link: null,
      });
    });
  });

  it('UI-261: every answer, of every kind, has a source line and at most three lines', async () => {
    const questions = [
      'Siapa di tim yang belum lapor?', 'Closing saya bulan ini?', 'Usia masuk PRUCinta?', 'premi prucinta pria 36 th up 250 jt',
      'premi prucinta', 'produk apa saja', 'training closing', 'cara buat proposal', 'apa itu blockchain', 'poin saya',
    ];
    for (const ctx of [AGENT, AB, OWNER]) {
      for (const q of questions) sourced((await ask(q, ctx)).answer);
    }
  });

  it('suggests the stop motion’s three to a field member, and the team question first to a leader', async () => {
    const answerer = new IntentBoostAnswerer(fakeFacts().facts);
    expect(await answerer.suggestions(AGENT)).toEqual(['Cara buat proposal?', 'Usia masuk PRUCinta?', 'Closing saya bulan ini?']);
    expect((await answerer.suggestions(AB))[0]).toBe('Siapa di tim yang belum lapor?');
  });

  it('reads the intents apart: a how-to is never a team or a numbers question', () => {
    expect(isTeamQuestion(wordsOf('cara tambah agent ke tim'))).toBe(false);
    expect(isTeamQuestion(wordsOf('siapa di tim yang belum lapor'))).toBe(true);
    expect(isNumbersQuestion(wordsOf('cara isi aktivitas'))).toBe(false);
    expect(isNumbersQuestion(wordsOf('aktivitas saya hari ini'))).toBe(true);
  });

  it('is the intent answerer — no model, and nothing in this module reads a key or calls one', () => {
    expect(new IntentBoostAnswerer(fakeFacts().facts).name).toBe('intent');
    for (const file of ['intent-answerer.ts', 'boost-facts.ts', 'tanya-boost.service.ts', 'boost-answerer.port.ts']) {
      const text = readFileSync(join(__dirname, file), 'utf8');
      expect([file, /process\.env|config\.get|@anthropic-ai|ClaudeProductDataReader|fetch\(/.test(text)]).toEqual([file, false]);
    }
  });

  it('every guide links to a page the route registry lists, and names its page', () => {
    const registry = readFileSync(join(__dirname, '../../../../docs/02-specs/route-registry.md'), 'utf8');
    for (const guide of BOOST_GUIDES) {
      expect(guide.page.length).toBeGreaterThan(2);
      if (guide.link) expect([guide.id, registry.includes(`\`${guide.link.href}\``)]).toEqual([guide.id, true]);
      if (guide.only) expect([guide.id, (guide.otherwise ?? []).length > 0]).toEqual([guide.id, true]);
    }
  });

  it('never answers a team question with names when the facts say the asker leads nobody by role', async () => {
    const { teamReads, answer } = await ask('siapa belum lapor', new RequestContext('u-x', 'none', {
      membershipId: 'mem-x', kpmId: FIXTURE_KPM, orgLevelCode: 'AGENT', hierarchyRole: 'agent', status: 'active',
      isKpmOwner: false, isKpmAdmin: false, directCount: 3,
    } as never));
    expect(teamReads).toHaveLength(1);
    expect(answer.kind).toBe('refusal');
  });
});
