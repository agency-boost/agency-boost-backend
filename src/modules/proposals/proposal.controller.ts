import { createHash } from 'node:crypto';
import {
  Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, Patch, Post, Query, Req, StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Ctx, Public, RequirePermission } from '@/common/auth/auth.decorators';
import { RequestContext } from '@/common/context/request-context';
import { DomainException } from '@/common/errors/domain.exception';
import { ErrorCode } from '@/common/errors/error-codes';
import { ApiErrorEnvelope } from '@/common/errors/error-envelope.dto';
import { PROPOSAL_LINK } from '@/domain/constants';
import { RateLimiter } from '@/modules/auth/rate-limiter';
import {
  AddProposalItemDto, CreateProposalDto, ListProposalsQueryDto, PinnedDto, PinnedQueryDto, ProposalCatalogQueryDto,
  SendProposalDto, UpdateProposalDto, UpdateProposalItemDto,
} from './proposal.dto';
import {
  ProposalCatalogDto, ProposalDuplicatedDto, ProposalPageDto, ProposalPatchedDto, ProposalResponseDto, ProposalSentDto,
} from './proposal.response.dto';
import { ProposalPdfService } from './proposal-pdf.service';
import { ProposalService } from './proposal.service';
import { PROPOSAL_LINK_REFUSALS } from './proposals.messages';

/** Another member's, another KPM's, a deleted or an unknown proposal: one answer for all four. */
const NOT_YOURS =
  '`PROPOSAL_NOT_FOUND` — not a proposal of yours: another member’s (a leader’s downline’s included, for every role), '
  + 'another office’s, a deleted one, or nobody’s. The four are indistinguishable on purpose.';

const STALE = '`VERSION_CONFLICT` — the proposal changed since `expectedVersion` (another device): read it again. Nothing was written.';

const PINNED_WRITE =
  'Pinned: `expectedVersion` is the version you read. **Any write to a *Selesai* proposal makes it a *Draf* again**, until the '
  + 'next *Simpan PDF*. A view-only session is refused every write (`403 IMPERSONATION_READ_ONLY`).';

/**
 * **The simple proposal** (P19.7-T2; ADR-0221; `functional/proposal.md`): *Riwayat*, the draft created at step 1's
 * *Lanjut*, every change saved, the catalogue step 2 adds from, *Simpan PDF*'s first half, the duplicate and the soft
 * delete. **Every route is the caller's own**, under `proposal:*` (`own`): nobody else reads a proposal, and nothing is
 * public or sent.
 *
 * **`GET /proposals/catalog` is declared above `GET /proposals/:proposalId`**, or Nest would read *catalog* as an id.
 * The PDF (`GET /proposals/:proposalId/pdf`, `proposal:download`; P19.7-T3, ADR-0222) is the answer to a signed-in
 * request and nothing else: no token, no public link, nothing kept.
 */
@ApiTags('proposals')
@ApiBearerAuth()
@Controller('proposals')
export class ProposalController {
  constructor(
    private readonly proposals: ProposalService,
    private readonly files: ProposalPdfService,
  ) {}

  @Get()
  @RequirePermission('proposal:read')
  @ApiOperation({
    summary: 'Your proposals (*Riwayat*)',
    description:
      'Your own live proposals, newest change first: each row’s client, date, products with their plan, status and '
      + 'totals per currency and *Cara bayar*. `leadId` narrows to one lead — the lead sheet’s *Proposal* section reads '
      + '`?leadId=…`, one row per proposal, drafts included (ADR-0257) — **never one without a product** (ADR-0303 §4). '
      + 'The document icon’s sheet reads `?leadId=…&pageSize=3`: the three newest and `total`. **`status=done` orders by the last *Simpan PDF* '
      + '(`doneAt`)** instead. A deleted lead’s proposals stay, under the client’s name, with `leadDeleted`.',
  })
  @ApiResponse({ status: 200, type: ProposalPageDto })
  async list(@Ctx() ctx: RequestContext, @Query() query: ListProposalsQueryDto) {
    return this.proposals.list(ctx, query);
  }

  @Get('catalog')
  @RequirePermission('proposal:read')
  @ApiOperation({
    summary: 'The products step 2 may add',
    description:
      'Your KPM’s shelf, base products on sale — conventional and syariah side by side, a syariah product by its own '
      + 'name (no channel since P19.14) — each with its fields, pay terms, *Cara bayar*, calculation type and entry ages, '
      + 'its plans and *Tanya-jawab* as your KPM approved them, the riders that *can be added* to it (never products of '
      + 'their own here), and **`outOfAge`** for the client’s `age`: listed and greyed, never hidden, and never added. '
      + 'Nothing to offer is an empty list, never an error.',
  })
  @ApiResponse({ status: 200, type: ProposalCatalogDto })
  async catalog(@Ctx() ctx: RequestContext, @Query() query: ProposalCatalogQueryDto) {
    return this.proposals.catalog(ctx, query.age ?? null);
  }

  @Get(':proposalId')
  @RequirePermission('proposal:read')
  @ApiOperation({ summary: 'One of your proposals', description: 'Its items with their snapshots, `totalPaid` and `totals`.' })
  @ApiResponse({ status: 200, type: ProposalResponseDto })
  @ApiResponse({ status: 404, description: NOT_YOURS, type: ApiErrorEnvelope })
  async read(@Ctx() ctx: RequestContext, @Param('proposalId') id: string) {
    return this.proposals.read(ctx, id);
  }

  @Get(':proposalId/pdf')
  @RequirePermission('proposal:download')
  @Header('Cache-Control', 'no-store, private')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({
    summary: 'The proposal’s PDF (the result, *Simpan PDF*, *Unduh lagi*)',
    description:
      'One A4 page for one product, two for more, built now from the stored proposal with the KPM’s branding as it '
      + 'shows today, and kept nowhere (ADR-0222, ADR-0256). A *Draf* is built too; nothing about the proposal changes — '
      + '*Selesai* is `POST …/done`. `Content-Disposition: attachment` names it `Proposal-{Nama klien}-{tanggal}.pdf`. '
      + '**A view-only session is refused** (`403 PERM_DENIED`, `details.permission: "proposal:download"`): it opens a '
      + 'proposal and cannot take it away (Acc. 22).',
  })
  // The 200 is the file alone (`application/pdf`, `response-map.ts`); the refusals are the envelope, as everywhere.
  @ApiResponse({ status: 200, description: 'The file.' })
  @ApiResponse({ status: 404, description: NOT_YOURS, type: ApiErrorEnvelope })
  async pdf(@Ctx() ctx: RequestContext, @Param('proposalId') id: string) {
    const file = await this.files.pdf(ctx, id);
    return new StreamableFile(file.bytes, { type: 'application/pdf', disposition: file.disposition, length: file.bytes.length });
  }

  @Post()
  @RequirePermission('proposal:create')
  @ApiOperation({
    summary: 'Save a proposal with its first product (③’s first product; Simulasi premi’s *Jadikan proposal*)',
    description:
      '**No proposal is saved without a product (ADR-0303 §4).** ① *Klien* and ② *Data* save nothing; the '
      + 'first product chosen on ③ sends the lead, ② (`insured`, and `client.details` from *+ Detail klien*) and `items` — '
      + '**exactly one** — and the *Draf* is written once, with that product priced in it. Without `items`, or with more '
      + 'than one, `400 VALIDATION_FAILED`, `details.field: "items"`; a product not offered `422 PROPOSAL_PRODUCT_WITHDRAWN` '
      + '(`details.reason`, `no_table` among them) — nothing written. For one of your own live **Sales** leads: another '
      + 'member’s lead or another office’s is `404 NOT_FOUND`; a Recruit lead or one with no type `400`, '
      + '`details.field: "leadId"`. The lead’s *Riwayat* gains *"Proposal dibuat · <produk>"*; ② for *Diri sendiri* is kept '
      + 'on the lead (OD-618). The empty-draft reuse of P19.11 is gone with the empty draft.',
  })
  @ApiResponse({ status: 201, type: ProposalResponseDto, description: 'The new draft, its first product in it.' })
  @ApiResponse({
    status: 404,
    description: '`NOT_FOUND` — not one of your live leads: somebody else’s, or one in another office. The two are '
      + 'indistinguishable on purpose.',
    type: ApiErrorEnvelope,
  })
  async create(@Ctx() ctx: RequestContext, @Body() body: CreateProposalDto) {
    return this.proposals.start(ctx, body.leadId, {
      client: body.client, insured: body.insured, items: body.items, from: body.from,
    });
  }

  @Patch(':proposalId')
  @RequirePermission('proposal:update')
  @ApiOperation({
    summary: 'Change *Tampilkan total*, or step 1’s lead and client',
    description:
      '*Tampilkan total*, and step 1: a `leadId` takes that lead’s name; `client` lays the age, gender and details over '
      + 'what is stored — never onto the lead. **A change of the client’s age removes the products whose entry ages it '
      + 'leaves**, in the same write, and answers their item ids (`removedItemIds`); each client-insured pay term is held '
      + 'to the new age. ' + PINNED_WRITE,
  })
  @ApiResponse({ status: 200, type: ProposalPatchedDto })
  @ApiResponse({ status: 404, description: NOT_YOURS, type: ApiErrorEnvelope })
  @ApiResponse({ status: 409, description: STALE, type: ApiErrorEnvelope })
  async update(@Ctx() ctx: RequestContext, @Param('proposalId') id: string, @Body() body: UpdateProposalDto) {
    return this.proposals.update(ctx, id, body);
  }

  @Post(':proposalId/items')
  @RequirePermission('proposal:update')
  @ApiOperation({
    summary: 'Add a product',
    description:
      'With a copy of the product as it is now (its fields, pay terms, *Cara bayar* and labels, never refreshed), every '
      + 'choice field preselected, the derived one worked out, the product’s own *Tertanggung*, its default pay term the '
      + 'age allows and *Cara bayar* *Bulanan* where offered. A product already in, or a sixth, is `400`. A product the '
      + 'catalogue does not offer is `422 PROPOSAL_PRODUCT_WITHDRAWN`, `details.reason`: `withdrawn`, `closed`, `rider`, '
      + '`not_on_shelf` or `age` (the client outside its entry ages). ' + PINNED_WRITE,
  })
  @ApiResponse({ status: 201, type: ProposalResponseDto })
  @ApiResponse({ status: 404, description: NOT_YOURS, type: ApiErrorEnvelope })
  @ApiResponse({ status: 409, description: STALE, type: ApiErrorEnvelope })
  @ApiResponse({ status: 422, description: '`PROPOSAL_PRODUCT_WITHDRAWN` — not offered; `details.reason` says why.', type: ApiErrorEnvelope })
  async addItem(@Ctx() ctx: RequestContext, @Param('proposalId') id: string, @Body() body: AddProposalItemDto) {
    return this.proposals.addItem(ctx, id, body.expectedVersion, body.productId, body.quote);
  }

  @Patch(':proposalId/items/:itemId')
  @RequirePermission('proposal:update')
  @ApiOperation({
    summary: 'Change a product’s *Tertanggung*, fields, pay term, *Cara bayar*, sum assured or premium',
    description:
      'Each checked against the item’s own copy of the product: a value outside its options or bounds, a fixed or derived '
      + 'field, an unknown key or item, a pay term the insured’s age does not allow, a *Cara bayar* the product does not '
      + 'offer, *Merokok?* on a product not smoker-rated, or a sum assured on a product without one is `400`; an insured’s '
      + 'age outside 1–100 is `422 LEAD_AGE_OUT_OF_RANGE`. A change of the insured’s age moves a pay term it no longer '
      + 'allows to the longest it does; a change of *Cara bayar* empties this item’s premium. ' + PINNED_WRITE,
  })
  @ApiResponse({ status: 200, type: ProposalResponseDto })
  @ApiResponse({ status: 404, description: NOT_YOURS, type: ApiErrorEnvelope })
  @ApiResponse({ status: 409, description: STALE, type: ApiErrorEnvelope })
  @ApiResponse({ status: 422, description: '`LEAD_AGE_OUT_OF_RANGE` — the insured’s age, `details: { min, max }`.', type: ApiErrorEnvelope })
  async updateItem(
    @Ctx() ctx: RequestContext, @Param('proposalId') id: string, @Param('itemId') itemId: string, @Body() body: UpdateProposalItemDto,
  ) {
    const { expectedVersion, ...patch } = body;
    return this.proposals.updateItem(ctx, id, itemId, expectedVersion, patch as never);
  }

  @Delete(':proposalId/items/:itemId')
  @RequirePermission('proposal:update')
  @ApiOperation({
    summary: 'Remove a product',
    description: '**Never the last one** (ADR-0303 §4): a proposal keeps a product — `400 VALIDATION_FAILED`, '
      + '`details.field: "itemId"`; ③’s ⇄ swaps it by adding the new one first. ' + PINNED_WRITE,
  })
  @ApiResponse({ status: 200, type: ProposalResponseDto })
  @ApiResponse({ status: 404, description: NOT_YOURS, type: ApiErrorEnvelope })
  @ApiResponse({ status: 409, description: STALE, type: ApiErrorEnvelope })
  async removeItem(
    @Ctx() ctx: RequestContext, @Param('proposalId') id: string, @Param('itemId') itemId: string, @Query() query: PinnedQueryDto,
  ) {
    return this.proposals.removeItem(ctx, id, itemId, query.expectedVersion);
  }

  @Post(':proposalId/done')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('proposal:update')
  @ApiOperation({
    summary: '*Simpan PDF*: mark it *Selesai*',
    description:
      'Needs a complete proposal — a product at least, each premium above zero, a name and an age for anyone insured but '
      + 'the client, a value for every choice and derived field, a pay term where the product has any — else `422 '
      + 'PROPOSAL_INCOMPLETE`, `details.items: [{ itemId, missing }]`; '
      + 'and every product still offered, else `422 PROPOSAL_PRODUCT_WITHDRAWN`, `details.itemIds`. The first time, the '
      + 'lead’s *Riwayat* gains *"Proposal dibuat · …"* — derived, nothing is written to the lead. Step 3’s button.',
  })
  @ApiResponse({ status: 200, type: ProposalResponseDto })
  @ApiResponse({ status: 404, description: NOT_YOURS, type: ApiErrorEnvelope })
  @ApiResponse({ status: 409, description: STALE, type: ApiErrorEnvelope })
  @ApiResponse({ status: 422, description: '`PROPOSAL_INCOMPLETE` or `PROPOSAL_PRODUCT_WITHDRAWN`.', type: ApiErrorEnvelope })
  async done(@Ctx() ctx: RequestContext, @Param('proposalId') id: string, @Body() body: PinnedDto) {
    return this.proposals.done(ctx, id, body.expectedVersion);
  }

  @Post(':proposalId/send')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('proposal:update')
  @ApiOperation({
    summary: '*Kirim*: the proposal moves to *Terkirim*',
    description:
      'ADR-0297 §7. A *Draf* is finished first, with *Simpan PDF*’s checks (`422 PROPOSAL_INCOMPLETE`, '
      + '`PROPOSAL_PRODUCT_WITHDRAWN`); one already finished is sent as it is. `link: true` — the phone cannot share the '
      + 'file — also answers `link: { url, expiresAt }`, the short link for the `wa.me` message, signed, alive 30 days and '
      + 'opening only this PDF while it is unchanged. AgencyBoost sends nothing: the agent’s WhatsApp does. Every *Kirim* — '
      + '*Kirim ulang* too — writes *"Proposal dikirim lewat WhatsApp"* into the lead’s *Riwayat* (ADR-0303 §5). ' + PINNED_WRITE,
  })
  @ApiResponse({ status: 200, type: ProposalSentDto })
  @ApiResponse({ status: 404, description: NOT_YOURS, type: ApiErrorEnvelope })
  @ApiResponse({ status: 409, description: STALE, type: ApiErrorEnvelope })
  @ApiResponse({ status: 422, description: '`PROPOSAL_INCOMPLETE` or `PROPOSAL_PRODUCT_WITHDRAWN` — a draft not ready.', type: ApiErrorEnvelope })
  async send(@Ctx() ctx: RequestContext, @Param('proposalId') id: string, @Body() body: SendProposalDto) {
    return this.proposals.send(ctx, id, body.expectedVersion, { link: body.link === true });
  }

  @Post(':proposalId/duplicate')
  @RequirePermission('proposal:create')
  @ApiOperation({
    summary: 'Duplicate a proposal',
    description:
      'A new *Draf* for the same lead: the lead’s name, the client’s age moved up by the years since it was entered, the '
      + 'products copied with their values, and any product no longer offered left out (`droppedProductIds`); **none left '
      + 'is `422 PROPOSAL_PRODUCT_WITHDRAWN`**, `details.productIds`, nothing written (ADR-0303 §4). A deleted lead’s '
      + 'proposal is `404 NOT_FOUND`.',
  })
  @ApiResponse({ status: 201, type: ProposalDuplicatedDto })
  @ApiResponse({ status: 404, description: `${NOT_YOURS} Or \`NOT_FOUND\` — its lead was deleted.`, type: ApiErrorEnvelope })
  async duplicate(@Ctx() ctx: RequestContext, @Param('proposalId') id: string) {
    return this.proposals.duplicate(ctx, id);
  }

  @Delete(':proposalId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('proposal:delete')
  @ApiOperation({
    summary: 'Delete a proposal',
    description:
      '**Soft.** It leaves *Riwayat*, the lead’s pill and its *Proposal* section; the lead’s *"Proposal dibuat"* note stays, '
      + 'without its link. Pinned by `expectedVersion`.',
  })
  @ApiResponse({ status: 204, description: 'Deleted.' })
  @ApiResponse({ status: 404, description: NOT_YOURS, type: ApiErrorEnvelope })
  @ApiResponse({ status: 409, description: STALE, type: ApiErrorEnvelope })
  async remove(@Ctx() ctx: RequestContext, @Param('proposalId') id: string, @Query() query: PinnedQueryDto) {
    await this.proposals.remove(ctx, id, query.expectedVersion);
  }
}

/**
 * **The short link a client opens** (P19.38-T3 AC-2; ADR-0297 §7; R2 *Send*): `{APP_ORIGIN}/p/{token}` — the app's page
 * reads the PDF here. **Public, on purpose**: the client has no account. The token is the credential — signed, alive 30
 * days, naming one proposal still *Terkirim* and unchanged since, **whose agent is still active in the KPM** — and is
 * redacted from every log line. Anything else, one sentence: `404 PROPOSAL_NOT_FOUND`.
 *
 * **Limited per client address and per link** (the permission review of Phases 19.32–19.41, finding 5): the PDF is built
 * on every hit, so the same `RateLimiter` an invite's banner uses (`GET /staff-invites/:token`, `GET /join/invite`) counts
 * each opening — `PROPOSAL_LINK.OPENS_PER_ADDRESS` an hour from one address, `OPENS_PER_LINK` an hour for one link — and
 * answers `429 AUTH_RATE_LIMITED` past either, before anything is read or built. A link is counted by its token's hash,
 * never the token itself.
 */
@ApiTags('proposals')
@Controller('proposal-links')
export class ProposalLinkController {
  constructor(
    private readonly files: ProposalPdfService,
    private readonly limiter: RateLimiter,
  ) {}

  @Get(':token/pdf')
  @Public()
  @Header('Cache-Control', 'no-store, private')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  @Header('Referrer-Policy', 'no-referrer')
  @ApiOperation({
    summary: 'The PDF a *Kirim* link names (the client, no account)',
    description: 'Built now from the proposal as it was sent, `inline`. A link altered, expired, or naming a proposal '
      + 'changed, unsent or deleted since — or one whose agent is no longer active in the KPM — is `404 '
      + 'PROPOSAL_NOT_FOUND` with one sentence, whatever the reason. Opening it writes nothing but the audit entry '
      + '`proposal.link_opened`. **Rate limited**: sixty openings an hour from one client address, twenty an hour of '
      + 'one link.',
  })
  @ApiResponse({ status: 200, description: 'The file.' })
  @ApiResponse({ status: 404, description: '`PROPOSAL_NOT_FOUND` — the link is no longer valid — answered as a link into another office is.', type: ApiErrorEnvelope })
  @ApiResponse({
    status: 429, description: '`AUTH_RATE_LIMITED` — too many openings from this address, or of this link.', type: ApiErrorEnvelope,
  })
  async open(@Param('token') token: string, @Req() req: Request) {
    this.limitOpenings(req, token);
    const file = await this.files.pdfOfLink(token);
    return new StreamableFile(file.bytes, { type: 'application/pdf', disposition: file.disposition, length: file.bytes.length });
  }

  /** Per address first, then per link; a hit refused by the first is not counted against the link. */
  private limitOpenings(req: Request, token: string): void {
    const window = PROPOSAL_LINK.OPENS_WINDOW_SECONDS;
    const link = createHash('sha256').update(token ?? '').digest('hex').slice(0, 32);
    const retryAfter = this.limiter.check(`proposal-link:ip:${req.ip ?? 'unknown'}`, PROPOSAL_LINK.OPENS_PER_ADDRESS, window)
      ?? this.limiter.check(`proposal-link:link:${link}`, PROPOSAL_LINK.OPENS_PER_LINK, window);
    if (retryAfter !== null) {
      throw new DomainException(
        ErrorCode.AUTH_RATE_LIMITED,
        PROPOSAL_LINK_REFUSALS.AUTH_RATE_LIMITED.tooMany({ minutes: Math.ceil(retryAfter / 60) }),
        HttpStatus.TOO_MANY_REQUESTS,
        { retryAfterSeconds: retryAfter },
      );
    }
  }
}
