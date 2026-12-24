import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { field } from '@/common/validation/violations';
import { OFFICE_GAME_REFUSALS } from './office-game.messages';
import { OFFICE_DECO_CODES, type OfficeDeco } from './office-game.rules';

/** A route that takes no parameter: anything sent is refused, not ignored. */
export class NoOfficeGameQueryDto {}

/** *Mulai* and *Bangun* take no body. */
export class NoOfficeGameBodyDto {}

export class BuyOfficeDecoDto {
  @ApiProperty({ enum: OFFICE_DECO_CODES, example: 'taman', description: 'The decoration to buy.' })
  @IsIn(OFFICE_DECO_CODES, { message: field(OFFICE_GAME_REFUSALS.VALIDATION_FAILED.deco) })
  deco!: OfficeDeco;
}
