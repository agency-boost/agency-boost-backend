import { Injectable } from '@nestjs/common';
import { rollingWindow } from '@/common/time/local-day';
import { PERIOD } from '@/domain/constants';
import { leadsMgmtStatus } from '@/domain/metrics/leads-managed';
import { LeadReadings } from '@/modules/leads/lead-readings';
import type {
  ComplianceCategory, ComplianceCategoryRead, ComplianceCell, ComplianceScope,
} from './compliance-category';

/**
 * **Leads Mgmt** in the KPM Overview's compliance (P19.19-T3 AC-2; ADR-0272 §6; OD-395; *changed 2026-12-21*, the
 * owner's *"aktif kelola lead"*): one item, the last 30 days.
 *
 * - **A member is done** when they acted on a lead themselves in the last 30 days, today included (`leadsMgmtStatus`,
 *   `MANAGED_LEADS_RATE`) — `active`, `on` the last day. Not done: `inactive` (`on` their last act, or `null`) or
 *   `no_leads`. Every cell's `count` is how many of their open leads have a next action past its date.
 * - **Two reads** for every member (`LeadReadings.leadActivityOfMany`): days and counts, never a lead — the stewards hold
 *   counts of a member's leads, not the leads (roles §3.6).
 * - **The card** is the count over the scope's members (*"x dari y anggota"*). No §3.5 entry: no lead is disclosed.
 */
@Injectable()
export class LeadsComplianceCategory implements ComplianceCategory<null> {
  constructor(private readonly leads: LeadReadings) {}

  async read(
    scope: ComplianceScope, selection: { selected: boolean; item: string | null },
  ): Promise<ComplianceCategoryRead<null>> {
    const { ctx, memberIds, today } = scope;
    const window = rollingWindow(today, PERIOD.ROLLING_30D_DAYS);
    const read = await this.leads.leadActivityOfMany(ctx, memberIds, { today, timezone: scope.office.timezone });
    const status = (id: string) => leadsMgmtStatus(read.get(id) ?? { lastAct: null, holdsLeads: false }, window);
    const chip = { count: memberIds.filter((id) => status(id) === 'active').length, of: memberIds.length };
    if (!selection.selected) return { catalog: null, chip, item: null, cells: null };

    const cells = new Map<string, ComplianceCell>(memberIds.map((id): [string, ComplianceCell] => {
      const reading = status(id);
      const member = read.get(id);
      return [id, { status: reading, done: reading === 'active', on: member?.lastAct ?? null, count: member?.overdue ?? 0 }];
    }));
    return { catalog: null, chip, item: null, cells };
  }
}
