import mongoose from 'mongoose';
import { FnaPatokanService } from '@/modules/fna/fna-patokan.service';
import { FnaPdfBuilder } from '@/modules/fna/fna-pdf.builder';
import { FnaReadings } from '@/modules/fna/fna-readings';
import type { FnaRatesService } from '@/modules/fna/fna-rates.service';
import type { FnaAnswers, FnaRates } from '@/modules/fna/fna.formulas';
import { FnaDraftRepository } from '@/modules/fna/fna-draft.repository';
import { FnaDraft, FnaDraftSchema } from '@/modules/fna/fna-draft.schema';
import { FnaRepository } from '@/modules/fna/fna.repository';
import { FnaRecord, FnaRecordSchema } from '@/modules/fna/fna.schema';
import { FnaService } from '@/modules/fna/fna.service';
import { LeadRepository } from '@/modules/leads/lead.repository';
import { Lead, LeadSchema } from '@/modules/leads/lead.schema';
import { PlatformSettings, PlatformSettingsSchema } from '@/modules/platform-settings/platform-settings.schema';
import { ProductOffer } from '@/modules/products/product-offer';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { User, UserSchema } from '@/modules/users/user.schema';
import { FNA_PROFILES, KARTIKA_FNA_ANSWERS, KARTIKA_MOCKUP_RATES, type FnaProfile } from '@/seed/fna-fixture';
import { FnaRatesService as RatesService } from '@/modules/fna/fna-rates.service';
import { PACKAGE_2026_12_02, packageFile } from '@/modules/product-data/package-2026-12-02';
import {
  questionsOf, readPackage, rulesFromAnswers, sortTerms, termKeyOfYears, withPayTermYears, type PackageRead,
} from '@/modules/product-data/package-table';
import { quote, type QuoteRequest, type QuoteTable } from '@/modules/product-data/premium-quote';
import type { PremiumQuoteService } from '@/modules/product-data/premium-quote.service';
import { readTable } from '@/modules/product-data/rate-table.service';
import type { Clock } from '@/common/clock/clock.port';
import type { configModule } from './config-module';


/**
 * **The Financial Needs Analysis' specs' client** (P19.39): the stop motion's example and the mockup's premium rates —
 * what the formulas, the PDF, the service and the demo seed all reproduce.
 */
/** **IBU KARTIKA DEWANTI**, the stop motion's client — the demo seed's own answers. */
export const KARTIKA: FnaAnswers = KARTIKA_FNA_ANSWERS;

/** **The mockup's rates** (`KR` in the stop motion): a 1,0 jt · b 1,3 jt per 540 jt · c 2,2 jt per 1.800 jt. */
export const MOCKUP_RATES: FnaRates = KARTIKA_MOCKUP_RATES;

/** **The acceptance profiles and STEFAN** (P19.44-T6 AC-2, AC-3), by key — the demo seed's own. */
export const PROFILES: Readonly<Record<string, FnaProfile>> = Object.fromEntries(FNA_PROFILES.map((p) => [p.key, p]));

/**
 * **One 2 Dec file as `apply` leaves it** — read, its questions answered with the tabel-premi README's answers, the pay
 * term a file without one is sold with written on its rows (as `premium-quote.staging-check.spec.ts` reads them).
 */
const tables = new Map<string, Promise<QuoteTable>>();
export function tableOf(file: string): Promise<QuoteTable> {
  const held = tables.get(file);
  if (held) return held;
  const made = (async () => {
    const entry = PACKAGE_2026_12_02.find((e) => e.file === file)!;
    const buffer = packageFile(entry);
    const { raw } = await readTable({ buffer, originalname: file, size: buffer.length });
    const read = readPackage(raw) as PackageRead;
    const checked = rulesFromAnswers(questionsOf(read, { name: entry.productName, code: entry.productCode }), entry.answers);
    if ('fault' in checked) throw new Error(`${file}: ${JSON.stringify(checked.fault)}`);
    const { rules } = checked;
    const rows = withPayTermYears(read.rows, rules.payTermYears);
    const summary = rules.payTermYears === null ? read.summary : { ...read.summary, terms: sortTerms([...read.summary.terms, termKeyOfYears(rules.payTermYears)]) };
    return { id: file, version: 1, effectiveFrom: '2026-12-02', summary, rules, rows };
  })();
  tables.set(file, made);
  return made;
}

/**
 * **The company's offered products with a 2 Dec table, in the catalogue's order** (`PRODUCT_CATALOG`'s `sortOrder`):
 * the life category's PRUFuture, PRUAnugerah and PRUHeritage before PRUCinta — so the layer's own product is found by
 * its code, not by its place (`FNA_LAYER_PRODUCTS`).
 */
export const PRUDENTIAL_TABLES = [
  { _id: 'prufuture', name: 'PRUFuture', code: 'PRUFUTURE', category: 'life', file: 'prufuture.csv' },
  { _id: 'pruanugerah', name: 'PRUAnugerah', code: 'PRUANUGERAH', category: 'life', file: 'pruanugerah.csv' },
  { _id: 'pruheritage', name: 'PRUHeritage Syariah', code: 'PRUHERITAGE_SYARIAH', category: 'life', file: 'pruheritage.csv' },
  { _id: 'prucinta', name: 'PRUCinta', code: 'PRUCINTA', category: 'life', file: 'prucinta.csv' },
  { _id: 'pruwell', name: 'PRUWell Medical', code: 'PRUWELL_MEDICAL', category: 'health', file: 'pruwell-medical-konvensional.csv' },
  { _id: 'pruwell-syariah', name: 'PRUWell Medical Syariah', code: 'PRUWELL_MEDICAL_SYARIAH', category: 'health', file: 'pruwell-medical-syariah.csv' },
  { _id: 'pca', name: 'PRUCritical Amanah', code: 'PRUCRITICAL_AMANAH', category: 'ci', file: 'pca.csv' },
] as const;

/**
 * **`FnaRatesService` over the 2 Dec tables, through the one calculation** (P19.44-T6 AC-4: *"never on samples"*): the
 * service as it runs, its `PremiumQuoteService` answering `quote` over each CSV as the importer stores it. `upMax` gives
 * a product the company's maximum santunan (P0-10 point 5).
 */
export function realRatesService(upMax: Partial<Record<string, number>> = {}): RatesService {
  const offer = { offeredProducts: async () => PRUDENTIAL_TABLES.map((p) => ({ ...p, upMax: upMax[p.code] ?? null })) } as unknown as ProductOffer;
  const quotes = {
    quoteFor: async (_company: string, productId: string, req: QuoteRequest) => {
      const product = PRUDENTIAL_TABLES.find((p) => p._id === productId)!;
      const table = await tableOf(product.file);
      return { ...quote(table, req), productId, table: { id: table.id, version: 1, effectiveFrom: table.effectiveFrom } };
    },
  } as unknown as PremiumQuoteService;
  const clock = { now: () => new Date('2026-12-05T03:00:00Z') } as unknown as Clock;
  const service = new RatesService(offer, quotes, clock);
  // The calculation, for a spec that offers another catalogue over the same tables.
  Object.assign(service, { quotes });
  return service;
}

/** **The rates a client's answers read** from the 2 Dec tables. */
export function realRatesFor(answers: FnaAnswers, upMax: Partial<Record<string, number>> = {}): Promise<FnaRates> {
  return realRatesService(upMax).ratesFor('prudential', { age: answers.client.age, gender: answers.client.gender, smoker: answers.client.smoker }, '2026-12-05');
}

const model = <T>(name: string, schema: mongoose.Schema<T>) => (mongoose.models[name] ?? mongoose.model(name, schema)) as mongoose.Model<T>;

/** Builds the service over the harness' office, the rates the mockup's (the premium tables are 19.37's own specs). */
export function fnaServiceFor(wired: ReturnType<typeof configModule>) {
  const records = new FnaRepository(model(FnaRecord.name, FnaRecordSchema) as never);
  const patokan = new FnaPatokanService(model(PlatformSettings.name, PlatformSettingsSchema) as never, wired.audit);
  const rates = { ratesFor: async () => MOCKUP_RATES } as unknown as FnaRatesService;
  const offer = new ProductOffer(mongoose.model('ProductModel') as never);
  const service = new FnaService(
    records, new LeadRepository(model(Lead.name, LeadSchema) as never), patokan, rates, offer,
    new TenantDay(wired.kpms as never, wired.clock), new FnaPdfBuilder(), wired.memberships, wired.audit, wired.clock,
    model(User.name, UserSchema) as never, wired.kpms as never,
    { findOne: () => ({ lean: () => ({ exec: async () => null }) }) } as never,
    new FnaDraftRepository(model(FnaDraft.name, FnaDraftSchema) as never),
  );
  // The harness builds the leads' service before this module exists: the card's reader is handed over here.
  Object.assign(wired.leadRecords, { fnaReadings: new FnaReadings(records) });
  return { service, patokan, records };
}
