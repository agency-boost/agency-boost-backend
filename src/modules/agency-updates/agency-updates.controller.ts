import { Body, Controller, Delete, Get, Header, Param, Patch, Post, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Ctx, RequirePermission } from '@/common/auth/auth.decorators';
import { RequestContext } from '@/common/context/request-context';
import { ApiErrorEnvelope } from '@/common/errors/error-envelope.dto';
import { RequestDocumentUploadDto } from '@/modules/assets/asset.dto';
import { SignedUploadDto } from '@/modules/assets/asset.response.dto';
import { ChangeAgencyUpdateDto, PostAgencyUpdateDto } from './agency-updates.dto';
import {
  AgencyUpdateAudienceDto, AgencyUpdateDeletedDto, AgencyUpdateLatestDto, AgencyUpdatePostedDto, AgencyUpdateRowDto,
  AgencyUpdateViewDto,
} from './agency-updates.response.dto';
import { AgencyUpdatesService } from './agency-updates.service';

const refusal = (status: number, description: string) => ({ status, description, type: ApiErrorEnvelope });

const READERS = 'Every member of the KPM — the Owner, an Admin, an AB, an AAB, an Agent — and the Super Admin inside it '
  + '(`agency_update:read`, `own-kpm`).';
const AUTHORS = 'The KPM’s Owner, its Admins and its core leaders (`agency_update:post`); an AB, an AAB or an Agent who '
  + 'is not a core leader is `403 PERM_DENIED`.';
const NOT_FOUND = '`NOT_FOUND` — no such post, one deleted, or one belonging to another office: deliberately indistinguishable.';

/** A file name as a header carries it: the ASCII form, and the UTF-8 one beside it. */
function inline(name: string): string {
  const ascii = name.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '') || 'Agency-Update.pdf';
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return `inline; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/**
 * ***Agency Update*** (P19.40-T1; ADR-0299 §1–§3; R9; UI-259 (26 Nov)): a KPM's posts — a title and one PDF — to the whole
 * KPM. `functional/agency-update.md`, the Data contract.
 */
@ApiTags('agency-updates')
@ApiBearerAuth()
@Controller('agency-updates')
export class AgencyUpdatesController {
  constructor(private readonly updates: AgencyUpdatesService) {}

  @Get()
  @RequirePermission('agency_update:read')
  @ApiOperation({
    summary: 'The KPM’s Agency Updates, newest first',
    description: `Each post’s title, \`isNew\` (posted less than seven office days ago: *Baru*) and what the reader may do — `
      + `**no author, role or date** (R9). At most 100. ${READERS}`,
  })
  @ApiResponse({ status: 200, type: [AgencyUpdateRowDto] })
  async list(@Ctx() ctx: RequestContext) {
    return this.updates.list(ctx);
  }

  @Get('latest')
  @RequirePermission('agency_update:read')
  @ApiOperation({
    summary: 'Home’s Agency Update card',
    description: `The single newest post, while it is new (seven office days), or \`update: null\`. ${READERS}`,
  })
  @ApiResponse({ status: 200, type: AgencyUpdateLatestDto })
  async latest(@Ctx() ctx: RequestContext) {
    return this.updates.latest(ctx);
  }

  @Get('audience')
  @RequirePermission('agency_update:post')
  @ApiOperation({
    summary: 'Who a post would reach: *Ke seluruh <KPM> · n orang*',
    description: `The KPM’s name (never its code) and every active member but the asker, test accounts never. ${AUTHORS}`,
  })
  @ApiResponse({ status: 200, type: AgencyUpdateAudienceDto })
  async audience(@Ctx() ctx: RequestContext) {
    return this.updates.audience(ctx);
  }

  @Post('uploads')
  @RequirePermission('agency_update:post')
  @ApiOperation({
    summary: 'A signed upload for a post’s PDF',
    description: `**A PDF and nothing else**, of at most 25 MB, into the office’s own \`agency-updates\` folder — refused `
      + `before anything is signed otherwise. ${AUTHORS}`,
  })
  @ApiResponse({ status: 201, type: SignedUploadDto })
  @ApiResponse(refusal(413, '`ASSET_TOO_LARGE` — larger than 25 MB.'))
  @ApiResponse(refusal(415, '`ASSET_TYPE_NOT_ALLOWED` — anything but a PDF.'))
  async requestUpload(@Ctx() ctx: RequestContext, @Body() dto: RequestDocumentUploadDto) {
    return this.updates.requestUpload(ctx, dto);
  }

  @Post()
  @RequirePermission('agency_update:post')
  @ApiOperation({
    summary: 'Kirim: post an update to the whole KPM',
    description: 'A title (1–120 characters) and the one PDF just uploaded, confirmed against storage. Stored, then **N4** '
      + `sent to every active member but the author, in the app (\`agency_update.posted\`). Audited. ${AUTHORS}`,
  })
  @ApiResponse({ status: 201, type: AgencyUpdatePostedDto })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED` — no title, or one longer than 120 characters.'))
  @ApiResponse(refusal(404, '`NOT_FOUND` — a key this office was never signed, or one belonging to another office: indistinguishable. Nothing is posted.'))
  @ApiResponse(refusal(409, '`ASSET_NOT_UPLOADED` — the bytes never reached storage. Nothing is posted.'))
  @ApiResponse(refusal(415, '`ASSET_TYPE_NOT_ALLOWED` — storage holds something other than a PDF. Nothing is posted.'))
  async post(@Ctx() ctx: RequestContext, @Body() dto: PostAgencyUpdateDto) {
    return this.updates.post(ctx, dto);
  }

  @Get(':updateId')
  @RequirePermission('agency_update:read')
  @ApiOperation({ summary: 'One Agency Update, for the viewer', description: READERS })
  @ApiResponse({ status: 200, type: AgencyUpdateViewDto })
  @ApiResponse(refusal(404, NOT_FOUND))
  async read(@Ctx() ctx: RequestContext, @Param('updateId') updateId: string) {
    return this.updates.read(ctx, updateId);
  }

  @Get(':updateId/file')
  @RequirePermission('agency_update:read')
  @Header('Cache-Control', 'no-store, private')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({
    summary: 'A post’s PDF',
    description: `The file itself, through the API: the viewer draws it and *Unduh* saves the same bytes. ${READERS}`,
  })
  // The 200 is the file alone (`application/pdf`, `response-map.ts`); the refusals are the envelope, as everywhere.
  @ApiResponse({ status: 200, description: 'The file.' })
  @ApiResponse(refusal(404, NOT_FOUND))
  async file(@Ctx() ctx: RequestContext, @Param('updateId') updateId: string) {
    const file = await this.updates.file(ctx, updateId);
    return new StreamableFile(file.bytes, { type: 'application/pdf', disposition: inline(file.fileName), length: file.bytes.length });
  }

  @Patch(':updateId')
  @RequirePermission('agency_update:post')
  @ApiOperation({
    summary: 'Ganti judul atau PDF',
    description: '**The author’s own post only**: a new title, a new PDF, or both. The post keeps its place and its day, '
      + `and nobody is notified again. Audited (\`agency_update.changed\`). ${AUTHORS}`,
  })
  @ApiResponse({ status: 200, type: AgencyUpdateViewDto })
  @ApiResponse(refusal(400, '`VALIDATION_FAILED` — a title out of bounds, or nothing changed.'))
  @ApiResponse(refusal(404, `${NOT_FOUND} Also somebody else’s post.`))
  @ApiResponse(refusal(415, '`ASSET_TYPE_NOT_ALLOWED` — the new file is not a PDF. Nothing is changed.'))
  async change(@Ctx() ctx: RequestContext, @Param('updateId') updateId: string, @Body() dto: ChangeAgencyUpdateDto) {
    return this.updates.change(ctx, updateId, dto);
  }

  @Delete(':updateId')
  @RequirePermission('agency_update:post')
  @ApiOperation({
    summary: 'Hapus',
    description: 'The author’s own post (`agency_update:post`), or any post for the Owner and an Admin '
      + '(`agency_update:delete_any`). Soft: the post leaves the list and Home, its PDF is released. Audited '
      + `(\`agency_update.deleted\`). ${AUTHORS} A core leader on somebody else’s post — \`404\`.`,
  })
  @ApiResponse({ status: 200, type: AgencyUpdateDeletedDto })
  @ApiResponse(refusal(403, '`PERM_DENIED` — an AB, an AAB or an Agent who is not a core leader.'))
  @ApiResponse(refusal(404, `${NOT_FOUND} Also a post the reader may not delete.`))
  async remove(@Ctx() ctx: RequestContext, @Param('updateId') updateId: string) {
    return this.updates.remove(ctx, updateId);
  }
}
