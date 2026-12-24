import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LeaderboardQueryDto } from './gamification.dto';

/** `?on=` is a real calendar day or a 400 (the review of 23 December 2026): never a 500, never a guess. */
describe('LeaderboardQueryDto.on', () => {
  const errors = async (on: string) => (await validate(plainToInstance(LeaderboardQueryDto, { on }))).length;

  it('takes a real day', async () => {
    expect(await errors('2026-02-28')).toBe(0);
    expect(await errors('2028-02-29')).toBe(0);
  });

  it('refuses a day that does not exist, or the wrong shape', async () => {
    expect(await errors('2026-02-30')).toBeGreaterThan(0);
    expect(await errors('2026-13-45')).toBeGreaterThan(0);
    expect(await errors('2026-2-3')).toBeGreaterThan(0);
  });
});
