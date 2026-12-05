import mongoose from 'mongoose';

/** What one run did. Printed by `run.ts`, so the deploy log is the record of it. */
export interface FnaP0Result {
  /** Saved analyses rewritten in P0's shape. */
  analyses: number;
  /** Analyses already in it: a second run, or one saved since 19.44. */
  current: number;
  /** Retired patokan removed from the platform's settings (`premiumBudgetPct`, `emergencyMonthsSelfEmployedMax`). */
  patokan: number;
}

/** The patokan P19.44 retired (ADR-0304 §4): the *anggaran premi 10%* (P0-6) and the self-employed's *…12×* (P0-5). */
const RETIRED = ['premiumBudgetPct', 'emergencyMonthsSelfEmployedMax'] as const;
const NO_ROW = { amountMinor: null, yearsLeft: null };

/**
 * **The Financial Needs Analysis in P0's shape** (P19.44; [ADR-0304](../../../docs/04-adr/0304-the-financial-needs-analysis-p0-one-protection-number-the-pension-on-living-costs-pekerjaan-and-cara-hitung.md)
 * §4, §6; `fna-p0-spec-2026-12-02.md` P0-1, P0-5, P0-6, P0-10).
 *
 * - **The retired patokan leave `platformSettings.fnaPatokan`** — the 10% premium budget (*"Drop the proteksi 10% Super
 *   Admin setting"*) and the self-employed's upper end (*Wiraswasta* is 9 months, one number). The value removed is kept
 *   under `migrated0087` so `down` can put it back.
 * - **Every saved analysis (`fnaAnalyses`) is rewritten in P0's answers**, as the API reads one it was not given
 *   (`normaliseAnswers`): *Usaha sendiri* → *Pekerjaan Wiraswasta*, else *Karyawan*; ***Ada tanggungan?*** by its default
 *   (married or a child); the one cicilan → the *Lainnya* row with no *sisa*; no credit-cover answer, no loan, no *sisa
 *   utang*, no pension income; the plan nothing moved. **The age is kept as it was saved** (OD-653): the record cannot
 *   tell a typed age from one at the next birthday, and the agent sees *Umur* when reopening it. **The stored result is
 *   not touched** — it is the record of what the client was told (its `ladder`, which the lead's sheet reads, unchanged).
 *   What it replaced is kept under `migrated0087`.
 *
 * **Idempotent**: an analysis already with a *Pekerjaan* is counted `current`; on an empty database it reads nothing and
 * creates no collection. Soft-deleted analyses are rewritten too (one shape for every row).
 */
export async function up(db: mongoose.mongo.Db): Promise<FnaP0Result> {
  const result: FnaP0Result = { analyses: 0, current: 0, patokan: 0 };
  const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));

  if (names.has('platformSettings')) {
    const settings = db.collection('platformSettings');
    for (const row of await settings.find({ $or: RETIRED.map((k) => ({ [`fnaPatokan.${k}`]: { $exists: true } })) }).toArray()) {
      const held = (row.fnaPatokan ?? {}) as Record<string, number>;
      const kept = Object.fromEntries(RETIRED.filter((k) => k in held).map((k) => [k, held[k]]));
      const res = await settings.updateOne(
        { _id: row._id },
        { $unset: Object.fromEntries(RETIRED.map((k) => [`fnaPatokan.${k}`, ''])), $set: { 'migrated0087.fnaPatokan': kept } },
      );
      result.patokan += res.modifiedCount ? Object.keys(kept).length : 0;
    }
  }

  if (names.has('fnaAnalyses')) {
    const analyses = db.collection('fnaAnalyses');
    result.current = await analyses.countDocuments({ 'answers.client.job': { $exists: true } });
    const rows = await analyses.find({ 'answers.client.job': { $exists: false } }, { projection: { answers: 1, plan: 1 } }).sort({ _id: 1 }).toArray();
    for (const row of rows) {
      const a = (row.answers ?? {}) as Record<string, Record<string, unknown> & { [k: string]: unknown }>;
      const client = (a.client ?? {}) as { married?: boolean; children?: number; selfEmployed?: boolean };
      const cashflow = (a.cashflow ?? {}) as { installmentMinor?: number };
      const installment = typeof cashflow.installmentMinor === 'number' && cashflow.installmentMinor > 0 ? cashflow.installmentMinor : null;
      const goals = (Array.isArray(a.goals) ? a.goals : []) as Record<string, unknown>[];
      const assets = (Array.isArray(a.assets) ? a.assets : []) as Record<string, unknown>[];
      const res = await analyses.updateOne(
        { _id: row._id, 'answers.client.job': { $exists: false } },
        {
          $set: {
            'answers.client.job': client.selfEmployed ? 'self_employed' : 'employee',
            'answers.client.dependants': !!client.married || (client.children ?? 0) > 0,
            'answers.cashflow.installments': { mortgage: NO_ROW, vehicle: NO_ROW, card: NO_ROW, other: { amountMinor: installment, yearsLeft: null } },
            'answers.cashflow.creditCover': null,
            'answers.goals': goals.map((g) => ({ ...g, loan: g.loan ?? null })),
            'answers.assets': assets.map((x) => ({ ...x, debtMinor: x.debtMinor ?? null })),
            'answers.pension.incomeMinor': 0,
            'plan.emergencyMove': null,
            migrated0087: { selfEmployed: client.selfEmployed ?? null, installmentMinor: cashflow.installmentMinor ?? null },
          },
          $unset: { 'answers.client.selfEmployed': '', 'answers.cashflow.installmentMinor': '' },
        },
      );
      result.analyses += res.modifiedCount;
    }
  }
  return result;
}

/** **Back** (call it by hand): what this run wrote is undone — the patokan put back, the analyses in 19.39's shape. */
export async function down(db: mongoose.mongo.Db): Promise<{ analyses: number; patokan: number }> {
  const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  let patokan = 0;
  let analyses = 0;
  if (names.has('platformSettings')) {
    const settings = db.collection('platformSettings');
    for (const row of await settings.find({ 'migrated0087.fnaPatokan': { $exists: true } }).toArray()) {
      const kept = (row.migrated0087?.fnaPatokan ?? {}) as Record<string, number>;
      await settings.updateOne({ _id: row._id }, {
        $set: Object.fromEntries(Object.entries(kept).map(([k, v]) => [`fnaPatokan.${k}`, v])), $unset: { migrated0087: '' },
      });
      patokan += Object.keys(kept).length;
    }
  }
  if (names.has('fnaAnalyses')) {
    const analyses0 = db.collection('fnaAnalyses');
    for (const row of await analyses0.find({ migrated0087: { $exists: true } }).toArray()) {
      const was = row.migrated0087 as { selfEmployed: boolean | null; installmentMinor: number | null };
      const res = await analyses0.updateOne({ _id: row._id }, {
        $set: { 'answers.client.selfEmployed': !!was.selfEmployed, 'answers.cashflow.installmentMinor': was.installmentMinor ?? 0 },
        $unset: {
          'answers.client.job': '', 'answers.client.dependants': '', 'answers.cashflow.installments': '', 'answers.cashflow.creditCover': '',
          'answers.pension.incomeMinor': '', 'plan.emergencyMove': '', migrated0087: '',
        },
      });
      analyses += res.modifiedCount;
    }
  }
  return { analyses, patokan };
}
