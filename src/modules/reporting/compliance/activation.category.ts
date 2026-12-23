import { Injectable, Optional } from '@nestjs/common';
import { activation3MOf, activationOverall, newHireStatusOf } from '@/domain/metrics/activation-3m';
import { threeMStart } from '@/domain/constants';
import { MembershipRepository } from '@/modules/org/membership.repository';
import { ActivationReadings } from '@/modules/activation/activation-readings';
import { ACTIVATION_3M_FIELDS, Activation3MService } from '@/modules/activation/activation-3m.service';
import type {
  ComplianceCategory, ComplianceCategoryRead, ComplianceCell, ComplianceScope,
} from './compliance-category';

/**
 * **Activation** in the Owner's compliance tree (P18.3-T1 AC-7; OD-158, OD-159) — **one activation count with
 * `/new-hires`** since P19.33-T3 (UI-226 of 24 November; ADR-0292 §5, superseding OD-159's checklist reading here):
 *
 * - **The chip is `NEW_HIRES_ACTIVATED`**: of the tree's new hires who joined in the office's calendar year (`scope.year`,
 *   `/new-hires`' *Tahun berjalan*), how many read ***Teraktivasi*** there — a first sale, by day 90 or after it. It was
 *   `ACTIVATION_COMPLETION_RATE` (graduated checklists): *Activation 0 dari 2* beside *Teraktivasi 1*.
 * - **Each row the same reading**: *Selesai* (`completed`, done) — Teraktivasi, on the first sale's day; *Berjalan*
 *   (`in_progress`) — no sale inside the 90 days; *Terlambat* (`overdue`) — none past them. A member who is no new hire
 *   of the year is *—* (`null`, out of every count).
 * - **From the memberships the New Hires page reads** (`joinedAs`, `joinDate`, `firstSaleDate`, the kept `activation3M`),
 *   one query; nothing is kept from here — `/new-hires` keeps a decided result (`Activation3MService.settle`).
 * - **Disclosure** (D-audit-tree): selected, each new hire counted, surface `activation`, from their join date.
 *
 * `ACTIVATION_COMPLETION_RATE` stays the PRD's cohort figure (`cohortCompletionRate`), drawn on no screen.
 */
@Injectable()
export class ActivationComplianceCategory implements ComplianceCategory<null> {
  constructor(
    /**
     * Activation's bulk port (`activation-readings.imports.spec.ts`): the checklist's standings, which the card read until
     * P19.33-T3. Kept registered beside the count for the reconciliation that still pins the checklist's states.
     */
    readonly activations: ActivationReadings,
    private readonly memberships: MembershipRepository,
    // New Hires' own results (edge 14 included); absent, each is computed from the records alone.
    @Optional() private readonly results: Activation3MService | null = null,
  ) {}

  async read(
    scope: ComplianceScope, selection: { selected: boolean; item: string | null },
  ): Promise<ComplianceCategoryRead<null>> {
    const members = scope.memberIds.length === 0 ? [] : await this.memberships.find(
      scope.ctx, { _id: { $in: [...scope.memberIds] }, joinedAs: 'new_hire' },
      { projection: ACTIVATION_3M_FIELDS },
    );
    // This year's hires by the day they joined, as New Hires lists them; 3M from the day the code was issued.
    const listed = members.filter((m) => m.joinDate && m.joinDate >= scope.year.from && m.joinDate <= scope.today);
    const hires = listed.map((m) => ({
      membershipId: String(m._id), joinDate: threeMStart({ codeIssuedOn: m.codeIssuedOn, joinDate: m.joinDate! }),
      firstSaleDate: m.firstSaleDate ?? null, locked: m.activation3M ?? null,
    }));
    const office = { today: scope.today, month: scope.today.slice(0, 7), timezone: scope.office.timezone };
    const settled = this.results ? await this.results.settle(scope.ctx, listed, office) : null;
    const rows = new Map(hires.map((h) => {
      const result = settled?.get(h.membershipId) ?? activation3MOf(h, scope.today);
      return [h.membershipId, { result, status: newHireStatusOf(result, h.firstSaleDate) }] as const;
    }));
    const counted = { ...activationOverall([...rows.values()].map((row) => row.status)), rows };
    const chip = { count: counted.count, of: counted.of };
    if (!selection.selected) return { catalog: null, chip, item: null, cells: null };

    const byId = new Map(hires.map((h) => [h.membershipId, h]));
    const cells = new Map<string, ComplianceCell>(scope.memberIds.map((id): [string, ComplianceCell] => {
      const row = counted.rows.get(id);
      if (row === undefined) return [id, { status: null, done: null, on: null, endedOn: null }];
      const done = row.status !== 'not_yet';
      return [id, {
        status: done ? 'completed' : row.result === 'not_activated' ? 'overdue' : 'in_progress',
        done,
        on: done ? byId.get(id)!.firstSaleDate : null,
        endedOn: null,
      }];
    }));
    return {
      catalog: null,
      chip,
      item: null,
      cells,
      disclosure: {
        surface: 'activation',
        subjects: [...counted.rows.keys()].map((membershipId) => ({ membershipId, from: byId.get(membershipId)!.joinDate })),
      },
    };
  }
}
