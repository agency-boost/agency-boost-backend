import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { LEAD_GENDERS } from '@/domain/constants';
import type { ProposalInsured } from '@/modules/proposals/proposal-insured';
import { ProposalClientDetailsDto, ProposalInsuredViewDto } from '@/modules/proposals/proposal.response.dto';
import { LEAD_OUTCOMES, LEAD_TYPES } from './lead.schema';
import type { LeadDetailView, LeadFlag, LeadMoveView, LeadPage, LeadView } from './lead.service';

export class LeadContactDto {
  @ApiProperty({ type: String, nullable: true })
  phone!: string | null;

  @ApiProperty({ type: String, nullable: true })
  email!: string | null;
}

/** Whose lead it is, by name (P19.9-T1 AC-4; ADR-0232): *Milik Rina Wijaya* on a leader's card under *Tim*. */
export class LeadOwnerDto {
  @ApiProperty({ type: String, description: 'The membership whose lead it is — `ownerMembershipId` again.' })
  membershipId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Rina Wijaya',
    description: 'The account’s name behind that membership; `null` for one that can no longer be named, never a placeholder.',
  })
  name!: string | null;
}

/** The latest proposal with a product, as its card names it (P19.7-T2 AC-12; P19.14-T4 AC-1; ADR-0257 §1). */
export class LeadLatestProposalDto {
  @ApiProperty({ type: String, nullable: true, description: 'The proposal’s id; `null` when every live proposal is still empty.' })
  id!: string | null;

  @ApiProperty({
    type: [String],
    example: ['PRUWell Medical', 'PRUCinta'],
    description: 'The item names of the live proposal updated last that has a product — **a draft included** — in order: '
      + 'the card’s *"PRUWell Medical +1"*. Empty when every live proposal of the lead is still empty.',
  })
  products!: string[];
}

/** What the next proposal for a lead starts from (P19.14-T1 AC-5; ADR-0254 §4). */
export class LeadProposalClientDto {
  @ApiProperty({ type: Number, nullable: true, description: 'The last proposal’s age, moved up by the whole years since it was entered.' })
  age!: number | null;

  @ApiProperty({ enum: LEAD_GENDERS, nullable: true })
  gender!: 'male' | 'female' | null;

  @ApiProperty({ type: ProposalClientDetailsDto })
  details!: ProposalClientDetailsDto;
}

/** The lead's finished proposal saved last (P19.11-T3 AC-1): what the card's proposal icon opens. */
export class LeadLatestDoneProposalDto {
  @ApiProperty({ type: String, description: 'The proposal’s id.' })
  id!: string;
}

/** A lead's proposals, for its owner alone (P19.7-T2 AC-12; ADR-0221 §6). */
export class LeadProposalsDto {
  @ApiProperty({ type: Number, minimum: 1, description: 'The lead’s live proposals, drafts included.' })
  count!: number;

  @ApiProperty({ type: LeadLatestProposalDto })
  latest!: LeadLatestProposalDto;

  @ApiProperty({
    type: Number,
    minimum: 0,
    description: 'Among them, the finished ones: `status: "done"`, the PDF saved and not changed since.'
      + ' Drafts never count.',
  })
  done!: number;

  @ApiProperty({
    type: LeadLatestDoneProposalDto,
    nullable: true,
    description: 'The finished proposal saved last, by `doneAt`; `null` when none is finished.',
  })
  latestDone!: LeadLatestDoneProposalDto | null;

  @ApiProperty({
    type: LeadProposalClientDto,
    nullable: true,
    description: 'The client of the proposal updated last, the age moved up: what step 1 starts from for this lead. '
      + 'Never the lead’s own — a lead holds no age or gender (ADR-0254).',
  })
  client!: LeadProposalClientDto | null;

  @ApiProperty({
    type: ProposalInsuredViewDto,
    nullable: true,
    description: '(ADR-0303 §1) What ② *Data* starts from after the lead’s own `clientAnswers` — '
      + 'the insured of the proposal updated last, the age today — now that no draft exists before the first product.',
  })
  // The document's shape (`ProposalInsuredViewDto`); the service's type is the stored one it answers.
  insured!: ProposalInsured | null;
}

export class LeadResponseDto implements LeadView {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String, description: 'The membership whose lead it is, never a user id.' })
  ownerMembershipId!: string;

  @ApiProperty({ enum: LEAD_TYPES, nullable: true })
  type!: 'sales' | 'recruitment' | null;

  @ApiProperty({ type: String })
  name!: string;

  @ApiProperty({
    type: LeadContactDto,
    description: 'No `lawfulBasis` or `consentAt` beside it since 2026-10-07 (ADR-0108 §1).',
  })
  contact!: { phone: string | null; email: string | null };

  @ApiProperty({ type: String, nullable: true, description: 'The code, never the label.' })
  statusCode!: string | null;

  @ApiProperty({
    type: Boolean,
    description:
      '**Derived**: is there a commitment for the office’s current month? Nothing clears '
      + 'it, so it cannot be left true for an agent who has not opened the app since March.',
  })
  thisMonth!: boolean;

  @ApiProperty({
    type: [String],
    example: ['2026-09', '2026-10'],
    description:
      'Every month this lead was promised for, oldest first, in the office’s timezone. The '
      + 'archive behind *did they do what they said* — written when the promise is made rather '
      + 'than swept somewhere when the month ends.',
  })
  committedMonths!: string[];

  @ApiProperty({
    type: Boolean,
    description:
      '**Derived** (UI-153 item 5): marked *Berhasil* inside the office’s current month. With `thisMonth` it '
      + 'is the avatar’s badge — yellow ✓ switched on and not closed, green ✓ switched on and closed this month — and it '
      + 'clears on the 1st with the switch.',
  })
  closedThisMonth!: boolean;

  @ApiProperty({ type: String, nullable: true })
  remarks!: string | null;

  @ApiProperty({ type: String, nullable: true, example: '2026-10-02' })
  nextActionDate!: string | null;

  @ApiProperty({ type: String, nullable: true })
  nextActionNote!: string | null;

  @ApiProperty({ enum: LEAD_OUTCOMES, nullable: true })
  outcome!: 'won' | 'lost' | null;

  @ApiProperty({ type: String, nullable: true })
  source!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  dateRegistered!: string | null;

  @ApiProperty({ type: Number, description: 'What a later write pins, so two people cannot overwrite each other.' })
  version!: number;

  @ApiProperty({
    type: [String],
    enum: ['overdue', 'no-next-action', 'no-remarks'],
    description:
      'Computed on read, never stored — a stored flag is one that is wrong at midnight. A closed '
      + 'lead carries none. **A commitment for this month does not suppress them**, unlike the '
      + 'prototype, which shows only the green chip on a lead that is also two weeks overdue.',
  })
  flags!: LeadFlag[];

  @ApiProperty({
    type: 'object',
    nullable: true,
    additionalProperties: false,
    properties: { membershipId: { type: 'string' }, name: { type: 'string', nullable: true } },
    description:
      'Who last changed this lead, when that was not the agent whose lead it is (ADR-0044) — '
      + '`null` otherwise. A proxy edit is recognisable by `updatedBy` differing from '
      + '`ownerMembershipId`: two columns, so no flag is needed.',
  })
  lastEditedBy!: { membershipId: string; name: string | null } | null;

  @ApiProperty({
    type: LeadOwnerDto,
    description:
      '**Whose lead it is, by name** (ADR-0232): on every row, your own included, so a leader’s list of the team’s '
      + 'leads can say whose each one is. The name is the account’s, read with the page’s other names in one batch.',
  })
  owner!: LeadOwnerDto;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 14,
    description:
      'How late, in the office’s own calendar days — `null` unless `flags` carries `overdue`. '
      + 'Beside `flags` rather than inside it: `flags` is what the list filters on, and a filter '
      + 'key carrying a number is one nobody can match against.',
  })
  overdueDays!: number | null;

  @ApiProperty({
    type: LeadProposalsDto,
    nullable: true,
    description:
      'How many live proposals the lead has, the latest’s products — the card’s *"PRUWell Medical +1"* — and '
      + 'the last client entered, for the next proposal’s step 1. **`null` on a lead with none, and on every lead that is '
      + 'not yours**: a leader reads a downline’s lead, never what was proposed on it.',
  })
  proposals!: LeadProposalsDto | null;

  @ApiProperty({
    type: () => LeadFnaDto,
    nullable: true,
    description:
      'The Financial Needs Analysis saved on the lead (P19.39; ADR-0298 §6): when — the card’s *Financial Needs Analysis · '
      + '<date>*. **`null` on a lead with none, and on every lead that is not yours.**',
  })
  fna!: LeadFnaDto | null;
}

/** Where the saved analysis' ladder stands (P19.43-T2 AC-3; ADR-0303 §3): read from the result as it was saved. */
export class LeadFnaLadderDto {
  @ApiProperty({ type: Number, minimum: 0, maximum: 5, description: 'How many tangga are done, each with every one below it.' })
  reached!: number;

  @ApiProperty({
    type: Number, nullable: true, minimum: 1, maximum: 5,
    description: 'The first tangga not done — *Tangga n dari 5* — or `null` when all five are (*Kelima tangga sudah terpenuhi*).',
  })
  focus!: number | null;
}

/** A lead's saved Financial Needs Analysis, for its owner alone (P19.39; ADR-0298 §6). */
export class LeadFnaDto {
  @ApiProperty({ type: String, format: 'date-time', description: 'The last *Simpan di lead*.' })
  savedAt!: string;

  @ApiProperty({
    type: () => LeadFnaLadderDto, nullable: true,
    description: 'The saved result\'s ladder — the document icon\'s sheet draws *Laporan <date> · Tangga n '
      + 'dari 5 · <layer>* and the staircase from it. `null` on a record whose result holds none.',
  })
  ladder!: LeadFnaLadderDto | null;
}

/**
 * One entry of a lead's *Riwayat* (UI V1, UI-105; P19.7-T2 AC-11): a move along its ladder (`kind: 'stage'`), or — on the
 * owner's own read — a proposal first saved (`kind: 'proposal'`), and since P19.43-T3 AC-4 an analysis saved (`fna`) and
 * a proposal sent (`proposal_sent`). One shape, the other kinds' fields absent.
 */
export class LeadMoveDto implements Omit<LeadMoveView, 'kind'> {
  @ApiProperty({
    enum: ['stage', 'proposal', 'fna', 'proposal_sent'],
    description: '`stage`: a move. `proposal`: *"Proposal dibuat · …"*. `fna`: *"Financial Needs Analysis disimpan"*. '
      + '`proposal_sent`: *"Proposal dikirim lewat WhatsApp"*. The last three on the owner\'s own read only (ADR-0303 §5).',
  })
  kind!: 'stage' | 'proposal' | 'fna' | 'proposal_sent';

  @ApiProperty({
    type: String, format: 'date-time',
    description: 'A move’s time; the proposal’s first save (its first *Simpan PDF* for one made before P19.43); the save; the send.',
  })
  at!: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: '`stage` only. `null` on the lead’s first move.' })
  fromStatusCode!: string | null;

  @ApiPropertyOptional({ type: String, example: 'FOLLOW_UP', description: '`stage` only. A code; the office names it.' })
  toStatusCode!: string;

  @ApiPropertyOptional({
    type: String, nullable: true,
    description: '`proposal` and `proposal_sent`: the proposal to open, or `null` once it is deleted — the note stays, its link goes.',
  })
  proposalId?: string | null;

  @ApiPropertyOptional({ type: [String], description: '`proposal` only: its item names when first saved, in order.' })
  products?: string[];
}

/**
 * **The client's answers the two flows share, as both read them** (P19.42-T4 AC-3; ADR-0302 §6; OD-618): the latest from
 * Proposal ② (*Diri sendiri*) or the Financial Needs Analysis' *Tentang klien*.
 */
export class LeadClientAnswersDto {
  @ApiProperty({ type: Number, nullable: true, example: 36, description: 'The age at the next birthday **today**: from the date of birth, else moved up by the years since it was set.' })
  age!: number | null;

  @ApiProperty({ type: String, nullable: true, example: '1990-12-20' })
  birthDate!: string | null;

  @ApiProperty({ enum: LEAD_GENDERS, nullable: true })
  gender!: 'male' | 'female' | null;

  @ApiProperty({ type: Boolean, nullable: true })
  smoker!: boolean | null;

  @ApiProperty({ type: Boolean, nullable: true, description: '*Tentang klien › Status* Menikah (R2, 14 Dec); `null` unanswered.' })
  married!: boolean | null;

  @ApiProperty({ type: Number, nullable: true, description: '*Anak*.' })
  children!: number | null;

  @ApiProperty({ enum: ['employee', 'self_employed', 'retired'], nullable: true, description: '*Pekerjaan*.' })
  job!: 'employee' | 'self_employed' | 'retired' | null;

  @ApiProperty({ type: Boolean, nullable: true, description: '*Ada tanggungan?*' })
  dependants!: boolean | null;

  @ApiProperty({ type: String, format: 'date-time', description: 'When the latest answer was given: the latest wins.' })
  setAt!: string;

  @ApiProperty({ enum: ['proposal', 'fna'], description: 'Which flow gave it.' })
  from!: 'proposal' | 'fna';
}

/** `PUT /leads/:id/client-answers`'s answer. */
export class LeadClientAnswersAnswerDto {
  @ApiProperty({ type: LeadClientAnswersDto })
  clientAnswers!: LeadClientAnswersDto;
}

/** `GET /leads/:id`: the list's lead, and its moves (UI V1, UI-105). The list never carries them. */
export class LeadDetailResponseDto extends LeadResponseDto implements LeadDetailView {
  @ApiProperty({
    type: LeadClientAnswersDto, nullable: true,
    description: '(OD-618) The client’s age, gender and smoker answer Proposal and the Financial Needs '
      + 'Analysis share — **your own lead only**; `null` on a lead without them and on every lead you do not own.',
  })
  clientAnswers!: LeadClientAnswersDto | null;

  @ApiProperty({
    type: [LeadMoveDto],
    description: 'Every move along its ladder, oldest first. Append-only: a reopen or a type change adds none. On your own '
      + 'lead, interleaved by date: each proposal first saved (`kind: \'proposal\'`; one made before P19.43 at its first PDF), '
      + 'and since P19.43 each *Simpan di lead* (`fna`) and each *Kirim* (`proposal_sent`) — written by the server as they '
      + 'happen; none is back-filled (OD-632).',
  })
  // The DTO is one shape for both kinds (the document's); the service's type is the union it answers.
  history!: LeadDetailView['history'];
}

export class LeadPageDto implements LeadPage {
  @ApiProperty({ type: [LeadResponseDto] })
  rows!: LeadResponseDto[];

  @ApiProperty({ type: Number, description: 'Matching the filter, not on this page.' })
  total!: number;

  @ApiProperty({ type: Number })
  page!: number;

  @ApiProperty({ type: Number })
  pageSize!: number;
}

export class DeletedLeadDto {
  @ApiProperty({ type: String })
  id!: string;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  deletedAt!: string;
}

/** `PATCH /leads/order`: the order as it was saved, top first (P18.5-T7). */
export class LeadOrderDto {
  @ApiProperty({ type: [String], description: 'Your open leads’ ids, in the order now saved.' })
  ids!: string[];
}
