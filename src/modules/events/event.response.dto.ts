import { ApiProperty } from '@nestjs/swagger';
import {
  EVENT_ATTENDANCE_STATUSES, EVENT_AUDIENCE_SCOPES, EVENT_ISSUERS, EVENT_PHASES,
} from '@/domain/constants';
import { EventAudienceDto } from './event.dto';

export class EventTypeDto {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String })
  code!: string;

  @ApiProperty({ type: String })
  label!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ type: String, nullable: true })
  emoji!: string | null;

  @ApiProperty({ type: String, nullable: true })
  color!: string | null;

  @ApiProperty({ type: Number })
  displayOrder!: number;

  @ApiProperty({ enum: ['active', 'archived'] })
  status!: string;

  @ApiProperty({ type: Number, description: 'How many events name it — what *Archive* affects.' })
  events!: number;
}

export class EventDto {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String })
  code!: string;

  @ApiProperty({ type: String })
  typeCode!: string;

  @ApiProperty({ type: String })
  title!: string;

  @ApiProperty({ type: String })
  blurb!: string;

  @ApiProperty({ type: String })
  description!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  startsAt!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  endsAt!: string;

  @ApiProperty({
    type: String,
    example: '2026-09-18',
    description: 'The calendar day in the **office’s** timezone, so no browser re-derives it in its own.',
  })
  startsOn!: string;

  @ApiProperty({ type: String })
  location!: string;

  @ApiProperty({ type: String, nullable: true })
  locationUrl!: string | null;

  @ApiProperty({ type: EventAudienceDto })
  audience!: EventAudienceDto;

  @ApiProperty({
    enum: EVENT_PHASES,
    description: 'Derived on every read from the instants, never stored.',
  })
  phase!: string;

  @ApiProperty({ enum: ['active', 'archived'] })
  status!: string;

  @ApiProperty({ type: Number })
  version!: number;
}

// ---------------------------------------------------------------- Phase 18.2 (P18.2-T5, P18.2-T6)

export class NpsConstantsDto {
  @ApiProperty({ type: Number, example: 0 }) scaleMin!: number;
  @ApiProperty({ type: Number, example: 10 }) scaleMax!: number;
  @ApiProperty({ type: Number, example: 9, description: 'A promoter scores at least this.' }) promoterMin!: number;
  @ApiProperty({ type: Number, example: 6, description: 'A detractor scores at most this.' }) detractorMax!: number;
}

export class GuestEventTypeDto {
  @ApiProperty({ type: String }) code!: string;
  @ApiProperty({ type: String }) label!: string;
  @ApiProperty({ type: String, nullable: true }) emoji!: string | null;
  @ApiProperty({ type: String, nullable: true }) color!: string | null;
}

export class GuestEventAudienceDto {
  @ApiProperty({ enum: EVENT_ISSUERS }) issuer!: string;
  @ApiProperty({ enum: EVENT_AUDIENCE_SCOPES }) scope!: string;
}

export class MyEventFeedbackDto {
  @ApiProperty({ type: Number }) score!: number;
  @ApiProperty({ type: String }) why!: string;
  @ApiProperty({ type: String }) improve!: string;
  @ApiProperty({ type: String, format: 'date-time' }) submittedAt!: string;
}

export class MyEventPartDto {
  @ApiProperty({ enum: ['going', 'cancelled'], nullable: true }) rsvp!: string | null;
  @ApiProperty({
    type: String, nullable: true, description: '*Tidak ikut*’s reason as the member gave it (ADR-0281 §2); `null` with none or while not cancelled.',
  }) declineReason!: string | null;
  @ApiProperty({ type: Boolean, description: '*"I actually attended this event"* pressed. Never attendance.' }) claimed!: boolean;
  @ApiProperty({ type: MyEventFeedbackDto, nullable: true }) feedback!: MyEventFeedbackDto | null;
  @ApiProperty({
    type: String, nullable: true, format: 'date-time',
    description: 'When the reader was checked in (ADR-0293 §3): by the QR or by a steward. `null` while not.',
  }) checkedInAt!: string | null;
}

/** When the event takes check-ins (P19.34-T2 AC-3; ADR-0293 §2): from 15 minutes before its start to its end. */
export class GuestEventCheckInDto {
  @ApiProperty({ type: String, format: 'date-time', description: '`OPENS_BEFORE_MINUTES` (15) before the start.' }) opensAt!: string;
  @ApiProperty({ type: Boolean, description: 'Open now: the code is shown and scanned, the Home card drawn.' }) open!: boolean;
}

/** One event as a member of its audience reads it: never the invitee list, never a confirmation. */
export class GuestEventDto {
  @ApiProperty({ type: String }) id!: string;
  @ApiProperty({ type: String }) code!: string;
  @ApiProperty({ type: String }) title!: string;
  @ApiProperty({ type: String }) blurb!: string;
  @ApiProperty({ type: String }) description!: string;
  @ApiProperty({ type: GuestEventTypeDto }) type!: GuestEventTypeDto;
  @ApiProperty({ type: GuestEventAudienceDto }) audience!: GuestEventAudienceDto;
  @ApiProperty({ type: String, format: 'date-time' }) startsAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) endsAt!: string;
  @ApiProperty({ type: String, example: '2026-10-15', description: 'The day it starts, in the office’s zone.' }) startsOn!: string;
  @ApiProperty({ type: String, example: '14:00', description: '`HH:mm` (24-hour), in the office’s zone.' }) startTime!: string;
  @ApiProperty({ type: String }) location!: string;
  @ApiProperty({ type: String, nullable: true }) locationUrl!: string | null;
  @ApiProperty({ enum: EVENT_PHASES }) phase!: string;
  @ApiProperty({ type: Boolean, description: '`now >= endsAt`: RSVP closed; the claim and the feedback open.' }) ended!: boolean;
  @ApiProperty({ type: MyEventPartDto }) me!: MyEventPartDto;
  @ApiProperty({ type: GuestEventCheckInDto }) checkIn!: GuestEventCheckInDto;
}

export class GuestEventLimitsDto {
  @ApiProperty({ type: Number, example: 1000 }) feedbackTextMax!: number;
  @ApiProperty({ type: NpsConstantsDto }) nps!: NpsConstantsDto;
}

export class GuestEventCanDto {
  @ApiProperty({ type: Boolean }) rsvp!: boolean;
  @ApiProperty({ type: Boolean }) cancelRsvp!: boolean;
  @ApiProperty({ type: Boolean }) claim!: boolean;
  @ApiProperty({ type: Boolean }) feedback!: boolean;
  @ApiProperty({ type: Boolean, description: '*Scan QR check-in* (`event:check_in`).' }) checkIn!: boolean;
  @ApiProperty({
    type: Boolean, description: '*Tampilkan QR check-in* — the KPM Owner and the KPM Admins only (`event_check_in:show`).',
  }) showCheckIn!: boolean;
  @ApiProperty({ type: Boolean, description: '*Daftar hadir* and *Check-in manual* (`event_attendance:confirm`).' }) attendanceList!: boolean;
}

export class GuestEventListDto {
  @ApiProperty({ type: GuestEventDto, isArray: true }) events!: GuestEventDto[];
  @ApiProperty({ type: String, description: 'For *"{company} Event"*.' }) companyName!: string;
  @ApiProperty({ type: String, example: 'Asia/Jakarta' }) timezone!: string;
  @ApiProperty({ type: GuestEventLimitsDto }) limits!: GuestEventLimitsDto;
  @ApiProperty({ type: GuestEventCanDto, description: 'False in a read-only support session: draw no write control.' })
  can!: GuestEventCanDto;
}

export class EventInviteeDto {
  @ApiProperty({ type: String }) membershipId!: string;
  @ApiProperty({ type: String }) name!: string;
  @ApiProperty({ type: String }) orgLevelCode!: string;
  @ApiProperty({ type: String }) rung!: string;
  @ApiProperty({ type: Boolean, description: 'Leads somebody now (the graph): *Chosen leaders* lists only these.' }) leads!: boolean;
}

export class EventInviteeListDto {
  @ApiProperty({ type: EventInviteeDto, isArray: true }) people!: EventInviteeDto[];
}

export class RollCallRowDto {
  @ApiProperty({ type: String }) membershipId!: string;
  @ApiProperty({ type: String }) name!: string;
  @ApiProperty({ type: String }) orgLevelCode!: string;
  @ApiProperty({ type: String }) rung!: string;
  @ApiProperty({ enum: ['rsvp', 'claimed'], nullable: true, description: '*RSVP’d* / *Said they came* / —.' }) said!: string | null;
  @ApiProperty({ type: Boolean, nullable: true, description: 'The confirmation: attended, marked absent, or not yet.' }) attended!: boolean | null;
  @ApiProperty({ enum: EVENT_ATTENDANCE_STATUSES }) status!: string;
  @ApiProperty({ type: Boolean, description: 'The caller’s own row: nobody confirms their own.' }) self!: boolean;
  @ApiProperty({ type: String, nullable: true }) confirmedBy!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) confirmedAt!: string | null;
  @ApiProperty({ type: Boolean }) gaveFeedback!: boolean;
  @ApiProperty({ enum: ['going', 'cancelled'], nullable: true, description: 'The answer to the invitation.' })
  rsvp!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time', description: 'The check-in (ADR-0293 §3); `null` while not.' })
  checkedInAt!: string | null;
  @ApiProperty({ enum: ['qr', 'manual'], nullable: true }) checkInMethod!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'The steward’s name, for a manual check-in.' }) checkedInBy!: string | null;
}

export class RollCallCountsDto {
  @ApiProperty({ type: Number }) audience!: number;
  @ApiProperty({ type: Number }) attended!: number;
  @ApiProperty({ type: Number }) noShow!: number;
  @ApiProperty({ type: Number }) unconfirmed!: number;
  @ApiProperty({ type: Number }) registered!: number;
  @ApiProperty({ type: Number }) notRegistered!: number;
}

export class RollCallCanDto {
  @ApiProperty({ type: Boolean, description: 'Holds the confirm, is not read-only, and the event has ended.' }) confirm!: boolean;
  @ApiProperty({ type: Boolean, description: '*Check-in manual*: holds the confirm and check-in has opened.' })
  checkIn!: boolean;
}

export class RollCallDto {
  @ApiProperty({ type: String }) eventId!: string;
  @ApiProperty({ type: String }) title!: string;
  @ApiProperty({ enum: EVENT_PHASES }) phase!: string;
  @ApiProperty({ type: Boolean }) ended!: boolean;
  @ApiProperty({ type: String }) startsOn!: string;
  @ApiProperty({ type: RollCallRowDto, isArray: true }) people!: RollCallRowDto[];
  @ApiProperty({ type: RollCallCountsDto }) counts!: RollCallCountsDto;
  @ApiProperty({
    type: Number, nullable: true,
    description: '`EVENT_ATTENDANCE_RATE` as a reader is shown it: a whole percent, rounded once from the counts (ADR-0174 §1) — '
      + 'never its tenth rounded again; null before the end or for nobody.',
  })
  attendanceRate!: number | null;
  @ApiProperty({ type: RollCallCanDto }) can!: RollCallCanDto;
}

export class FeedbackRowDto {
  @ApiProperty({ type: String }) membershipId!: string;
  @ApiProperty({ type: String, description: 'Shown to the Owner and the Admins (OD-151).' }) name!: string;
  @ApiProperty({ type: Number }) score!: number;
  @ApiProperty({ enum: ['promoter', 'passive', 'detractor'] }) bucket!: string;
  @ApiProperty({ type: String }) why!: string;
  @ApiProperty({ type: String }) improve!: string;
  @ApiProperty({ type: String, format: 'date-time' }) submittedAt!: string;
  @ApiProperty({ enum: ['confirmed', 'unconfirmed', 'absent'] }) attendance!: string;
  @ApiProperty({ type: Boolean, description: 'In the official NPS: the author was confirmed attended.' }) counted!: boolean;
}

export class FeedbackSummaryDto {
  @ApiProperty({ type: String }) eventId!: string;
  @ApiProperty({ type: String }) title!: string;
  @ApiProperty({ type: Number, nullable: true, description: '`EVENT_NPS` over confirmed attendees; null with none (*—*).' })
  nps!: number | null;
  @ApiProperty({ type: Number, description: 'n, the NPS’s denominator.' }) counted!: number;
  @ApiProperty({ type: Number, description: 'Every answer from the audience.' }) responses!: number;
  @ApiProperty({ type: Number, description: 'k: answers whose author nobody has confirmed yet.' }) awaitingConfirmation!: number;
  @ApiProperty({ type: Number }) promoters!: number;
  @ApiProperty({ type: Number }) passives!: number;
  @ApiProperty({ type: Number }) detractors!: number;
  @ApiProperty({ type: FeedbackRowDto, isArray: true }) rows!: FeedbackRowDto[];
  @ApiProperty({ type: NpsConstantsDto }) constants!: NpsConstantsDto;
}

/** One check-in on the live list under the QR, newest first (P19.34-T2 AC-2). */
export class CheckInPersonDto {
  @ApiProperty({ type: String }) membershipId!: string;
  @ApiProperty({ type: String }) name!: string;
  @ApiProperty({ type: String, format: 'date-time' }) checkedInAt!: string;
  @ApiProperty({ enum: ['qr', 'manual'] }) method!: string;
}

export class CheckInCountsDto {
  @ApiProperty({ type: Number, description: '*Akan hadir*: answered *Hadir* (`going`).' }) going!: number;
  @ApiProperty({ type: Number, description: '*Sudah check-in*.' }) checkedIn!: number;
}

/** *Tampilkan QR check-in* (P19.34-T2 AC-1, AC-2; ADR-0293 §2): the code now, and who has checked in. */
export class CheckInCodeDto {
  @ApiProperty({ type: String }) eventId!: string;
  @ApiProperty({ type: String }) title!: string;
  @ApiProperty({ type: String, format: 'date-time' }) startsAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) endsAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) opensAt!: string;
  @ApiProperty({ type: Boolean, description: 'Check-in is open: `code` is set.' }) open!: boolean;
  @ApiProperty({
    type: String, nullable: true,
    description: 'The signed code of this 30-second window; the screen draws it as a QR of `{origin}/events/check-in?c={code}`, '
      + 'so a phone camera opens the app on the check-in. `null` while check-in is closed.',
  }) code!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time', description: 'When this code’s window ends: read again then.' })
  expiresAt!: string | null;
  @ApiProperty({ type: Number, example: 30 }) rotateSeconds!: number;
  @ApiProperty({ type: CheckInPersonDto, isArray: true }) checkIns!: CheckInPersonDto[];
  @ApiProperty({ type: CheckInCountsDto }) counts!: CheckInCountsDto;
}

/** A scan's answer (P19.34-T2): the check-in, what it added to Activity, and the points once Phase 19.35 gives them. */
export class CheckInResultDto {
  @ApiProperty({ type: String }) eventId!: string;
  @ApiProperty({ type: String }) title!: string;
  @ApiProperty({ type: String, format: 'date-time' }) checkedInAt!: string;
  @ApiProperty({ enum: ['qr', 'manual'] }) method!: string;
  @ApiProperty({ type: Boolean, description: 'Checked in before: this scan changed nothing.' }) already!: boolean;
  @ApiProperty({
    type: String, nullable: true, description: 'The Activity row the check-in added one to, as the reader’s Log Activity names it.',
  }) activity!: string | null;
  @ApiProperty({
    type: Number, nullable: true,
    description: 'The points the check-in earned (+5, R5); `null` for a scan that changed nothing. The toast says *+{n} poin*.',
  }) points!: number | null;
}

/** The Home card (P19.34-T2 AC-3): the event whose check-in is open now for the reader, or none. */
export class OpenCheckInEventDto {
  @ApiProperty({ type: String }) eventId!: string;
  @ApiProperty({ type: String }) title!: string;
  @ApiProperty({ type: String }) location!: string;
  @ApiProperty({ type: String, format: 'date-time' }) startsAt!: string;
  @ApiProperty({ type: String, format: 'date-time' }) endsAt!: string;
  @ApiProperty({ type: String, example: '2026-11-26' }) startsOn!: string;
  @ApiProperty({ type: String, example: '09:00', description: '`HH:mm` in the office’s zone.' }) startTime!: string;
  @ApiProperty({ type: String, example: '13:00' }) endTime!: string;
  @ApiProperty({ enum: ['show', 'scan'], description: '`show`: *Tampilkan QR* (the Owner, an Admin); `scan`: *Scan QR*.' })
  role!: string;
}

export class OpenCheckInDto {
  @ApiProperty({ type: OpenCheckInEventDto, nullable: true }) event!: OpenCheckInEventDto | null;
}
