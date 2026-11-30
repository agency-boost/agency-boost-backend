import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  isPushServiceEndpoint, PUSH_ASK, PUSH_KINDS, PUSH_RULES, PUSH_SERVICE_HOSTS, PUSH_STAFF_SWITCHES, PUSH_SWITCH_OF, PUSH_SWITCHES,
  PUSH_TIMES,
} from '@/domain/constants';

describe('the push numbers of Phase 19.41 (ADR-0300; metrics §B.57; R11, R12)', () => {
  it('P19.41-T3 AC-1 twelve notifications, N1 to N12, each with the switch that turns it off', () => {
    expect(PUSH_KINDS).toEqual(['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'N9', 'N10', 'N11', 'N12']);
    for (const kind of PUSH_KINDS) expect(PUSH_SWITCHES).toContain(PUSH_SWITCH_OF[kind]);
    // N5 and N6 share *Permintaan*; every other switch turns one notification off (OD-591).
    expect(PUSH_SWITCH_OF.N5).toBe('requests');
    expect(PUSH_SWITCH_OF.N6).toBe('requests');
    expect(new Set(Object.values(PUSH_SWITCH_OF)).size).toBe(PUSH_SWITCHES.length);
  });

  it('ADR-0291 §4 a staff admin is offered the three switches of the notices they are sent: N4, N5 and N10', () => {
    expect(PUSH_STAFF_SWITCHES).toEqual(['agency_update', 'requests', 'data_upload']);
    expect([PUSH_SWITCH_OF.N4, PUSH_SWITCH_OF.N5, PUSH_SWITCH_OF.N10]).toEqual([...PUSH_STAFF_SWITCHES]);
    expect(Object.isFrozen(PUSH_STAFF_SWITCHES)).toBe(true);
  });

  it('P19.41-T3 AC-1 the times R12 approved: 07.30, 20.00, 20.30, and the 5th at 09.00', () => {
    expect(PUSH_TIMES.MORNING).toBe('07:30');
    expect(PUSH_TIMES.EVENING).toBe('20:00');
    expect(PUSH_TIMES.TEAM).toBe('20:30');
    expect(PUSH_TIMES.DATA_UPLOAD).toBe('09:00');
    expect(PUSH_RULES.DATA_UPLOAD_DAY).toBe(5);
    // The defaults this phase chose where R12 says "morning" or "on the date" (OD-594 to OD-597).
    expect(PUSH_TIMES.COACHING).toBe('08:00');
    expect(PUSH_TIMES.PREMIUM_TABLE).toBe('08:00');
    expect(PUSH_TIMES.SURVEY_REMINDER).toBe('09:00');
    expect(PUSH_TIMES.CONTEST).toBe('10:00');
  });

  it('P19.41-T3 AC-1 quiet hours 21.00–07.00, five a day with N5 and N6 not counted, N3 thirty minutes before', () => {
    expect(PUSH_RULES.QUIET_FROM).toBe('21:00');
    expect(PUSH_RULES.QUIET_UNTIL).toBe('07:00');
    expect(PUSH_RULES.DAILY_CAP).toBe(5);
    expect(PUSH_RULES.UNCOUNTED).toEqual(['N5', 'N6']);
    expect(PUSH_RULES.SCHEDULE_LEAD_MINUTES).toBe(30);
    expect(PUSH_RULES.SURVEY_REMINDER_DAYS_BEFORE).toBe(3);
  });

  it('P19.41-T3 AC-1 no scheduled notice lands in quiet hours', () => {
    const minute = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
    for (const at of Object.values(PUSH_TIMES)) {
      expect(minute(at)).toBeGreaterThanOrEqual(minute(PUSH_RULES.QUIET_UNTIL));
      expect(minute(at) + PUSH_RULES.CATCH_UP_MINUTES).toBeLessThanOrEqual(minute(PUSH_RULES.QUIET_FROM) + 30);
    }
  });

  it('P19.41-T3 AC-1 the contest countdown is never closer than 24 hours nor further than 48 apart (OD-595)', () => {
    const days = [...PUSH_RULES.CONTEST_DAYS_LEFT];
    expect(days).toEqual([7, 5, 3, 1, 0]);
    for (let i = 1; i < days.length; i += 1) {
      const gap = days[i - 1] - days[i];
      expect(gap).toBeGreaterThanOrEqual(1);
      expect(gap).toBeLessThanOrEqual(2);
    }
  });

  it('P19.41-T3 the runner: every five minutes, an hour’s catch-up, three tries, twelve hours’ TTL', () => {
    expect(PUSH_RULES.TICK_MINUTES).toBe(5);
    expect(PUSH_RULES.CATCH_UP_MINUTES).toBe(60);
    expect(PUSH_RULES.MAX_ATTEMPTS).toBe(3);
    expect(PUSH_RULES.TTL_SECONDS).toBe(43_200);
  });

  it('ADR-0300 §7 the timer runs every TICK_MINUTES, and its run stops well before the next one', () => {
    const deploy = join(__dirname, '../../../deploy/systemd');
    const timer = readFileSync(join(deploy, 'agencyboost-notify.timer'), 'utf8');
    expect(timer).toMatch(new RegExp(`^OnCalendar=\\*:0/${PUSH_RULES.TICK_MINUTES}$`, 'm'));
    const service = readFileSync(join(deploy, 'agencyboost-notify.service'), 'utf8');
    const timeout = Number(/^TimeoutStartSec=(\d+)$/m.exec(service)?.[1]);
    expect(timeout).toBeLessThan(PUSH_RULES.TICK_MINUTES * 60);
  });

  it('is frozen, so no caller can move a number at run time', () => {
    for (const constant of [PUSH_TIMES, PUSH_RULES, PUSH_ASK, PUSH_SWITCH_OF]) expect(Object.isFrozen(constant)).toBe(true);
  });

  it('P19.41-T2 AC-1 asking: seven days after Nanti saja, three times at most, the blocked card once in thirty days', () => {
    expect(PUSH_ASK).toEqual({ LATER_DAYS: 7, MAX_ASKS: 3, BLOCKED_CARD_DAYS: 30, INSTALL_LATER_DAYS: 7 });
  });

  it('ADR-0300 §4 the push services a subscription may name: Google’s, Mozilla’s, Microsoft’s and Apple’s', () => {
    expect([...PUSH_SERVICE_HOSTS]).toEqual([
      'fcm.googleapis.com',
      'android.googleapis.com',
      'push.services.mozilla.com',
      'notify.windows.com',
      'push.apple.com',
    ]);
  });

  it('ADR-0300 §4 a subscription names a browser’s push service over HTTPS, and nothing else', () => {
    for (const ok of [
      'https://fcm.googleapis.com/fcm/send/abc:def',
      'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
      'https://wns2-sg2p.notify.windows.com/w/?token=x',
      'https://web.push.apple.com/QGx',
    ]) expect(isPushServiceEndpoint(ok)).toBe(true);
    for (const refused of [
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://evil.example/fcm.googleapis.com',
      'https://fcm.googleapis.com.evil.example/x',
      'https://10.0.0.1/push',
      'https://localhost:3001/api',
      'https://user:pw@fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'not a url',
    ]) expect(isPushServiceEndpoint(refused)).toBe(false);
  });
});
