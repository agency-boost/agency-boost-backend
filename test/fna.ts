import mongoose from 'mongoose';
import { FnaPatokanService } from '@/modules/fna/fna-patokan.service';
import { FnaPdfBuilder } from '@/modules/fna/fna-pdf.builder';
import { FnaReadings } from '@/modules/fna/fna-readings';
import type { FnaRatesService } from '@/modules/fna/fna-rates.service';
import type { FnaAnswers, FnaRates } from '@/modules/fna/fna.formulas';
import { FnaRepository } from '@/modules/fna/fna.repository';
import { FnaRecord, FnaRecordSchema } from '@/modules/fna/fna.schema';
import { FnaService } from '@/modules/fna/fna.service';
import { LeadRepository } from '@/modules/leads/lead.repository';
import { Lead, LeadSchema } from '@/modules/leads/lead.schema';
import { PlatformSettings, PlatformSettingsSchema } from '@/modules/platform-settings/platform-settings.schema';
import { ProductOffer } from '@/modules/products/product-offer';
import { TenantDay } from '@/modules/tenants/tenant-day.service';
import { User, UserSchema } from '@/modules/users/user.schema';
import { KARTIKA_FNA_ANSWERS, KARTIKA_MOCKUP_RATES } from '@/seed/fna-fixture';
import type { configModule } from './config-module';


/**
 * **The Financial Needs Analysis' specs' client** (P19.39): the stop motion's example and the mockup's premium rates —
 * what the formulas, the PDF, the service and the demo seed all reproduce.
 */
/** **IBU KARTIKA DEWANTI**, the stop motion's client — the demo seed's own answers. */
export const KARTIKA: FnaAnswers = KARTIKA_FNA_ANSWERS;

/** **The mockup's rates** (`KR` in the stop motion): a 1,0 jt · b 1,3 jt per 540 jt · c 2,2 jt per 1.800 jt. */
export const MOCKUP_RATES: FnaRates = KARTIKA_MOCKUP_RATES;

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
  );
  // The harness builds the leads' service before this module exists: the card's reader is handed over here.
  Object.assign(wired.leadRecords, { fnaReadings: new FnaReadings(records) });
  return { service, patokan, records };
}
