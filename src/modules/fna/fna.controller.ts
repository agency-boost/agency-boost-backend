import { Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, Post, Put, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Ctx, RequirePermission } from '@/common/auth/auth.decorators';
import { RequestContext } from '@/common/context/request-context';
import { ApiErrorEnvelope } from '@/common/errors/error-envelope.dto';
import { dispositionOf } from '@/modules/proposals/proposal-pdf.layout';
import { FnaPatokanService } from './fna-patokan.service';
import { CalculateFnaDto, FnaPdfDto, SaveFnaDraftDto, SaveFnaDto, UpdateFnaPatokanDto } from './fna.dto';
import type { FnaAnswers, FnaPlan } from './fna.formulas';
import { FnaCalculationDto, FnaDraftDto, FnaDraftSavedDto, FnaPatokanDto, FnaSavedDto } from './fna.response.dto';
import { FnaService } from './fna.service';

const refusal = (status: number, description: string) => ({ status, description, type: ApiErrorEnvelope });

/**
 * **The Financial Needs Analysis** (P19.39; ADR-0298; the Financial Needs Analysis spec): `/fna`. Every member
 * who sells, their own leads alone (`fna:*`, `own`); the Owner and an Admin through their own rung.
 */
@ApiTags('fna')
@ApiBearerAuth()
@Controller('fna')
export class FnaController {
  constructor(private readonly fna: FnaService) {}

  @Post('calculate')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('fna:read')
  @ApiOperation({
    summary: 'Work out a Financial Needs Analysis',
    description:
      'The questions’ *Bisa disisihkan*, the result (Temuan, Alur uang, Strategi, Langkah berikutnya), every sheet and '
      + 'the Kalkulator alokasi — numbers in jt, never words — from the answers and the plan, with the platform’s patokan '
      + 'and the office’s company’s premium tables. `answers: null` is the Kalkulator alone. Nothing is written.',
  })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED` — a shape, or a retirement age not after the client’s age (`details.field`).'))
  @ApiResponse(refusal(403, '`PERM_DENIED` — a role without `fna:read`; `NO_MEMBERSHIP` — no office.'))
  @ApiResponse({ status: 200, type: FnaCalculationDto })
  async calculate(@Ctx() ctx: RequestContext, @Body() dto: CalculateFnaDto) {
    return this.fna.calculate(ctx, (dto.answers ?? null) as FnaAnswers | null, dto.plan as FnaPlan | undefined);
  }

  @Get('leads/:leadId')
  @RequirePermission('fna:read')
  @ApiOperation({
    summary: 'The Financial Needs Analysis saved on a lead',
    description: 'Reopening it: the answers, the plan and the numbers as they were saved. They change only when the agent edits and saves again.',
  })
  @ApiResponse(refusal(404, '`NOT_FOUND` — not one of the caller’s leads (another member’s, another office’s), or none saved.'))
  @ApiResponse({ status: 200, type: FnaSavedDto })
  async read(@Ctx() ctx: RequestContext, @Param('leadId') leadId: string) {
    return this.fna.read(ctx, leadId);
  }

  @Put('leads/:leadId')
  @RequirePermission('fna:save')
  @ApiOperation({
    summary: 'Simpan di lead',
    description: 'Saves the answers, the plan and the result on one of the caller’s leads, replacing any saved before. '
      + 'The lead’s card then shows *Financial Needs Analysis · <date>*. Audited as `fna.saved`.',
  })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED`.'))
  @ApiResponse(refusal(403, '`PERM_DENIED` — a view-only session, a role without `fna:save`.'))
  @ApiResponse(refusal(404, '`NOT_FOUND` — not one of the caller’s leads (another member’s, another office’s).'))
  @ApiResponse({ status: 200, type: FnaSavedDto })
  async save(@Ctx() ctx: RequestContext, @Param('leadId') leadId: string, @Body() dto: SaveFnaDto) {
    return this.fna.save(ctx, leadId, dto.answers as FnaAnswers, dto.plan as FnaPlan);
  }

  @Get('leads/:leadId/draft')
  @RequirePermission('fna:read')
  @ApiOperation({
    summary: 'The Financial Needs Analysis draft on a lead',
    description: 'R1 (14 Dec): the answers and the plan as the agent left them, worked out again. One per lead, the lead’s owner’s alone; erased 30 days after its last change and when the report is saved.',
  })
  @ApiResponse(refusal(404, '`NOT_FOUND` — not one of the caller’s leads (another member’s, another office’s), or no draft.'))
  @ApiResponse({ status: 200, type: FnaDraftDto })
  async readDraft(@Ctx() ctx: RequestContext, @Param('leadId') leadId: string) {
    return this.fna.readDraft(ctx, leadId);
  }

  @Put('leads/:leadId/draft')
  @RequirePermission('fna:save')
  @ApiOperation({ summary: 'Autosave the draft', description: 'R1: replaces the lead’s draft; kept 30 days from now. Not audited.' })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED`.'))
  @ApiResponse(refusal(404, '`NOT_FOUND` — not one of the caller’s leads (another member’s, another office’s).'))
  @ApiResponse({ status: 200, type: FnaDraftSavedDto })
  async saveDraft(@Ctx() ctx: RequestContext, @Param('leadId') leadId: string, @Body() dto: SaveFnaDraftDto) {
    return this.fna.saveDraft(ctx, leadId, dto.answers as FnaAnswers, dto.plan as FnaPlan, dto.step ?? 'pertanyaan');
  }

  @Delete('leads/:leadId/draft')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('fna:save')
  @ApiOperation({ summary: 'Erase the draft', description: 'Gone, not soft-deleted.' })
  @ApiResponse(refusal(404, '`NOT_FOUND` — not one of the caller’s leads (another member’s, another office’s).'))
  @ApiResponse({ status: 204, description: 'Erased (or there was none).' })
  async eraseDraft(@Ctx() ctx: RequestContext, @Param('leadId') leadId: string) {
    await this.fna.eraseDraft(ctx, leadId);
  }

  @Post('pdf')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('fna:download')
  @Header('Cache-Control', 'no-store, private')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({
    summary: 'The Financial Needs Analysis as a PDF',
    description: 'Always exactly three A4 pages (Ringkasan · Langkah berikutnya · Kalkulator alokasi), the KPM’s name '
      + 'only. `Content-Disposition: attachment` names it `Financial-Needs-Analysis-{Nama klien}-{tanggal}.pdf`. Audited '
      + 'as `fna.pdf_built`.',
  })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED`.'))
  @ApiResponse(refusal(403, '`PERM_DENIED` — a view-only session, a role without `fna:download`.'))
  @ApiResponse(refusal(404, '`NOT_FOUND` — not one of the caller’s leads (another member’s, another office’s).'))
  // The 200 is the file alone (`application/pdf`, `response-map.ts`); the refusals are the envelope, as everywhere.
  @ApiResponse({ status: 200, description: 'The file.' })
  async pdf(@Ctx() ctx: RequestContext, @Body() dto: FnaPdfDto) {
    const file = await this.fna.pdf(ctx, dto.leadId, dto.answers as FnaAnswers, dto.plan as FnaPlan);
    return new StreamableFile(file.bytes, { type: 'application/pdf', disposition: dispositionOf(file.name), length: file.bytes.length });
  }
}

/** ***Pengaturan platform › Patokan Financial Needs Analysis*** (ADR-0298 §4): the Super Admin's alone. */
@ApiTags('admin (Super Admin)')
@ApiBearerAuth()
@Controller('admin/platform/fna-patokan')
export class FnaPatokanController {
  constructor(private readonly patokan: FnaPatokanService) {}

  @Get()
  @RequirePermission('platform_settings:read')
  @ApiOperation({ summary: 'The Financial Needs Analysis’ patokan', description: 'In force, R8’s defaults, and each range.' })
  @ApiResponse(refusal(403, '`PERM_DENIED` — every tenant role; a support session.'))
  @ApiResponse({ status: 200, type: FnaPatokanDto })
  async read(@Ctx() ctx: RequestContext) {
    return this.patokan.read(ctx);
  }

  @Put()
  @RequirePermission('platform_settings:update')
  @ApiOperation({
    summary: 'Save the Financial Needs Analysis’ patokan',
    description: 'The keys sent replace those values; each inside its range, each range’s ends in order. Audited as '
      + '`platform_settings.fna_patokan_updated`.',
  })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED` — a value out of its range or step, or a range’s ends out of order (`details.field`).'))
  @ApiResponse(refusal(403, '`PERM_DENIED` — every tenant role; a support session.'))
  @ApiResponse({ status: 200, type: FnaPatokanDto })
  async update(@Ctx() ctx: RequestContext, @Body() dto: UpdateFnaPatokanDto) {
    return this.patokan.update(ctx, dto.values ?? {});
  }
}
