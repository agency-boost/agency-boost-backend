import mongoose from 'mongoose';
import { FNA_PATOKAN_DEFAULTS } from '@/domain/constants/fna';
import { analyse, DEFAULT_PLAN, normaliseAnswers, type FnaAnswers } from '@/modules/fna/fna.formulas';
import { KARTIKA_MOCKUP_RATES } from '@/seed/fna-fixture';
import { startMongo, stopMongo } from '../../test/mongo';
import { down, up } from './0087-fna-p0';

const JT = 100_000_000;

/**
 * **The Financial Needs Analysis in P0's shape** (P19.44; ADR-0304 §4, §6): the retired patokan leave the platform's
 * settings; every saved analysis is rewritten in P0's answers and still opens — its age and its stored result as saved;
 * `down` puts back what the run took.
 */
describe('0087 — the Financial Needs Analysis in P0’s shape (ADR-0304 §4, §6)', () => {
  const db = () => mongoose.connection.db as mongoose.mongo.Db;
  const oid = () => new mongoose.Types.ObjectId();

  beforeAll(startMongo);
  afterAll(stopMongo);
  beforeEach(async () => {
    for (const { name } of await db().listCollections({}, { nameOnly: true }).toArray()) await db().collection(name).drop();
  });

  const legacyAnswers = {
    client: { age: 42, gender: 'female', smoker: false, married: true, children: 2, selfEmployed: false },
    cashflow: { incomeMinor: 15 * JT, livingMinor: 10 * JT, installmentMinor: 3 * JT },
    emergency: { savedMinor: 40 * JT }, protection: { health: true, income: false, life: false },
    goals: [{ type: 'education', label: null, targetMinor: 300 * JT, years: 8, savedMinor: 25 * JT }],
    assets: [{ type: 'deposit', amountMinor: 50 * JT }], pension: { retireAge: 55, fundMinor: 60 * JT }, legacy: { prepared: false },
  };

  it('P19.44-T2 AC-7 removes the 10% premium budget (and the self-employed’s upper end) from the stored patokan, keeping the rest', async () => {
    await db().collection('platformSettings').insertOne({ key: 'platform', fnaPatokan: { premiumBudgetPct: 12, emergencyMonthsSelfEmployedMax: 10, livingMaxPct: 45 } });
    expect(await up(db())).toEqual({ analyses: 0, current: 0, patokan: 2 });
    const row = await db().collection('platformSettings').findOne({ key: 'platform' });
    expect(row!.fnaPatokan).toEqual({ livingMaxPct: 45 });
    expect(await up(db())).toEqual({ analyses: 0, current: 0, patokan: 0 });
    expect(await down(db())).toEqual({ analyses: 0, patokan: 2 });
    expect((await db().collection('platformSettings').findOne({ key: 'platform' }))!.fnaPatokan).toEqual({ livingMaxPct: 45, premiumBudgetPct: 12, emergencyMonthsSelfEmployedMax: 10 });
  });

  it('rewrites a 19.39 analysis in P0’s answers — its age and its stored result kept — and it still opens; once', async () => {
    const id = oid();
    const result = { ladder: { done: [false, false, false, false, false], reached: 0, focus: 1 } };
    await db().collection('fnaAnalyses').insertMany([
      { _id: id, kpmId: 'k1', leadId: 'l1', answers: legacyAnswers, plan: { strategy: DEFAULT_PLAN.strategy, allocation: DEFAULT_PLAN.allocation }, result, version: 3, deletedAt: null },
      { _id: oid(), kpmId: 'k1', leadId: 'l2', answers: { ...legacyAnswers, client: { ...legacyAnswers.client, job: 'employee', dependants: false } }, plan: DEFAULT_PLAN, result, version: 1, deletedAt: null },
    ]);
    expect(await up(db())).toEqual({ analyses: 1, current: 1, patokan: 0 });
    const row = await db().collection('fnaAnalyses').findOne({ _id: id });
    expect(row!.answers.client).toEqual({ age: 42, gender: 'female', smoker: false, married: true, children: 2, job: 'employee', dependants: true });
    expect(row!.answers.cashflow.installments.other).toEqual({ amountMinor: 3 * JT, yearsLeft: null });
    expect(row!.answers.cashflow.installmentMinor).toBeUndefined();
    expect(row!.answers.goals[0].loan).toBeNull();
    expect(row!.answers.assets[0].debtMinor).toBeNull();
    expect(row!.plan.emergencyMove).toBeNull();
    expect(row!.result).toEqual(result);
    expect(row!.version).toBe(3);
    // It opens as P0 reads it: the same as reading the old shape directly.
    const answers = row!.answers as FnaAnswers;
    expect(normaliseAnswers(answers)).toEqual(normaliseAnswers(legacyAnswers as never));
    expect(analyse(answers, row!.plan, KARTIKA_MOCKUP_RATES, FNA_PATOKAN_DEFAULTS).cashflow.installmentJt).toBe(3);
    expect(await up(db())).toEqual({ analyses: 0, current: 2, patokan: 0 });
    expect(await down(db())).toEqual({ analyses: 1, patokan: 0 });
    const back = await db().collection('fnaAnalyses').findOne({ _id: id });
    expect(back!.answers.client.selfEmployed).toBe(false);
    expect(back!.answers.cashflow.installmentMinor).toBe(3 * JT);
    expect(back!.answers.client.job).toBeUndefined();
  });

  it('an empty database: nothing read, no collection made', async () => {
    expect(await up(db())).toEqual({ analyses: 0, current: 0, patokan: 0 });
    expect(await db().listCollections({}, { nameOnly: true }).toArray()).toEqual([]);
  });
});
