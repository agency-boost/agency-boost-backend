import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '@/common/auth/auth.decorators';
import { ApiErrorEnvelope } from '@/common/errors/error-envelope.dto';
import { NoTutorialQueryDto } from './tutorial.dto';
import { TutorialListDto } from './tutorial.response.dto';
import { TutorialService } from './tutorial.service';

const refusal = (status: number, description: string) => ({ status, description, type: ApiErrorEnvelope });

@ApiTags('tutorials')
@ApiBearerAuth()
@Controller('tutorials')
export class TutorialController {
  constructor(private readonly tutorials: TutorialService) {}

  @Get()
  @RequirePermission('tutorial:read')
  @ApiOperation({
    summary: 'The tutorial videos: a signed link to each video and its poster',
    description:
      'The same list for every member; which videos a person is offered, and whether they watched them, is the screens’. '
      + 'Links last one hour.',
  })
  @ApiResponse({ status: 200, type: TutorialListDto })
  @ApiResponse(refusal(403, '`PERM_DENIED` — a staff admin, or no field rung; `NO_MEMBERSHIP` — no office.'))
  @ApiResponse(refusal(503, '`STORAGE_NOT_CONFIGURED` — this API has no bucket (a developer’s machine).'))
  async list(@Query() _query: NoTutorialQueryDto) {
    return this.tutorials.list();
  }
}
