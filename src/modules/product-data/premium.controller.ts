import { Body, Controller, HttpCode, HttpStatus, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Ctx, RequirePermission } from '@/common/auth/auth.decorators';
import { RequestContext } from '@/common/context/request-context';
import { InvalidRequestException } from '@/common/errors/domain.exception';
import { FileUploadInterceptor, type FileUpload } from '@/common/spreadsheet/file-upload.interceptor';
import { PREMIUM_REPORT } from '@/domain/constants/premium-tables';
import { PremiumQuoteService } from './premium-quote.service';
import { PremiumReportService, type PremiumReportInput } from './premium-report.service';
import { PREMIUM_TABLES_REFUSALS } from './premium-tables.messages';
import { PRODUCT_DATA_REFUSALS } from './product-data.messages';
import { CalculatePremiumDto, PremiumQuoteDto, PremiumReportDto } from './product-page.dto';

/** *Foto ilustrasi*: one image or PDF. */
const PhotoUpload = FileUploadInterceptor({
  maxBytes: PREMIUM_REPORT.PHOTO_MAX_BYTES,
  tooLarge: PREMIUM_TABLES_REFUSALS.ASSET_TOO_LARGE.photo({ mb: PREMIUM_REPORT.PHOTO_MAX_BYTES / 1024 / 1024 }),
  notAForm: PRODUCT_DATA_REFUSALS.VALIDATION_FAILED.notAForm,
});

/**
 * **The premium calculation and *Premi tidak sesuai?*, for the sales tools** (ADR-0296 §5, §8): what Proposal and
 * Simulasi premi (19.38), the Financial Needs Analysis (19.39) and the Super Admin's *Uji coba* call. Who may ask about
 * which product is `PremiumQuoteService`'s: a member, their own company's offered products; the Super Admin and a holder of
 * *Kelola data produk*, any product of the company.
 */
@ApiTags('premiums')
@ApiBearerAuth()
@Controller()
export class PremiumController {
  constructor(
    private readonly quotes: PremiumQuoteService,
    private readonly reports: PremiumReportService,
  ) {}

  @Post('premiums/calculate')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('premium:calculate')
  @ApiOperation({
    summary: 'The premium for a product, a person and their choices — or the UP a fixed premium buys',
    description: 'From the version in force today (Asia/Jakarta) or the one named; never interpolated, nothing estimated. '
      + 'Every choice is answered with what is available, so the card greys the rest. `404` for a product of another '
      + 'company; `409 PRODUCT_NOT_OFFERED` for one *Aktif* off.',
  })
  @ApiResponse({ status: 200, type: PremiumQuoteDto })
  async calculate(@Ctx() ctx: RequestContext, @Body() body: CalculatePremiumDto) {
    return this.quotes.calculate(ctx, body);
  }

  @Post('premium-reports')
  @RequirePermission('premium_report:create')
  @UseInterceptors(PhotoUpload)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object', required: ['report'],
      properties: {
        report: {
          type: 'string',
          description: 'JSON: `{ productId, rateTableId, inputs: { variant, plan, option, age, gender, smoker, upMinor, payTerm, '
            + 'frequency }, appPremiumMinor, officialPremiumMinor }`.',
        },
        file: { type: 'string', format: 'binary', description: '*Foto ilustrasi*: an image or a PDF, at most 5 MB.' },
      },
    },
  })
  @ApiOperation({
    summary: 'Premi tidak sesuai?: the agent’s report to the company’s product team',
    description: 'Stored with the product, the table version, every input, the agent and the KPM; read on *Laporan agen*. '
      + '`404` for a product of another company.',
  })
  @ApiResponse({ status: 201, type: PremiumReportDto })
  async report(
    @Ctx() ctx: RequestContext, @Body('report') report: unknown, @UploadedFile() file?: FileUpload & { mimetype?: string },
  ) {
    let input: PremiumReportInput;
    try {
      input = (typeof report === 'string' ? JSON.parse(report) : report) as PremiumReportInput;
    } catch {
      throw new InvalidRequestException(PREMIUM_TABLES_REFUSALS.VALIDATION_FAILED.reportInputs, { field: 'report' });
    }
    if (!input || typeof input !== 'object' || typeof input.productId !== 'string') {
      throw new InvalidRequestException(PREMIUM_TABLES_REFUSALS.VALIDATION_FAILED.reportInputs, { field: 'report' });
    }
    return this.reports.create(ctx, input, file);
  }
}
