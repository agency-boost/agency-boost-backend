import { ApiProperty } from '@nestjs/swagger';
import { TUTORIALS, type TutorialCode } from '@/domain/constants/tutorials';
import type { TutorialLink, TutorialList } from './tutorial.service';

export class TutorialLinkDto implements TutorialLink {
  @ApiProperty({ enum: TUTORIALS.map((t) => t.code), example: 'coaching', description: 'Which feature the video shows.' })
  code!: TutorialCode;
  @ApiProperty({ description: 'A signed link to the MP4, valid one hour.' })
  videoUrl!: string;
  @ApiProperty({ description: 'A signed link to the poster JPEG, valid one hour.' })
  posterUrl!: string;
}

export class TutorialListDto implements TutorialList {
  @ApiProperty({ type: [TutorialLinkDto], description: 'Every tutorial video, in the order of `TUTORIALS`.' })
  items!: TutorialLinkDto[];
}
