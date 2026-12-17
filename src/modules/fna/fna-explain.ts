import { formatNumber } from '@/common/format/format';
import type { Language } from '@/domain/constants/language';
import { FNA_PENSION_ASSET_TYPES, type FnaPatokan } from '@/domain/constants/fna';
import { jtOf, type FnaAllocation, type FnaAnalysis, type FnaAnswers, type FnaGoalView, type FnaLayer } from './fna.formulas';
import { ASSET_WORDS_BY_LANGUAGE, GOAL_WORDS_BY_LANGUAGE, inSentence } from './fna-words';

/**
 * **Every calculated number explains itself the same way** (R7 and Appendix D, 14 Dec; UI-287) — four parts, always in
 * this order, written by the server beside the number (invariant §7):
 *
 * 1. **Result** — the number itself; 2. **Story** — one short sentence, plain words; 3. **Formula in words** — no
 * numbers; 4. **Formula with numbers** — the same order as 3, ends in *= result*.
 *
 * The ⓘ popover, the sheets (which have no ⓘ, R15) and the PDF's grey lines read the same parts. **A patokan in the words
 * carries its current value** (`FnaPatokan`), so a changed setting changes the explanation. Money from 1.000 jt is
 * written **M** with one decimal, below it jt; *maks 70% gaji* only where the cap changed the result.
 */
export interface FnaWhy {
  result: string;
  story: string;
  /** `null` where the number has no formula (a Kesehatan). */
  words: string | null;
  numbers: string | null;
}
export type FnaWhys = Record<string, FnaWhy>;

// ------------------------------------------------------------------------------------------------ figures

const r1 = (x: number): number => Math.round(x * 10) / 10;
/** `3,2` · `1.800` · `−1` in the figures' language (`3.2` · `1,800` in English). */
export function fig(x: number, f: Language): string {
  const v = r1(x);
  const s = formatNumber(Math.abs(v), Number.isInteger(v) ? 0 : 1, f);
  return v < 0 ? `−${s}` : s;
}
/** `40 jt` · `1,2 M` (R7: M from 1.000 jt, one decimal). */
export const money = (x: number, f: Language): string => (Math.abs(r1(x)) >= 1000 ? `${fig(x / 1000, f)} M` : `${fig(x, f)} jt`);
/** A number inside a formula of jt: bare below 1.000 (`140 − 40`), with its M above. */
const inner = (x: number, f: Language): string => (Math.abs(r1(x)) >= 1000 ? `${fig(x / 1000, f)} M` : fig(x, f));
const rp = (x: number, f: Language): string => (r1(x) < 0 ? `−Rp ${money(-x, f)}` : `Rp ${money(x, f)}`);

// ------------------------------------------------------------------------------------------------ words

const LAYER: Record<Language, Record<FnaLayer['key'], string>> = {
  id: { health: 'a Kesehatan', income: 'b Penghasilan', life: 'c Jiwa' },
  en: { health: 'a Health', income: 'b Income', life: 'c Life' },
};
const LETTER = { health: 'a', income: 'b', life: 'c' } as const;

/**
 * **Every explanation of one analysis**, by the key the screens and the PDF ask for: `finding.<section>`, `flow.<row>`,
 * `strategy`, `strategy.pension`, `step.<kind>`, `cover.<layer>`, `premium.<layer>`, `pension.<line>`, `sheet.<step>`,
 * and the Kalkulator's `calc.<tangga>` (`explainAllocation`).
 */
export function explain(a: FnaAnswers, an: FnaAnalysis, p: FnaPatokan, f: Language): FnaWhys {
  const id = f === 'id';
  const t = (idText: string, enText: string) => (id ? idText : enText);
  const out: FnaWhys = {};
  const set = (key: string, result: string, story: string, words: string | null = null, numbers: string | null = null) => {
    out[key] = { result, story, words, numbers };
  };
  const mo = t('/bln', '/mo');
  const n = (x: number) => inner(x, f);
  const m = (x: number) => money(x, f);
  const cf = an.cashflow;
  const em = an.emergency;
  const pr = an.protection;
  const pe = an.pension;
  const rate = (x: number) => formatNumber(x, Number.isInteger(x) ? 0 : 1, f);
  const growth = t(`tumbuh ${rate(p.investReturnPct)}%, inflasi ${rate(p.inflationPct)}%`, `grows ${rate(p.investReturnPct)}%, inflation ${rate(p.inflationPct)}%`);

  // 0 Alur uang.
  set('finding.cashflow', `${t('Sisa', 'Left')} ${rp(cf.spareJt, f)}${mo}`, t('Uang yang bisa disisihkan.', 'Money that can be set aside.'),
    t('Penghasilan − biaya hidup − cicilan', 'Income − living costs − instalments'),
    `${n(cf.incomeJt)} − ${n(cf.livingJt)} − ${n(cf.installmentJt)} = ${m(cf.spareJt)}`);
  set('flow.living', `${m(cf.livingJt)} (${cf.livingPct}%)`, t(`Batas aman ${p.livingMaxPct}% penghasilan.`, `Safe up to ${p.livingMaxPct}% of income.`),
    t('Biaya hidup ÷ penghasilan', 'Living costs ÷ income'), `${n(cf.livingJt)} ÷ ${n(cf.incomeJt)} = ${cf.livingPct}%`);
  set('flow.installment', `${m(cf.installmentJt)} (${cf.installmentPct}%)`, t(`Batas aman ${p.installmentMaxPct}% penghasilan.`, `Safe up to ${p.installmentMaxPct}% of income.`),
    t('Cicilan ÷ penghasilan', 'Instalments ÷ income'), `${n(cf.installmentJt)} ÷ ${n(cf.incomeJt)} = ${cf.installmentPct}%`);
  if (cf.fix) out['step.cashflow'] = cf.fix.minus ? out['finding.cashflow'] : out['flow.installment'];

  // 1 Dana darurat.
  const reserve = t(`Cadangan ${em.targetMonths} bulan untuk musibah.`, `A ${em.targetMonths}-month reserve for emergencies.`);
  const cost = t('biaya hidup + cicilan', 'living costs + instalments');
  // The month's cost written as its two parts — *(50 + 20) × 3* — never their sum alone (owner, 16 Dec).
  const costNums = `(${n(cf.livingJt)} + ${n(cf.installmentJt)})`;
  if (em.savedJt > em.targetJt) {
    set('finding.emergency', `${t('Lebih', 'Over by')} ${rp(em.savedJt - em.targetJt, f)}`, reserve,
      `${t('Sudah punya', 'Already have')} − (${cost}) × ${em.targetMonths}`, `${n(em.savedJt)} − ${costNums} × ${em.targetMonths} = ${m(em.savedJt - em.targetJt)}`);
  } else {
    set('finding.emergency', em.done ? t('Cukup', 'Enough') : `${t('Kurang', 'Short')} ${rp(em.gapJt, f)}`, reserve,
      `(${t('Biaya hidup', 'Living costs')} + ${t('cicilan', 'instalments')}) × ${em.targetMonths} − ${t('sudah punya', 'already have')}`,
      `${costNums} × ${em.targetMonths} − ${n(em.savedJt)} = ${m(em.gapJt)}`);
  }
  if (em.done) out['flow.emergency'] = out['finding.emergency'];
  else {
    set('flow.emergency', `${rp(em.monthlyJt, f)}${mo}`, t(`Cadangan terkumpul dalam ${em.fillMonths} bulan.`, `The reserve is full in ${em.fillMonths} months.`),
      t(`Kurang ÷ ${em.fillMonths} bulan`, `Short ÷ ${em.fillMonths} months`), `${n(em.gapJt)} ÷ ${em.fillMonths} = ${m(em.monthlyJt)}`);
  }
  out['step.emergency'] = out['flow.emergency'];
  if (em.starter) {
    set('step.starter', rp(em.starter.targetJt, f), t(`Cadangan awal ${em.starter.months} bulan dulu.`, `Start with a ${em.starter.months}-month reserve.`),
      `(${id ? 'Biaya hidup + cicilan' : 'Living costs + instalments'}) × ${em.starter.months}`, `${costNums} × ${em.starter.months} = ${m(em.starter.targetJt)}`);
  }

  // 2 Proteksi: which layers are missing, their premiums, and each layer's target.
  const missing = pr.layers.filter((l) => l.state === 'missing');
  const lifeLayer = pr.layers.find((l) => l.key === 'life')!;
  const notNeeded = lifeLayer.state === 'not_needed' ? t(' (c belum perlu)', ' (c not needed yet)') : '';
  if (missing.length === 0) {
    set('finding.protection', t('Sudah ada', 'In place'), t('Semua lapisan yang perlu sudah ada.', 'Every layer needed is in place.'));
  } else {
    const short = missing.map((l) => LAYER[f][l.key].slice(2).toLowerCase());
    const names = short.length === 1 ? short[0] : `${short.slice(0, -1).join(', ')} ${t('dan', 'and')} ${short[short.length - 1]}`;
    set('finding.protection', t('Belum ada', 'Not in place'), `${names.charAt(0).toUpperCase()}${names.slice(1)} ${t('belum terlindungi.', 'not protected yet.')}`,
      t('Lapisan yang belum ada', 'The layers not in place yet'), `${missing.map((l) => LAYER[f][l.key]).join(' + ')}${notNeeded}`);
  }
  set('flow.protection', missing.length === 0 ? t('Cukup', 'Enough') : `±${rp(pr.needJt, f)}${mo}`,
    missing.length === 0 ? t('Semua lapisan yang perlu sudah ada.', 'Every layer needed is in place.') : t('Premi lapisan yang belum ada.', 'Premiums of the layers not in place.'),
    missing.length === 0 ? null : missing.map((l) => `${t('premi', 'premium')} ${LETTER[l.key]}`).join(' + ').replace(/^./, (c) => c.toUpperCase()),
    missing.length === 0 ? null : `${missing.map((l) => n(l.premiumJt ?? 0)).join(' + ')} = ${m(pr.needJt)}`);
  if (missing.length > 0) out['step.protection'] = out['flow.protection'];
  const yearly = pr.yearlyIncomeJt;
  set('cover.health', t('Rawat inap selain BPJS', 'Inpatient beyond BPJS'), t('Biaya rumah sakit tanpa pakai tabungan.', 'Hospital bills without using savings.'));
  for (const l of pr.layers) {
    const cap = l.cappedFromJt !== null && l.coverJt !== null
      ? t(` · maksimum perusahaan ${m(l.coverJt)}`, ` · the company’s maximum ${m(l.coverJt)}`) : '';
    if (l.key === 'income' && l.coverJt !== null) {
      set('cover.income', rp(l.coverJt, f), t(`Sakit kritis: ${p.ciCoverYears} tahun tidak bisa kerja.`, `Critical illness: ${p.ciCoverYears} years unable to work.`),
        t(`Gaji setahun × ${p.ciCoverYears}`, `A year’s pay × ${p.ciCoverYears}`), `${m(yearly)} × ${p.ciCoverYears} = ${m(l.cappedFromJt ?? l.coverJt)}${cap}`);
    }
    if (l.key === 'life' && l.coverJt !== null) {
      const debt = l.mortgageJt > 0;
      const real = `(${t('hasil', 'return')} − ${t('inflasi', 'inflation')})`;
      set('cover.life', `± ${rp(l.coverJt, f)}`,
        debt ? t('Lunasi utang dulu, keluarga hidup dari hasil investasi.', 'Pay off the debts, then the family lives on the returns.')
          : t('Keluarga hidup dari hasil investasi.', 'The family lives on the investment returns.'),
        `${debt ? `${t('Sisa utang', 'Debt left')} + ` : ''}${debt ? t('biaya hidup setahun', 'a year’s living costs') : t('Biaya hidup setahun', 'A year’s living costs')} ÷ ${real}`,
        `${debt ? `${m(l.mortgageJt)} + ` : ''}${l.livingYearJt > 0 ? m(l.livingYearJt) : '0'} ÷ (${rate(p.investReturnPct)}% − ${rate(p.inflationPct)}%) = ${m(l.cappedFromJt ?? l.coverJt)}${cap}`);
    }
    if (l.premiumJt === null || !l.rate) {
      set(`premium.${l.key}`, t('Belum ada produk', 'No product yet'), t(`Tidak ada tabel premi untuk umur ${a.client.age} th.`, `No premium table covers age ${a.client.age}.`));
      continue;
    }
    const who = `${a.client.gender === 'female' ? t('wanita', 'female') : t('pria', 'male')} ${a.client.age}`;
    const smoker = a.client.smoker ? t('merokok', 'smoker') : t('tidak merokok', 'non-smoker');
    set(`premium.${l.key}`, `±${rp(l.premiumJt, f)}${mo}`,
      l.aboveTable ? t('Di atas tabel, perlu cek underwriting.', 'Above the table, needs an underwriting check.') : t('Perkiraan dari tabel premi.', 'An estimate from the premium table.'),
      l.coverJt === null ? t('Tarif tabel ÷ 11', 'Table rate ÷ 11') : t('Santunan × tarif tabel ÷ 11', 'Payout × table rate ÷ 11'),
      [l.coverJt === null ? null : m(l.coverJt), l.rate.productName, l.key === 'health' ? l.rate.plan : null, who, smoker].filter(Boolean).join(' · ') + ` = ${m(l.premiumJt)}`);
  }

  // 3 Tujuan.
  const goalName = (g: FnaGoalView) => g.label?.trim() || GOAL_WORDS_BY_LANGUAGE[f][g.type];
  /** Inside a sentence: what was typed, as typed; a kind in lower case. */
  const goalInner = (g: FnaGoalView) => g.label?.trim() || inSentence(GOAL_WORDS_BY_LANGUAGE[f][g.type]);
  if (an.goals.goals.length > 0) {
    const gs = an.goals.goals;
    const one = gs.length === 1 ? gs[0] : null;
    set('finding.goals', `${rp(an.goals.monthlyJt, f)}${mo}`,
      one ? t(`${goalName(one)} siap ${one.years} tahun lagi.`, `${goalName(one)} ready in ${one.years} years.`) : t('Semua tujuan siap tepat waktu.', 'Every goal ready on time.'),
      `(${t('Butuh', 'Needs')} − ${t('sudah ada', 'already have')}) ÷ ${t('bulan', 'months')}`,
      `${gs.map((g) => `(${n(g.targetJt)} − ${n(g.savedJt)}) ÷ ${g.years * 12}`).join(' + ')} = ${m(an.goals.monthlyJt)}`);
    gs.forEach((g, i) => set(`goal.${i}`, `${rp(g.monthlyJt, f)}${mo}`, t(`${goalName(g)} siap ${g.years} tahun lagi.`, `${goalName(g)} ready in ${g.years} years.`),
      `(${t('Butuh', 'Needs')} − ${t('sudah ada', 'already have')}) ÷ ${t('bulan', 'months')}`, `(${n(g.targetJt)} − ${n(g.savedJt)}) ÷ ${g.years * 12} = ${m(g.monthlyJt)}`));
    out['flow.goals'] = out['finding.goals'];
    out['sheet.goals'] = out['finding.goals'];
  }
  if (an.move) {
    // *Pindahkan kelebihan dana darurat*: the option applied, else the first.
    for (const o of an.move.options) {
      const change = `${n(o.beforeJt)} → ${m(o.afterJt)}${mo}`;
      const extra = m(o.amountJt);
      if (o.to === 'goals') {
        const g = o.goal === null ? undefined : an.goals.goals[o.goal];
        const saved = g ? g.savedJt - g.movedJt : 0;
        // One goal with nothing saved: Appendix D's own formula; otherwise what is there plus the extra.
        const simple = g !== undefined && an.goals.goals.length === 1 && saved <= 0;
        set('move.goals', change, t(`Kelebihan dana darurat untuk ${g ? goalInner(g) : 'tujuan'}.`, `Extra emergency fund for ${g ? goalInner(g) : 'the goals'}.`),
          simple ? t('(Butuh − kelebihan) ÷ bulan', '(Needs − extra) ÷ months') : t('Sudah ada + kelebihan', 'Already have + extra'),
          simple ? `(${n(g.targetJt)} − ${n(o.amountJt)}) ÷ ${g.years * 12} = ${m(o.afterJt)}`
            : `${m(saved)} + ${extra} = ${m(saved + o.amountJt)} → ${m(o.afterJt)}`);
      } else if (o.to === 'pension') {
        const had = pe.hasJt - pe.movedJt;
        set('move.pension', change, t('Kelebihan dana darurat untuk pensiun.', 'Extra emergency fund for retirement.'),
          t('Sudah punya + kelebihan', 'Already have + extra'), `${m(had)} + ${extra} = ${m(had + o.amountJt)} → ${m(o.afterJt)}`);
      } else {
        set('move.protection', change, t('Kelebihan dana darurat untuk premi.', 'Extra emergency fund for premiums.'),
          t('Premi tahun pertama', 'The first year’s premium'), `${n(o.beforeJt)} × 12 = ${m(o.beforeJt * 12)}`);
      }
    }
    const shown = an.move.options.find((o) => o.to === an.move!.chosen) ?? an.move.options[0];
    if (shown) out['step.extra'] = out[`move.${shown.to}`];
  }

  // 4 Pensiun.
  if (pe.retiredView) {
    const rv = pe.retiredView;
    if (rv.covered) {
      set('finding.pension', t('Cukup', 'Enough'), t('Penghasilan pensiun menutup biaya hidup.', 'Retirement income covers the living costs.'),
        t('Penghasilan pensiun − biaya hidup', 'Retirement income − living costs'), `${n(rv.incomeJt)} − ${n(rv.livingJt)} = ${m(rv.incomeJt - rv.livingJt)}`);
    } else {
      const age = rv.lastsToAge ?? a.client.age;
      set('finding.pension', `${t('Kurang', 'Short')} ${rp(rv.livingJt - rv.incomeJt, f)}${mo}`, t(`Cukup sampai usia ±${age}.`, `Lasts to age ±${age}.`),
        t('Tabungan ÷ kekurangan setahun + umur', 'Savings ÷ a year’s shortfall + age'), `${n(rv.savingsJt)} ÷ ${n(rv.shortYearJt)} + ${a.client.age} = ±${age}`);
    }
    out['flow.pension'] = out['finding.pension'];
  } else {
    // The basis: biaya hidup, or the cap where it cut it, plus the cicilan still running then (P0-10 point 1).
    const base = pe.capped ? t(`Biaya hidup (maks ${p.pensionIncomePct}% gaji)`, `Living costs (max ${p.pensionIncomePct}% of pay)`) : t('Biaya hidup', 'Living costs');
    const after = pe.installmentsAfterJt > 0;
    const words = after ? `(${base} + ${t('cicilan saat pensiun', 'instalments at retirement')})` : base;
    const living = pe.capped ? pe.capJt : pe.livingJt;
    const sumNow = after ? `(${n(living)} + ${m(pe.installmentsAfterJt)})` : m(living);
    const has = t('sudah punya', 'already have');
    set('finding.pension', pe.gapJt > 0 ? `${t('Kurang', 'Short')} ${rp(pe.gapJt, f)}` : t('Cukup', 'Enough'),
      t('Dana hidup setelah pensiun, tidak habis.', 'A fund to live on that never runs out.'),
      `${words} × 12 × ${p.pensionYears} − ${has}`,
      `${sumNow} × 12 × ${p.pensionYears} − ${pe.hasJt > 0 ? m(pe.hasJt) : '0'} = ${m(pe.fundNeededJt - pe.hasJt)}`);
    const saving = (age: number, months: number, monthly: number) => ({
      result: `± ${rp(monthly, f)}${mo}`,
      words: `${t('Kurang ÷ bulan', 'Short ÷ months')} · ${growth}`,
      numbers: `${m(pe.gapJt)} ÷ ${months} ${t('bulan', 'months')} · ${growth} = ${m(monthly)}`,
      story: t(`Ditabung sampai usia ${age}, naik ${rate(p.inflationPct)}% tiap tahun.`, `Saved until age ${age}, rising ${rate(p.inflationPct)}% a year.`),
    });
    out['flow.pension'] = saving(pe.retireAge, pe.months, pe.monthlyJt);
    out['pension.invest'] = out['flow.pension'];
    out['sheet.pension'] = {
      ...out['flow.pension'],
      words: `${words} × 12 × ${p.pensionYears} − ${has} · ${growth}`,
      numbers: `${sumNow} × 12 × ${p.pensionYears} − ${pe.hasJt > 0 ? m(pe.hasJt) : '0'} = ${m(pe.fundNeededJt - pe.hasJt)} → ${m(pe.monthlyJt)}${t(' / bln', ' / mo')}`,
    };
    if (pe.later) {
      const months = (pe.later.retireAge - a.client.age + 1) * 12;
      out['step.pension'] = {
        ...saving(pe.later.retireAge, months, pe.later.monthlyJt),
        story: t(`Pensiun ${pe.later.retireAge - pe.retireAge} tahun lebih lambat.`, `Retire ${pe.later.retireAge - pe.retireAge} years later.`),
        words: t(`Sama, ditabung sampai usia ${pe.later.retireAge}`, `The same, saved until age ${pe.later.retireAge}`),
      };
    }
    const st = an.strategy;
    const strategyMonths = (st.retireAge - a.client.age + 1) * 12;
    out['strategy.pension'] = saving(st.retireAge, strategyMonths, st.pensionMonthlyJt);
    set('pension.need', `${rp(pe.needMonthlyJt, f)}${mo}`, t('Biaya hidup per bulan saat pensiun.', 'Living costs a month in retirement.'), words, `${after ? `${n(living)} + ${n(pe.installmentsAfterJt)} = ` : ''}${m(pe.needMonthlyJt)}`);
    set('pension.fund', rp(pe.fundNeededJt, f), t('Dana hidup setelah pensiun, tidak habis.', 'A fund to live on that never runs out.'), `${words} × 12 × ${p.pensionYears}`, `${sumNow} × 12 × ${p.pensionYears} = ${m(pe.fundNeededJt)}`);
    const counted = a.assets.filter((x) => x.amountMinor && x.amountMinor > 0 && (FNA_PENSION_ASSET_TYPES as readonly string[]).includes(x.type)
      && !(em.depositCovers && x.type === 'deposit'));
    set('pension.has', rp(pe.hasJt, f), t('Yang sudah terkumpul untuk pensiun.', 'What is already saved for retirement.'),
      [t('Dana pensiun', 'Retirement fund'), ...counted.map((x) => inSentence(ASSET_WORDS_BY_LANGUAGE[f][x.type])), ...(pe.movedJt > 0 ? [t('kelebihan dana darurat', 'extra emergency fund')] : [])].join(' + '),
      `${[pe.fundJt, ...counted.map((x) => jtOf(x.amountMinor!)), ...(pe.movedJt > 0 ? [pe.movedJt] : [])].map(n).join(' + ')} = ${m(pe.hasJt)}`);
  }

  // 5 Warisan: what is written down, no amount a month.
  const owned = an.assets.items.filter((x) => (x.amountJt ?? 0) > 0);
  set('sheet.legacy', an.legacy.prepared ? t('Sudah disiapkan', 'Prepared') : t('Belum ada rencana', 'No plan yet'), t('Harta sampai ke orang yang tepat, tanpa ribut.', 'Assets reach the right people, without disputes.'),
    owned.length === 0 ? null : `${t('Harta tercatat', 'Assets on record')}: ${owned.map((x) => inSentence(ASSET_WORDS_BY_LANGUAGE[f][x.type])).join(' + ')}`,
    owned.length === 0 ? null : `${owned.map((x) => m(x.amountJt!)).join(' + ')} = ${m(an.assets.totalJt)}`);

  // Strategi.
  const st = an.strategy;
  const needs = r1(st.requiredJt - st.livingJt - cf.installmentJt);
  set('strategy', st.addJt > 0 ? `${t('Tambah', 'Add')} ${rp(st.addJt, f)}${mo}` : t('Sudah cukup', 'Already enough'),
    t('Penghasilan untuk sampai tangga ini.', 'The income that reaches this step.'), t('Biaya hidup + cicilan + kebutuhan − penghasilan', 'Living costs + instalments + needs − income'),
    `${n(st.livingJt)} + ${n(cf.installmentJt)} + ${n(needs)} − ${n(cf.incomeJt)} = ${st.addJt > 0 ? m(st.addJt) : `${fig(r1(st.requiredJt - cf.incomeJt), f)} → ${t('cukup', 'enough')}`}`);
  return out;
}

/** **The Kalkulator's *butuh x jt* ⓘ**: the same four parts, with or without a client. */
export function explainAllocation(k: FnaAllocation, p: FnaPatokan, f: Language): FnaWhys {
  const id = f === 'id';
  const t = (idText: string, enText: string) => (id ? idText : enText);
  const mo = t('/bln', '/mo');
  const n = (x: number) => inner(x, f);
  const m = (x: number) => money(x, f);
  const row = (key: string) => k.rows.find((r) => r.tangga === key)?.needJt ?? 0;
  const pct = (x: number) => formatNumber(x, Number.isInteger(x) ? 0 : 1, f);
  const growth = t(`tumbuh ${pct(k.pension.returnPct)}%, inflasi ${pct(p.inflationPct)}%`, `grows ${pct(k.pension.returnPct)}%, inflation ${pct(p.inflationPct)}%`);
  const missing = k.layers.filter((l) => l.state === 'missing');
  const needs = r1(k.rows.reduce((s, r) => s + r.needJt, 0));
  const gap = Math.max(0, k.pension.targetJt - k.pension.fundJt);
  return {
    'calc.emergency': {
      result: `${rp(row('emergency'), f)}${mo}`, story: t(`Cadangan terkumpul dalam ${k.fillMonths} bulan.`, `The reserve is full in ${k.fillMonths} months.`),
      words: t(`Kurang ÷ ${k.fillMonths} bulan`, `Short ÷ ${k.fillMonths} months`), numbers: `${n(k.emergencyGapJt)} ÷ ${k.fillMonths} = ${m(row('emergency'))}`,
    },
    'calc.protection': {
      result: `±${rp(row('protection'), f)}${mo}`, story: t('Premi lapisan yang belum ada.', 'Premiums of the layers not in place.'),
      words: missing.length === 0 ? null : missing.map((l) => `${t('premi', 'premium')} ${LETTER[l.key]}`).join(' + ').replace(/^./, (c) => c.toUpperCase()),
      numbers: missing.length === 0 ? null : `${missing.map((l) => n(l.costJt)).join(' + ')} = ${m(row('protection'))}`,
    },
    'calc.goals': {
      result: `${rp(row('goals'), f)}${mo}`, story: t('Semua tujuan siap tepat waktu.', 'Every goal ready on time.'),
      words: t('(Butuh − sudah ada) ÷ bulan', '(Needs − already have) ÷ months'),
      numbers: k.goals.length === 0 ? null : `${k.goals.map((g) => `${n(g.needJt)} ÷ ${g.years * 12}`).join(' + ')} = ${m(row('goals'))}`,
    },
    'calc.pension': {
      result: `± ${rp(row('pension'), f)}${mo}`,
      story: t(`Ditabung sampai usia ${k.pension.retireAge}, naik ${pct(p.inflationPct)}% tiap tahun.`, `Saved until age ${k.pension.retireAge}, rising ${pct(p.inflationPct)}% a year.`),
      words: `${t('Kurang ÷ bulan', 'Short ÷ months')} · ${growth}`,
      numbers: `${m(gap)} ÷ ${k.pension.yearsLeft * 12} ${t('bulan', 'months')} · ${growth} = ${m(row('pension'))}`,
    },
    'calc.left': {
      result: `${t('Sisa', 'Left')} ${rp(k.spareJt - needs, f)}`, story: t('Sisa setelah semua kebutuhan.', 'What is left after every need.'),
      words: t('Sisa − semua kebutuhan', 'Left − every need'), numbers: `${n(k.spareJt)} − ${n(needs)} = ${m(k.spareJt - needs)}`,
    },
  };
}

/** Parts 2–4 on one line: the PDF's grey line under a number (part 1 is the number itself). */
export const whyText = (w: FnaWhy | undefined): string => (w ? [w.story, w.words, w.numbers].filter(Boolean).join(' · ').replace('. ·', ' ·') : '');
