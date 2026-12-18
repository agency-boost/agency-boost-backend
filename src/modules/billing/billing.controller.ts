import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '@/common/auth/auth.decorators';
import {
  BILLING, BILLING_ANNUAL_DISCOUNT_PCT, BILLING_BREAK_EVEN, BILLING_CURRENCY, BILLING_INCOME_PER_POLICY_MINOR,
  BILLING_PRICE_PER_LEADER_MINOR, BILLING_RECOMMENDATION,
} from '@/domain/constants';
import { BillingPricesDto } from './billing.response.dto';

/**
 * The price and the calculator's numbers (ADR-0279 §1, as *Pricing Simple* of 17 December 2026 reads it).
 *
 * **It stores nothing and reads nothing stored.** The price is a domain constant, served so the browser's
 * calculator never re-declares it (invariant §7). So the controller has no constructor: no repository, no model, no
 * audit writer. That is the structural proof that the route reads no collection and writes no audit row, and the int
 * spec builds it with no providers at all, so a dependency added later fails there before it ships.
 *
 * **Its own controller, not another `AdminController` route.** Billing has nothing to do with tenant
 * management, which is all `AdminController` holds (ADR-0011); the path still sits under `/admin`, the
 * console's own prefix.
 */
@ApiTags('admin (Super Admin)')
@ApiBearerAuth()
@Controller('admin/billing')
export class BillingController {
  @Get('prices')
  @RequirePermission('billing:read_prices')
  @ApiOperation({
    summary: 'The price and the calculator’s numbers',
    description:
      'The one price, *Rp 350.000 / leader / bulan* in IDR minor units; the recommended Diskon’s curve (the Super ' +
      'Admin’s hint, never shown to a KPM); the annual discount (5%, after the Diskon), the trial (30 days), the grace ' +
      'before a lapsed KPM is suspended (7 days), *Berakhir ≤ 30 hari*, the per-day divisor and rounding, the ' +
      'calculator’s bounds, and *Balik modal*’s parts. A constant served read-only: nothing is stored, nothing is ' +
      'audited, and no collection is read. The Super Admin’s alone — never a tenant role or a support session.',
  })
  prices(): BillingPricesDto {
    const b = BILLING_BREAK_EVEN;
    return {
      currency: BILLING_CURRENCY,
      pricePerLeaderMinor: BILLING_PRICE_PER_LEADER_MINOR,
      recommendation: {
        fromLeaders: BILLING_RECOMMENDATION.FROM_LEADERS,
        floorMinor: BILLING_RECOMMENDATION.FLOOR_MINOR,
        floorAtLeaders: BILLING_RECOMMENDATION.FLOOR_AT_LEADERS,
        roundingMinor: BILLING_RECOMMENDATION.ROUNDING_MINOR,
      },
      annualDiscountPct: BILLING_ANNUAL_DISCOUNT_PCT,
      trialDays: BILLING.TRIAL_DAYS,
      graceDays: BILLING.GRACE_DAYS,
      endingSoonDays: BILLING.ENDING_SOON_DAYS,
      daysPerMonth: BILLING.DAYS_PER_MONTH,
      perDayRoundingMinor: BILLING.PER_DAY_ROUNDING_MINOR,
      discountPercentMax: BILLING.DISCOUNT_PERCENT_MAX,
      noteMax: BILLING.NOTE_MAX,
      kpmNameMax: BILLING.KPM_NAME_MAX,
      countMax: BILLING.COUNT_MAX,
      breakEven: {
        policyApeMinor: b.POLICY_APE_MINOR,
        commissionPct: b.COMMISSION_PCT,
        overridingPct: b.OVERRIDING_PCT,
        bonusPct: b.BONUS_PCT,
        incomePerPolicyMinor: BILLING_INCOME_PER_POLICY_MINOR,
      },
    };
  }
}
