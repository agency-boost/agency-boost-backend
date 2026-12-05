import { ApiProperty } from '@nestjs/swagger';

/** **One post on the list** (P19.40-T1 AC-2; R9): the title and *Baru* — no author, role or date. */
export class AgencyUpdateRowDto {
  @ApiProperty({ type: String })
  updateId!: string;

  @ApiProperty({ type: String, example: 'Kontes Q4 · Trip Bali' })
  title!: string;

  @ApiProperty({ type: Boolean, description: 'Posted less than seven office days ago: the *Baru* pill.' })
  isNew!: boolean;

  @ApiProperty({ type: Boolean, description: 'The reader’s own post, while they may post: ⋯ *Ganti judul atau PDF*.' })
  canEdit!: boolean;

  @ApiProperty({ type: Boolean, description: 'Their own post, or any for the Owner and an Admin: ⋯ *Hapus*.' })
  canDelete!: boolean;
}

export class AgencyUpdateFileDto {
  @ApiProperty({ type: String, example: 'Kontes-Q4.pdf' })
  name!: string;

  @ApiProperty({ type: Number, example: 1258291, description: 'As storage reported it.' })
  bytes!: number;
}

/** **One post opened** (the viewer): the row, its file, and the office day it was posted. */
export class AgencyUpdateViewDto extends AgencyUpdateRowDto {
  @ApiProperty({ type: AgencyUpdateFileDto })
  file!: AgencyUpdateFileDto;

  @ApiProperty({ type: String, example: '2026-11-24', description: 'The office day it was posted (Asia/Jakarta).' })
  postedOn!: string;
}

/** What *Kirim* answers: the post, and how many people N4 went to. */
export class AgencyUpdatePostedDto extends AgencyUpdateViewDto {
  @ApiProperty({ type: Number, example: 29, description: '*Terkirim ke n orang*: everybody active but the author.' })
  recipientCount!: number;
}

export class AgencyUpdateLatestItemDto {
  @ApiProperty({ type: String })
  updateId!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: String, example: '2026-11-24' })
  postedOn!: string;
}

/** **Home's card** (R9): the newest post while it is new, or `null`. */
export class AgencyUpdateLatestDto {
  @ApiProperty({ type: AgencyUpdateLatestItemDto, nullable: true })
  update!: AgencyUpdateLatestItemDto | null;
}

/** *"Ke seluruh BSD City · 29 orang"* (R9): the KPM's name — never its code — and how many it reaches. */
export class AgencyUpdateAudienceDto {
  @ApiProperty({ type: String, example: 'BSD City' })
  kpmName!: string;

  @ApiProperty({ type: Number, example: 29 })
  recipients!: number;
}

export class AgencyUpdateDeletedDto {
  @ApiProperty({ type: String })
  updateId!: string;
}
