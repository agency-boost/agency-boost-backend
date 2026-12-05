import { Injectable } from '@nestjs/common';
import { RequestContext } from '@/common/context/request-context';
import { formatDate, formatRupiah, formatRupiahCompact } from '@/common/format/format';
import type { LocalDate } from '@/common/time/local-day';
import { TANYA_BOOST } from '@/domain/constants';
import type { PremiumFrequency } from '@/domain/constants/premium-tables';
import { leadsByRole } from '@/modules/home/home.service';
import type { PremiumQuoteView } from '@/modules/product-data/premium-quote.service';
import type { QuoteRequest } from '@/modules/product-data/premium-quote';
import { can } from '@/modules/rbac/permissions';
import { isOfficeSteward } from '@/common/auth/office-steward';
import { BoostAnswerer, type BoostAnswer } from './boost-answerer.port';
import { BoostFacts, type BoostProduct, type BoostTable } from './boost-facts';
import { BOOST_GUIDES, GENERIC_WORDS, type BoostGuide } from './boost-guides';
import { insuredFacts, plain, squeezed, wordsOf, type InsuredFacts } from './boost-text';

/** A day as a source line writes it: *26 Nov 2026*. Boost answers in Bahasa Indonesia (OD-585). */
const day = (d: LocalDate) => formatDate(d, 'id');
const rp = (minor: number) => formatRupiahCompact(minor, {}, 'id');
const rpFull = (minor: number) => formatRupiah(minor, 'id');
const pct = (part: number, of: number) => `${Math.round((part / of) * 100)}%`;

const PER: Record<PremiumFrequency, string> = {
  monthly: 'bulan', quarterly: '3 bulan', semiannual: '6 bulan', annual: 'tahun',
};

/** What Boost looked in when it cannot answer — the honest source line of *"I don't know"*. */
const SEARCHED = 'Dicari di: Panduan · Katalog produk · Data Anda';

/** The suggested questions on first open (R10 *"Suggested questions on first open"*; the stop motion's three). */
const SUGGESTED_FIELD = ['Cara buat proposal?', 'Usia masuk PRUCinta?', 'Closing saya bulan ini?'];
const SUGGESTED_LEADER = ['Siapa di tim yang belum lapor?', 'Cara buat proposal?', 'Closing saya bulan ini?'];

const hasAny = (words: ReadonlySet<string>, list: readonly string[]) => list.some((w) => words.has(w));

/** Names in capitals, as the design rules write a person (`DESIGN-RULES.md`, *Names*). */
const NAME = (name: string) => name.toUpperCase();

/**
 * **Tanya Boost without a language model** (P19.40-T3 AC-2; ADR-0299 §5; OD-493; R10; UI-261 (26 Nov); Cases 12, 14).
 *
 * The question's **intent** is read from its canonical words (`boost-text.ts`), in this order, the first that fits
 * answering:
 *
 * 1. **The team** — *siapa yang belum lapor*, *aktivitas tim hari ini*. A leader by role gets their downline (the Owner and
 *    an Admin their whole KPM); **anybody else is declined in one line and offered their own numbers** (Case 14).
 * 2. **A product** of the catalogue named in the question (*Aktif* only, `ProductOffer`; Case 12), or a product word —
 *    entry age, a premium through the one calculation (`quoteFor`; what is missing asked for in one line; **"cek
 *    ilustrasi resmi"** after every premium), or what the product is. *Produk apa saja?* lists the catalogue.
 * 3. **The asker's own numbers** — closing (the office's upload, as *Pencapaian* counts it), submission (*Submission
 *    polis* logged), APE, goal, activity, leads, points and streak.
 * 4. **A training module** named by its title.
 * 5. **How to use the app** — the curated guides (`BOOST_GUIDES`), by words.
 * 6. **Nothing fits**: one line saying so, and where Boost looked. **Never the nearest guess.**
 *
 * **Every answer ends with its source line** (`BoostAnswer.source`). Nothing is stored: the question is read, answered and
 * forgotten (ADR-0299 §6).
 */
@Injectable()
export class IntentBoostAnswerer extends BoostAnswerer {
  readonly name = 'intent';

  constructor(private readonly facts: BoostFacts) {
    super();
  }

  async suggestions(ctx: RequestContext): Promise<string[]> {
    return (leadsByRole(ctx) ? SUGGESTED_LEADER : SUGGESTED_FIELD).slice(0, TANYA_BOOST.SUGGESTIONS);
  }

  async answer(ctx: RequestContext, question: string): Promise<BoostAnswer> {
    const office = await this.facts.office(ctx);
    const words = wordsOf(question);
    const howTo = words.has('cara');

    if (!howTo && isTeamQuestion(words)) return this.team(ctx, words);

    const products = office.companyId ? await this.facts.products(office.companyId) : [];
    const product = productIn(question, products);
    if (product || (!howTo && isProductQuestion(words))) {
      return this.product(question, words, product, products, office.today, office.companyId);
    }

    if (!howTo && isNumbersQuestion(words)) {
      // A reading the asker's role does not have (a staff admin's Summary, say) is no data — one line, never a guess.
      return this.numbers(ctx, words).catch(() => ({
        kind: 'numbers' as const,
        lines: ['Angka Anda belum tersedia.'],
        source: `Data Anda · ${day(office.today)}`,
        link: null,
      }));
    }

    if (words.has('training')) {
      const found = await this.training(ctx, question, office.today);
      if (found) return found;
    }

    const guide = guideFor(words);
    if (guide) return this.guide(ctx, guide);

    return {
      kind: 'out_of_scope',
      lines: ['Maaf, Boost belum bisa menjawab itu. Tanya cara pakai app, produk dan training, atau angka Anda.'],
      source: SEARCHED,
      link: null,
    };
  }

  // ------------------------------------------------------------------------------------------------------- the team

  /** **Case 14**: a leader's downline today, or — for anybody who does not lead — one line, and their own numbers. */
  private async team(ctx: RequestContext, words: ReadonlySet<string>): Promise<BoostAnswer> {
    const team = await this.facts.team(ctx);
    if (!team) {
      const mine = await this.facts.myActivity(ctx);
      return {
        kind: 'refusal',
        lines: ['Data tim hanya untuk leader.', `Aktivitas Anda hari ini: **${mine.counts.today}**.`],
        source: `Data Anda · ${day(mine.today)}`,
        link: { href: '/activity/log', label: 'Buka Log Activity' },
      };
    }
    const source = `Data tim Anda · ${day(team.today)}`;
    const total = team.people.length;
    if (total === 0) {
      return { kind: 'team', lines: ['Belum ada orang di tim Anda.'], source, link: { href: '/unit/dashboard', label: 'Buka Unit' } };
    }
    const missing = team.people.filter((p) => p.today === null);
    const reported = total - missing.length;
    if (words.has('belumlapor') || words.has('siapa')) {
      if (missing.length === 0) {
        return { kind: 'team', lines: [`Semua **${total}** orang di tim Anda sudah lapor hari ini.`], source, link: null };
      }
      const shown = missing.slice(0, TANYA_BOOST.TEAM_NAMES_SHOWN).map((p) => NAME(p.name));
      const more = missing.length - shown.length;
      return {
        kind: 'team',
        lines: [
          `**${missing.length} dari ${total}** belum lapor hari ini:`,
          `${shown.join(', ')}${more > 0 ? ` +${more} lainnya` : ''}.`,
        ],
        source,
        link: { href: '/unit/dashboard', label: 'Buka Unit' },
      };
    }
    const sum = team.people.reduce((n, p) => n + (p.today ?? 0), 0);
    return {
      kind: 'team',
      lines: [`Tim Anda hari ini: **${reported} dari ${total}** sudah lapor, total **${sum}** aktivitas.`],
      source,
      link: { href: '/unit/dashboard', label: 'Buka Unit' },
    };
  }

  // ---------------------------------------------------------------------------------------------------- products

  private async product(
    question: string, words: ReadonlySet<string>, product: BoostProduct | null,
    products: readonly BoostProduct[], today: LocalDate, companyId: string | null,
  ): Promise<BoostAnswer> {
    const catalogue = `Katalog produk · ${day(today)}`;
    const insured = insuredFacts(question);
    const asksPremium = words.has('premi') || insured.upMinor !== null || insured.gender !== null
      || (insured.age !== null && !words.has('masuk'));

    if (!product) {
      if (asksPremium || words.has('umur')) {
        return {
          kind: 'ask_missing',
          lines: ['Produk yang mana? Sebutkan namanya, misalnya: *premi PRUCinta pria 36 tahun UP 250 juta*.'],
          source: catalogue,
          link: null,
        };
      }
      if (products.length === 0) {
        return { kind: 'product', lines: ['Belum ada produk aktif di katalog KPM Anda.'], source: catalogue, link: null };
      }
      const shown = products.slice(0, TANYA_BOOST.PRODUCTS_SHOWN).map((p) => p.name);
      const more = products.length - shown.length;
      return {
        kind: 'product',
        lines: [`**${products.length} produk** aktif: ${shown.join(', ')}${more > 0 ? ` +${more} lainnya` : ''}.`],
        source: catalogue,
        link: { href: '/product-catalog', label: 'Buka katalog' },
      };
    }

    const table = await this.facts.table(product.productId, today);
    const tableSource = table ? `Tabel premi ${product.name} · ${day(table.effectiveFrom)}` : catalogue;

    if (words.has('umur') && insured.age === null) {
      return this.entryAge(product, table, tableSource, catalogue);
    }
    if (asksPremium) {
      return this.premium(product, table, tableSource, catalogue, insured, question, today, companyId as string);
    }
    const lines = [`**${product.name}**${product.syariahName ? ` (syariah: ${product.syariahName})` : ''}.`];
    if (product.entryAge) lines.push(`Usia masuk **${product.entryAge.min}–${product.entryAge.max} tahun**.`);
    lines.push('Detail dan skripnya di **Lainnya › Aktivitas › Sales › Product Catalog**.');
    return {
      kind: 'product', lines, source: catalogue,
      link: { href: `/product-catalog/${encodeURIComponent(product.code)}`, label: `Buka ${product.name}` },
    };
  }

  private entryAge(product: BoostProduct, table: BoostTable | null, tableSource: string, catalogue: string): BoostAnswer {
    const ages = table?.summary?.ages ?? null;
    if (ages) {
      const lines = [`Usia masuk ${product.name}: **${ages.min} – ${ages.max} tahun** (umur ulang tahun berikutnya).`];
      const ups = table?.summary?.ups ?? [];
      if (ups.length > 0) lines.push(`UP di tabel: ${ups.slice(0, 6).map(rp).join(' · ')}${ups.length > 6 ? ' …' : ''}.`);
      return { kind: 'product', lines, source: tableSource, link: null };
    }
    if (product.entryAge) {
      return {
        kind: 'product',
        lines: [`Usia masuk ${product.name}: **${product.entryAge.min} – ${product.entryAge.max} tahun**.`],
        source: catalogue,
        link: null,
      };
    }
    return {
      kind: 'product',
      lines: [`Usia masuk ${product.name} belum tercatat di katalog maupun tabel premi.`],
      source: catalogue,
      link: null,
    };
  }

  private async premium(
    product: BoostProduct, table: BoostTable | null, tableSource: string, catalogue: string, insured: InsuredFacts,
    question: string, today: LocalDate, companyId: string,
  ): Promise<BoostAnswer> {
    if (!table || !table.summary) {
      return {
        kind: 'product',
        lines: [`${product.name} belum punya tabel premi di AgencyBoost: cek ilustrasi resmi.`],
        source: catalogue,
        link: null,
      };
    }
    const summary = table.summary;
    const missing: string[] = [];
    if (insured.age === null) missing.push('umur');
    if (insured.gender === null && summary.genders.length > 1) missing.push('jenis kelamin');
    if (insured.upMinor === null && summary.ups.length > 1 && summary.kind !== 'fixed_premium') missing.push('UP');
    if (missing.length > 0) {
      return {
        kind: 'ask_missing',
        lines: [`Untuk premi ${product.name}, sebutkan ${listOf(missing)}. Contoh: *pria 36 tahun UP 250 juta*.`],
        source: tableSource,
        link: null,
      };
    }

    const req: QuoteRequest = {
      age: insured.age as number,
      gender: insured.gender ?? summary.genders[0] ?? 'male',
      smoker: insured.smoker,
      upMinor: insured.upMinor ?? (summary.ups.length === 1 ? summary.ups[0] : null),
      frequency: insured.frequency,
      payTerm: payTermIn(question),
      variant: choiceIn(question, summary.variants),
      plan: choiceIn(question, summary.plans),
      option: choiceIn(question, summary.options),
    };
    const who = `${req.gender === 'female' ? 'wanita' : 'pria'} ${req.age} th${req.upMinor ? `, UP ${rp(req.upMinor)}` : ''}`;
    let result = await this.facts.quote(companyId, product.productId, req, today);

    // *Cara bayar* not said: every one the table prices, listed — never one chosen for the asker.
    if (result.state === 'needs_choice' && 'missing' in result && result.missing === 'frequency') {
      const offered = result.choices.frequencies.filter((f) => f.available).map((f) => f.value);
      const priced: string[] = [];
      for (const frequency of (['annual', 'monthly'] as PremiumFrequency[]).filter((f) => offered.includes(f))) {
        const one = await this.facts.quote(companyId, product.productId, { ...req, frequency }, today);
        if (one.state === 'ok' && 'premiumMinor' in one && one.premiumMinor !== null) {
          priced.push(`**${rpFull(one.premiumMinor)} / ${PER[frequency]}**`);
          result = one;
        }
      }
      if (priced.length > 0) {
        return {
          kind: 'premium',
          lines: [`Premi ${product.name}, ${who}: ${priced.join(' · ')}.`, 'Angka dari tabel premi, cek ilustrasi resmi.'],
          source: tableSource,
          link: null,
        };
      }
    }
    return this.premiumAnswer(product, result, who, tableSource);
  }

  private premiumAnswer(product: BoostProduct, result: PremiumQuoteView, who: string, source: string): BoostAnswer {
    if (result.state === 'ok' && 'premiumMinor' in result && result.premiumMinor !== null) {
      const per = result.frequency ? ` / ${PER[result.frequency]}` : '';
      const up = result.upMinor !== null && !who.includes('UP') ? `, UP ${rp(result.upMinor)}` : '';
      return {
        kind: 'premium',
        lines: [`Premi ${product.name}, ${who}${up}: **${rpFull(result.premiumMinor)}${per}**.`, 'Angka dari tabel premi, cek ilustrasi resmi.'],
        source,
        link: null,
      };
    }
    if (result.state === 'no_table' || !('choices' in result)) {
      return { kind: 'product', lines: [`${product.name} belum punya tabel premi di AgencyBoost: cek ilustrasi resmi.`], source, link: null };
    }
    const ask = (line: string): BoostAnswer => ({ kind: 'ask_missing', lines: [line], source, link: null });
    switch (result.state) {
      case 'age_outside':
        return ask(`Tabel premi ${product.name} untuk umur ${result.ages.min}–${result.ages.max} tahun.`);
      case 'up_not_in_table':
        return ask(`UP itu tidak ada di tabel. Pilih: ${result.choices.ups.filter((u) => u.available).map((u) => rp(u.value)).join(', ')}.`);
      case 'needs_choice': {
        const options = choicesFor(result);
        return ask(options ?? `Tabel premi ${product.name} butuh pilihan lagi: cek ilustrasi resmi.`);
      }
      default:
        return ask(`Tabel premi ${product.name} tidak punya premi untuk pilihan itu: cek ilustrasi resmi.`);
    }
  }

  // ------------------------------------------------------------------------------------------------ my numbers

  private async numbers(ctx: RequestContext, words: ReadonlySet<string>): Promise<BoostAnswer> {
    if (hasAny(words, ['streak', 'poin'])) {
      const points = await this.facts.myPoints(ctx).catch(() => null);
      const { today } = await this.facts.office(ctx);
      const source = `Data Anda · ${day(today)}`;
      if (!points) return { kind: 'numbers', lines: ['Poin dan streak belum tersedia untuk Anda.'], source, link: null };
      const lines = words.has('streak')
        ? [`Streak Anda **${points.streak} hari** (rekor ${points.record}).${points.loggedToday ? '' : ' Isi aktivitas hari ini agar tetap aman.'}`]
        : [`**${points.points} poin** tahun ini · tier **${points.tier}**.`];
      if (!words.has('streak') && points.next && points.toNext !== null) lines.push(`**${points.toNext} poin** lagi ke ${points.next}.`);
      return { kind: 'numbers', lines, source, link: null };
    }

    const mine = await this.facts.mine(ctx);
    const source = `Data Anda · ${day(mine.today)}`;
    const goalLink = { href: '/goals', label: 'Buka Goal Setting' };

    // *Target n. Kurang m.* — the month's policies to close (`POLICY_COUNT_TARGET`), or where to set a goal.
    const against = (count: number, target: number | null): string[] => {
      if (target !== null && target > 0) {
        return [count >= target ? `Target ${target}: **tercapai**.` : `Target ${target}. Kurang **${target - count}**.`];
      }
      return mine.goalSet ? [] : ['Belum ada goal tahun ini: isi di **Lainnya › Saya › Goal Setting**.'];
    };
    const summaryLink = mine.goalSet ? { href: '/summary', label: 'Buka Summary' } : goalLink;

    if (words.has('closing')) {
      // **The app's one closing** (R5, R8; OD-533): a policy in the office's upload, dated by it — as *Pencapaian* and
      // *Bintang KPM* count it. Never the *Submission polis* logged (the walk of 19.32–19.41, finding 1).
      const { uploaded, target } = mine.closing;
      if (uploaded === null) {
        return { kind: 'numbers', lines: ['Closing Anda belum tersedia.'], source, link: null };
      }
      return {
        kind: 'numbers',
        lines: [`**${uploaded} closing** bulan ini · APE **${rp(mine.apeMonth.minor)}**.`, ...against(uploaded, target)],
        source: `Data Anda · Unggahan KPM · ${day(mine.today)}`,
        link: summaryLink,
      };
    }
    if (words.has('submission')) {
      const { logged, target } = mine.submission;
      return {
        kind: 'numbers',
        lines: [`**${logged} submission polis** bulan ini.`, ...against(logged, target)],
        source,
        link: summaryLink,
      };
    }
    if (hasAny(words, ['goal', 'ape'])) {
      if (!mine.goalSet || !mine.apeYear.targetMinor) {
        return {
          kind: 'numbers',
          lines: [`APE Anda tahun ini **${rp(mine.apeYear.minor)}**.`, 'Belum ada goal tahun ini: isi di **Lainnya › Saya › Goal Setting**.'],
          source,
          link: goalLink,
        };
      }
      const lines = [
        `Goal tahun ini: **${rp(mine.apeYear.minor)}** dari ${rp(mine.apeYear.targetMinor)} (**${pct(mine.apeYear.minor, mine.apeYear.targetMinor)}**).`,
      ];
      if (mine.apeMonth.targetMinor) {
        lines.push(`Bulan ini: **${rp(mine.apeMonth.minor)}** dari ${rp(mine.apeMonth.targetMinor)}.`);
      }
      return { kind: 'numbers', lines, source, link: { href: '/summary', label: 'Buka Summary' } };
    }
    if (words.has('leads')) {
      return {
        kind: 'numbers',
        lines: [`Anda punya **${mine.leads} lead** terbuka.`],
        source,
        link: { href: '/leads', label: 'Buka Leads' },
      };
    }
    const { today, week, month } = mine.activity;
    const line = words.has('hariini')
      ? `Aktivitas Anda hari ini: **${today}**.`
      : words.has('mingguini')
        ? `Aktivitas Anda minggu ini: **${week}**.`
        : words.has('bulanini')
          ? `Aktivitas Anda bulan ini: **${month}**.`
          : `Aktivitas Anda: hari ini **${today}** · minggu ini **${week}** · bulan ini **${month}**.`;
    return { kind: 'numbers', lines: [line], source, link: { href: '/activity/log', label: 'Buka Log Activity' } };
  }

  // -------------------------------------------------------------------------------------------------- training

  private async training(ctx: RequestContext, question: string, today: LocalDate): Promise<BoostAnswer | null> {
    const asked = [...wordsOf(question)].filter((w) => !['training', 'cara', 'lihat', 'saya', 'tentang', 'soal'].includes(w));
    if (asked.length === 0) return null;
    const modules = await this.facts.modules(ctx);
    const found = modules
      .map((m) => ({ m, score: asked.filter((w) => w.length > 2 && plain(m.title).includes(w)).length }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, TANYA_BOOST.TRAINING_SHOWN)
      .map((x) => x.m);
    if (found.length === 0) return null;
    const first = found[0];
    return {
      kind: 'training',
      lines: [
        `Modul training yang cocok: ${found.map((m) => `**${m.title}**`).join(', ')}.`,
        'Buka di **Lainnya › Saya › Training**.',
      ],
      source: `Training KPM · ${day(today)}`,
      link: {
        href: `/training/${encodeURIComponent(first.categoryCode)}/${encodeURIComponent(first.code)}`,
        label: `Buka ${first.title}`,
      },
    };
  }

  // ---------------------------------------------------------------------------------------------------- how-to

  private guide(ctx: RequestContext, guide: BoostGuide): BoostAnswer {
    const fits = !guide.only
      || (guide.only === 'leader' && leadsByRole(ctx))
      || (guide.only === 'author' && can(ctx, 'agency_update:post'))
      || (guide.only === 'steward' && isOfficeSteward(ctx));
    return {
      kind: 'howto',
      lines: fits ? guide.lines : guide.otherwise ?? guide.lines,
      source: `Panduan · ${guide.page}`,
      link: fits ? guide.link : null,
    };
  }
}

// ---------------------------------------------------------------------------------------------- the intents, pure

/** *Siapa di tim yang belum lapor?*, *aktivitas tim hari ini*: about other people's numbers. */
export function isTeamQuestion(words: ReadonlySet<string>): boolean {
  if (words.has('belumlapor')) return true;
  return words.has('tim') && hasAny(words, [
    'siapa', 'berapa', 'aktivitas', 'closing', 'submission', 'leads', 'goal', 'ape', 'hariini', 'mingguini', 'bulanini', 'isi',
  ]);
}

/** A product word with no product named: *produk apa saja*, *premi berapa*, *usia masuk*. */
export function isProductQuestion(words: ReadonlySet<string>): boolean {
  return hasAny(words, ['produk', 'premi', 'up']) || (words.has('umur') && words.has('masuk'));
}

/** About the asker's own numbers: a figure's word, and the asker or a period. */
export function isNumbersQuestion(words: ReadonlySet<string>): boolean {
  if (hasAny(words, ['streak', 'poin'])) return true;
  return hasAny(words, ['closing', 'submission', 'aktivitas', 'leads', 'goal', 'ape'])
    && hasAny(words, ['saya', 'berapa', 'hariini', 'mingguini', 'bulanini', 'tahunini', 'capai', 'progres', 'progress']);
}

/**
 * **The offered product a question names** — by its name, its syariah name or its code, letters and digits alone
 * (*pru cinta* is *PRUCinta*); the longest name found wins (*PRUWell Medical Syariah* over *PRUWell Medical*). A product
 * that is not offered is never found: it is not in the list (Case 12).
 */
export function productIn(question: string, products: readonly BoostProduct[]): BoostProduct | null {
  const text = squeezed(question);
  let best: { product: BoostProduct; length: number } | null = null;
  for (const product of products) {
    for (const name of [product.name, product.syariahName, product.code]) {
      if (!name) continue;
      const key = squeezed(name);
      if (key.length >= 4 && text.includes(key) && (!best || key.length > best.length)) best = { product, length: key.length };
    }
  }
  return best?.product ?? null;
}

/**
 * **The guide a question asks for**: its topic word present, and at least `MATCH_THRESHOLD` of its words — the highest
 * share wins, the first listed on a tie. `null` below it.
 */
export function guideFor(words: ReadonlySet<string>): BoostGuide | null {
  let best: { guide: BoostGuide; score: number } | null = null;
  for (const guide of BOOST_GUIDES) {
    const [topic] = guide.keys;
    if (!words.has(topic) || GENERIC_WORDS.has(topic)) continue;
    const score = guide.keys.filter((k) => words.has(k)).length / guide.keys.length;
    if (score >= TANYA_BOOST.MATCH_THRESHOLD && (!best || score > best.score)) best = { guide, score };
  }
  return best?.guide ?? null;
}

/** *masa bayar 10*, *bayar 10 tahun*, *sampai usia 60*: a pay term's key, or `null`. */
export function payTermIn(question: string): string | null {
  const text = plain(question);
  const years = /\bmasa bayar\s*(\d{1,2})\b|\bbayar\s*(\d{1,2})\s*(?:tahun|thn|th)\b/.exec(text);
  if (years) return String(Number(years[1] ?? years[2]));
  const toAge = /\b(?:sampai|hingga|s d)\s*(?:usia|umur)\s*(\d{2,3})\b/.exec(text);
  return toAge ? `to${Number(toAge[1])}` : null;
}

/** One of a table's named values (a plan, a variant, an option) the question names, or `null`. */
export function choiceIn(question: string, values: readonly string[]): string | null {
  const text = squeezed(question);
  const named = values.filter((v) => squeezed(v).length > 0 && text.includes(squeezed(v)));
  return named.sort((a, b) => squeezed(b).length - squeezed(a).length)[0] ?? null;
}

/** *umur, jenis kelamin dan UP*. */
function listOf(items: readonly string[]): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} dan ${items[items.length - 1]}`;
}

/** **What is still to choose**, as one line listing what the table prices for this person. */
function choicesFor(result: Extract<PremiumQuoteView, { choices: unknown }>): string | null {
  const { choices } = result;
  switch (result.missing) {
    case 'payTerm': {
      const open = choices.payTerms.filter((t) => t.available);
      return open.length ? `Pilih masa bayar: ${open.map((t) => (t.years !== null ? `${t.years} tahun` : `sampai usia ${t.toAge}`)).join(', ')}.` : null;
    }
    case 'up': {
      const open = choices.ups.filter((u) => u.available);
      return open.length ? `Pilih UP: ${open.map((u) => rp(u.value)).join(', ')}.` : null;
    }
    case 'plan':
    case 'variant':
    case 'option': {
      const list = (result.missing === 'plan' ? choices.plans : result.missing === 'variant' ? choices.variants : choices.options)
        .filter((c) => c.available).map((c) => c.value);
      return list.length ? `Pilih ${result.missing === 'plan' ? 'plan' : 'pilihan'}: ${list.join(', ')}.` : null;
    }
    default:
      return null;
  }
}
