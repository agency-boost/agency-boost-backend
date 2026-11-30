import {
  Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Ctx, RequirePermission } from '@/common/auth/auth.decorators';
import { RequestContext } from '@/common/context/request-context';
import { FileUploadInterceptor, type FileUpload } from '@/common/spreadsheet/file-upload.interceptor';
import { PRODUCT_DATA } from '@/domain/constants';
import { ILLUSTRATION_MATERIAL } from '@/domain/constants/premium-tables';
import type { PackageAnswers } from './package-table';
import { PremiumImportService } from './premium-import.service';
import { PremiumReportService } from './premium-report.service';
import { PREMIUM_TABLES_REFUSALS } from './premium-tables.messages';
import { ProductDataAccess } from './product-data-access.service';
import { PRODUCT_DATA_REFUSALS } from './product-data.messages';
import {
  ApplyPremiumTableDto, FileLinkDto, IllustrationUploadedDto, KeyBenefitsAnswerDto, KeyBenefitsDto, PremiumImportPreviewDto,
  PremiumReportDto, PremiumReportListDto, ProductOfferedDto, ResolvePremiumReportDto, SetOfferedDto, UploadPremiumTableDto,
} from './product-page.dto';
import { ProductPageService } from './product-page.service';
import { RateTableViewDto } from './product-data.response.dto';

/** The package's table, as Excel or CSV, at most `PRODUCT_DATA.UPLOAD_MAX_BYTES` (ADR-0258's ceiling). */
const PremiumTableUpload = FileUploadInterceptor({
  maxBytes: PRODUCT_DATA.UPLOAD_MAX_BYTES,
  tooLarge: PRODUCT_DATA_REFUSALS.ASSET_TOO_LARGE.tableTooLarge({ mb: PRODUCT_DATA.UPLOAD_MAX_BYTES / 1024 / 1024 }),
  notAForm: PRODUCT_DATA_REFUSALS.VALIDATION_FAILED.notAForm,
});

/** *Ilustrasi manfaat*: one PDF. */
const IllustrationUpload = FileUploadInterceptor({
  maxBytes: ILLUSTRATION_MATERIAL.MAX_BYTES,
  tooLarge: PREMIUM_TABLES_REFUSALS.ASSET_TOO_LARGE.illustration({ mb: ILLUSTRATION_MATERIAL.MAX_BYTES / 1024 / 1024 }),
  notAForm: PRODUCT_DATA_REFUSALS.VALIDATION_FAILED.notAForm,
});

/**
 * **The product page** (P19.37-T1, T2, T3; ADR-0296; R7): *Aktif*, a premium table in the package format (*Unggah* →
 * *lama → baru* → *Terapkan*), *Ilustrasi & manfaat*, and *Laporan agen*. Under `/product-data/companies/:companyId`
 * beside the *Proposal* tab's routes, so a holder of *Kelola data produk* reaches it as the Super Admin does (ADR-0260).
 * **Every route asks `ProductDataAccess` for the company** after the guard: a company the reader may not read is `404`;
 * a write — and *Laporan agen*, which R6 shows to its managers only — by one who may only read it, `403 PERM_DENIED`.
 */
@ApiTags('product data (the product page)')
@ApiBearerAuth()
@Controller('product-data/companies/:companyId')
export class ProductPageController {
  constructor(
    private readonly access: ProductDataAccess,
    private readonly imports: PremiumImportService,
    private readonly page: ProductPageService,
    private readonly reports: PremiumReportService,
  ) {}

  @Post('products/:productId/premium-tables')
  @RequirePermission('product_data:manage')
  @UseInterceptors(PremiumTableUpload)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object', required: ['file', 'effectiveFrom'],
      properties: {
        file: { type: 'string', format: 'binary', description: 'The package’s long format, Excel (.xlsx) or CSV, at most 2 MiB and 10,000 rows.' },
        effectiveFrom: { type: 'string', example: '2026-12-01' },
      },
    },
  })
  @ApiOperation({
    summary: 'Unggah: a premium table in the package format, read and kept as a draft — lama → baru and the questions',
    description: 'A PDF is `422 PREMIUM_FILE_UNREADABLE` (*File belum bisa dibaca, coba Excel/CSV*). Columns missing, cells '
      + 'unreadable or two products: `422 PREMIUM_TABLE_FORMAT`. `413 ASSET_TOO_LARGE` over 2 MiB. Nothing is in force '
      + 'until *Terapkan*.',
  })
  @ApiResponse({ status: 201, type: PremiumImportPreviewDto })
  async upload(
    @Ctx() ctx: RequestContext, @Param('companyId') companyId: string, @Param('productId') productId: string,
    @Body() body: UploadPremiumTableDto, @UploadedFile() file?: FileUpload & { mimetype?: string },
  ) {
    await this.access.assertManage(ctx, companyId);
    return this.imports.preview(ctx, companyId, productId, file, body);
  }

  @Post('premium-tables/:rateTableId/apply')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('product_data:manage')
  @ApiOperation({
    summary: 'Terapkan: the draft activated with the answers',
    description: '`422 PREMIUM_ANSWERS_INVALID` (`details.key`, `details.reason`: `unanswered`, `invalid`, `declined`); '
      + '`409 RATE_TABLE_NOT_EDITABLE` once applied. In force from its *Berlaku mulai*; the version before is kept.',
  })
  @ApiResponse({ status: 200, type: RateTableViewDto })
  async apply(
    @Ctx() ctx: RequestContext, @Param('companyId') companyId: string, @Param('rateTableId') rateTableId: string,
    @Body() body: ApplyPremiumTableDto,
  ) {
    await this.access.assertManage(ctx, companyId);
    return this.imports.apply(ctx, companyId, rateTableId, body.answers as PackageAnswers);
  }

  @Put('products/:productId/offered')
  @RequirePermission('product_data:manage')
  @ApiOperation({
    summary: 'Aktif: offer the product in the sales tools, or stop',
    description: 'For every KPM of the company at once, no *Terbitkan*. Proposals already saved keep working. Audited '
      + '`product_offer.changed`.',
  })
  @ApiResponse({ status: 200, type: ProductOfferedDto })
  async setOffered(
    @Ctx() ctx: RequestContext, @Param('companyId') companyId: string, @Param('productId') productId: string,
    @Body() body: SetOfferedDto,
  ) {
    await this.access.assertManage(ctx, companyId);
    return this.page.setOffered(ctx, companyId, productId, body.offered);
  }

  @Put('products/:productId/key-benefits')
  @RequirePermission('product_data:manage')
  @ApiOperation({ summary: 'Ilustrasi & manfaat: the 3–5 benefit bullets', description: '`400 VALIDATION_FAILED` for another count or a line too long.' })
  @ApiResponse({ status: 200, type: KeyBenefitsAnswerDto })
  async setKeyBenefits(
    @Ctx() ctx: RequestContext, @Param('companyId') companyId: string, @Param('productId') productId: string,
    @Body() body: KeyBenefitsDto,
  ) {
    await this.access.assertManage(ctx, companyId);
    return this.page.setKeyBenefits(ctx, companyId, productId, body.benefits);
  }

  @Post('products/:productId/illustration-file')
  @RequirePermission('product_data:manage')
  @UseInterceptors(IllustrationUpload)
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } })
  @ApiOperation({
    summary: 'Ilustrasi & manfaat: the illustration PDF, kept as the product’s material Ilustrasi manfaat',
    description: '`415 ASSET_TYPE_NOT_ALLOWED` for anything but a PDF; `413 ASSET_TOO_LARGE` over 10 MB.',
  })
  @ApiResponse({ status: 201, type: IllustrationUploadedDto })
  async uploadIllustration(
    @Ctx() ctx: RequestContext, @Param('companyId') companyId: string, @Param('productId') productId: string,
    @UploadedFile() file?: FileUpload & { mimetype?: string },
  ) {
    await this.access.assertManage(ctx, companyId);
    return this.page.uploadIllustration(ctx, companyId, productId, file);
  }

  @Get('products/:productId/illustration-file')
  @RequirePermission('product_data:read')
  @ApiOperation({ summary: 'Ilustrasi manfaat, through a short-lived link' })
  @ApiResponse({ status: 200, type: FileLinkDto })
  async illustrationLink(@Ctx() ctx: RequestContext, @Param('companyId') companyId: string, @Param('productId') productId: string) {
    await this.access.assertRead(ctx, companyId);
    return this.page.illustrationLink(companyId, productId);
  }

  @Get('premium-reports')
  @RequirePermission('product_data:read')
  @ApiOperation({
    summary: 'Laporan agen: the agents’ Premi tidak sesuai?, newest first, the open ones counted',
    description: 'The Super Admin and the holders of *Kelola data produk* for the company; an Owner or Admin who may only '
      + 'read it, `403 PERM_DENIED`.',
  })
  @ApiResponse({ status: 200, type: PremiumReportListDto })
  async listReports(@Ctx() ctx: RequestContext, @Param('companyId') companyId: string) {
    await this.access.assertManage(ctx, companyId);
    return this.reports.list(ctx, companyId);
  }

  @Post('premium-reports/:reportId/resolve')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('product_data:manage')
  @ApiOperation({ summary: 'Sudah benar or Perbaiki tabel', description: '`409 PREMIUM_REPORT_DECIDED` once answered.' })
  @ApiResponse({ status: 200, type: PremiumReportDto })
  async resolveReport(
    @Ctx() ctx: RequestContext, @Param('companyId') companyId: string, @Param('reportId') reportId: string,
    @Body() body: ResolvePremiumReportDto,
  ) {
    await this.access.assertManage(ctx, companyId);
    return this.reports.resolve(ctx, companyId, reportId, body.resolution);
  }

  @Get('premium-reports/:reportId/photo')
  @RequirePermission('product_data:read')
  @ApiOperation({ summary: 'Lihat: a report’s photo, through a short-lived link' })
  @ApiResponse({ status: 200, type: FileLinkDto })
  async reportPhoto(@Ctx() ctx: RequestContext, @Param('companyId') companyId: string, @Param('reportId') reportId: string) {
    await this.access.assertManage(ctx, companyId);
    return this.reports.photoLink(ctx, companyId, reportId);
  }
}
