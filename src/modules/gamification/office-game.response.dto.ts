import { ApiProperty } from '@nestjs/swagger';
import { OFFICE_DECO_CODES, type OfficeCondition, type OfficeDeco } from './office-game.rules';
import type { OfficeGameView, OfficeTapView } from './office-game.service';

export class OfficeStageDto {
  @ApiProperty({ example: 'CABANG' }) code!: string;
  @ApiProperty({ example: 'Kantor Cabang' }) name!: string;
  @ApiProperty({ example: 100, description: 'Coins that build it from the stage before.' }) cost!: number;
}

export class OfficeDecoDto {
  @ApiProperty({ enum: OFFICE_DECO_CODES, example: 'taman' }) code!: OfficeDeco;
  @ApiProperty({ example: 'Taman' }) name!: string;
  @ApiProperty({ example: 20 }) price!: number;
  @ApiProperty({ example: 1, description: 'The stage (0–4) the office must have reached this year.' }) min!: number;
}

export class OfficeDropDto {
  @ApiProperty({ example: 3, description: 'The stage it fell from.' }) from!: number;
  @ApiProperty({ example: '2026-12-20' }) on!: string;
}

/** Declared for OpenAPI. The wire shape lives on `OfficeGameService`'s `OfficeGameView`. */
export class OfficeGameDto implements OfficeGameView {
  @ApiProperty({ example: 2026 }) year!: number;
  @ApiProperty({ description: 'The intro was taken this year.' }) started!: boolean;
  @ApiProperty({ example: 120, description: 'Boost Coin to spend: the year’s points, less spent and lost, plus bonuses.' }) coins!: number;
  @ApiProperty({ example: 320, description: 'The year’s points; the game never lowers them.' }) points!: number;
  @ApiProperty({ example: 2, description: '0 Kios · 1 Ruko · 2 Kantor · 3 Kantor Cabang · 4 Kantor Pusat.' }) stage!: number;
  @ApiProperty({ example: 2, description: 'The highest stage reached this year.' }) best!: number;
  @ApiProperty({ example: 30, description: 'Coins laid toward the next stage.' }) built!: number;
  @ApiProperty({ type: Number, nullable: true, example: 100, description: 'Coins to build the next stage; `null` once finished.' }) cost!: number | null;
  @ApiProperty({ example: 5, description: 'Coins one *Bangun* lays.' }) step!: number;
  @ApiProperty({ enum: ['clean', 'dusty', 'dirty', 'broken'], description: '*Bersih* · *Berdebu* · *Kotor* · *Perlu perbaikan*.' }) condition!: OfficeCondition;
  @ApiProperty({ example: 0, description: 'Full days without a log.' }) idleDays!: number;
  @ApiProperty({ type: Number, nullable: true, example: null, description: 'Days left before the office drops a stage; only while it needs repair.' }) daysToDrop!: number | null;
  @ApiProperty({ type: OfficeDropDto, nullable: true }) dropped!: OfficeDropDto | null;
  @ApiProperty({ enum: OFFICE_DECO_CODES, isArray: true, example: ['papan', 'taman'] }) owned!: OfficeDeco[];
  @ApiProperty({ type: [OfficeStageDto] }) stages!: OfficeStageDto[];
  @ApiProperty({ type: [OfficeDecoDto] }) decos!: OfficeDecoDto[];
  @ApiProperty({ example: 10, description: 'The opening gift.' }) starter!: number;
  @ApiProperty({ example: 5, description: 'The come-back bonus after ≥ 7 days away, once a month.' }) returnBonus!: number;
}

export class OfficeTapDto extends OfficeGameDto implements OfficeTapView {
  @ApiProperty({ example: 5, description: 'Coins *Bangun* laid; 0 for the other taps.' }) used!: number;
  @ApiProperty({ description: 'The tap finished a stage.' }) leveledUp!: boolean;
}
