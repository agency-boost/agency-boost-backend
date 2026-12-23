import { Body, Controller, Param, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Ctx, RefuseInSupportSession, RequirePermission } from '@/common/auth/auth.decorators';
import { RequestContext } from '@/common/context/request-context';
import { MemberJoinedAsService } from './member-joined-as.service';
import { ChangeJoinedAsDto } from './org.dto';
import { MemberJoinedAsDto } from './org.response.dto';

/** *Ubah jenis anggota* on a person's sheet: its own controller under `/members`, as the phone's is. */
@ApiTags('organisation')
@ApiBearerAuth()
@Controller('members')
export class MemberJoinedAsController {
  constructor(private readonly joinedAs: MemberJoinedAsService) {}

  @Patch(':membershipId/joined-as')
  @RequirePermission('member:change_joined_as')
  @RefuseInSupportSession()
  @ApiOperation({
    summary: 'Correct whether a member is a new hire or an existing agent (the Owner or an Admin)',
    description:
      '*Ubah jenis anggota* (owner, 23 Dec 2026). The system decides new hire or existing agent from the month the agent '
      + 'code was issued; **the KPM Owner or an Admin** corrects it here, with a required `reason` (3 to 300 characters). '
      + 'A leader is `403 PERM_DENIED`; a member who is not active in the office is `404 NOT_FOUND`. Only '
      + '`joinedAs` is written: New Hires, the recruit counts and the recruiter\'s +20 follow from it. One '
      + '`member.joined_as_changed` audit entry with the before, the after and the reason; the same value again '
      + 'writes nothing. **Refused `403 PERM_DENIED` in any support session.**',
  })
  async change(
    @Ctx() ctx: RequestContext,
    @Param('membershipId') membershipId: string,
    @Body() dto: ChangeJoinedAsDto,
  ): Promise<MemberJoinedAsDto> {
    return this.joinedAs.change(ctx, membershipId, dto.joinedAs, dto.reason);
  }
}
