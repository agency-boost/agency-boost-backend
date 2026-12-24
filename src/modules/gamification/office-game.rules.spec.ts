import {
  NEW_OFFICE, build, buy, coinsOf, conditionOf, idleDays, settleUpkeep, start, type OfficeState,
} from './office-game.rules';

const started = (over: Partial<OfficeState> = {}): OfficeState => ({ ...(start(NEW_OFFICE, '2026-12-01') as OfficeState), ...over });

describe('office game rules', () => {
  it('starts once with the +10 opening gift', () => {
    const s = start(NEW_OFFICE, '2026-12-01') as OfficeState;
    expect(s.bonus).toBe(10);
    expect(s.startedOn).toBe('2026-12-01');
    expect(coinsOf(0, s)).toBe(10);
    expect(start(s, '2026-12-02')).toBe('started');
  });

  it('coins are points less spent and lost plus bonus, never below zero', () => {
    expect(coinsOf(100, started({ spent: 30, lost: 5 }))).toBe(75);
    expect(coinsOf(0, started({ spent: 30 }))).toBe(0);
  });

  it('builds five coins a tap and moves up when the stage is full', () => {
    const first = build(0, started(), 0);
    if (typeof first === 'string') throw new Error(first);
    expect(first).toMatchObject({ used: 5, leveledUp: false });
    const second = build(0, first.state, 0);
    if (typeof second === 'string') throw new Error(second);
    expect(second.leveledUp).toBe(true);
    expect(second.state).toMatchObject({ stage: 1, best: 1, built: 0, spent: 10 });
    expect(build(0, second.state, 0)).toBe('noCoins');
  });

  it('uses the coins left when fewer than five, and refuses a broken or finished office', () => {
    const tap = build(3, started({ bonus: 0, stage: 1, best: 1 }), 0);
    if (typeof tap === 'string') throw new Error(tap);
    expect(tap.used).toBe(3);
    expect(build(100, started(), 7)).toBe('broken');
    expect(build(100, started({ stage: 4, best: 4 }), 0)).toBe('finished');
    expect(build(100, NEW_OFFICE, 0)).toBe('notStarted');
  });

  it('buys a decoration once, after its stage, with enough coins', () => {
    expect(buy(100, started({ best: 0 }), 0, 'papan')).toBe('tooEarly');
    const s = buy(100, started({ stage: 1, best: 1 }), 0, 'papan');
    if (typeof s === 'string') throw new Error(s);
    expect(s.owned).toEqual(['papan']);
    expect(s.spent).toBe(5);
    expect(buy(100, s, 0, 'papan')).toBe('owned');
    expect(buy(0, started({ stage: 3, best: 3, bonus: 0 }), 0, 'gerbang')).toBe('noCoins');
  });

  it('counts idle days from the last log and names the condition', () => {
    const s = started();
    expect(idleDays(s, '2026-12-10', '2026-12-10')).toBe(0);
    expect(idleDays(s, '2026-12-10', '2026-12-11')).toBe(0);
    expect(idleDays(s, '2026-12-10', '2026-12-12')).toBe(1);
    expect(idleDays(s, null, '2026-12-05')).toBe(3);
    expect([0, 1, 3, 7].map(conditionOf)).toEqual(['clean', 'dusty', 'dirty', 'broken']);
  });

  it('charges 1 coin a day from the third idle day, once', () => {
    const s = started({ bonus: 50 });
    // Last log 1 Dec; days 2 and 3 are free, 4 to 9 cost (today 10 Dec, idle 8).
    const after = settleUpkeep(0, s, ['2026-12-01'], '2026-12-10');
    expect(after.lost).toBe(6);
    expect(after.chargedThrough).toBe('2026-12-09');
    expect(settleUpkeep(0, after, ['2026-12-01'], '2026-12-10').lost).toBe(6);
  });

  it('takes from the coins laid once the coins are gone', () => {
    const s = started({ bonus: 0, built: 4, stage: 1 });
    const after = settleUpkeep(0, s, [], '2026-12-10');
    expect(after.lost).toBe(0);
    expect(after.built).toBe(0);
  });

  it('drops one stage on the 30th idle day and keeps half its coins', () => {
    const s = started({ bonus: 0, stage: 3, best: 3, built: 40 });
    const after = settleUpkeep(0, s, ['2026-12-01'], '2027-01-01');
    expect(after.stage).toBe(2);
    expect(after.best).toBe(3);
    expect(after.built).toBe(125);
    expect(after.dropped).toEqual({ from: 3, on: '2026-12-31' });
  });

  it('pays +5 for coming back after 7 days away, once a month, and clears the drop notice', () => {
    const s = started({ dropped: { from: 2, on: '2026-12-05' } });
    const back = settleUpkeep(0, s, ['2026-12-01', '2026-12-10'], '2026-12-10');
    expect(back.bonus).toBe(15);
    expect(back.bonusFor).toBe('2026-12-10');
    // The days away were charged even though the game was not opened: 4 to 9 Dec.
    expect(back.lost).toBe(6);
    expect(back.dropped).toBeNull();
    expect(settleUpkeep(0, back, ['2026-12-01', '2026-12-10'], '2026-12-11').bonus).toBe(15);
    expect(settleUpkeep(0, back, ['2026-12-01', '2026-12-10', '2026-12-20'], '2026-12-20').bonus).toBe(15);
  });

  it('still pays the come-back bonus when a second log comes before the game is opened', () => {
    // Away 1–11 Dec, back on the 12th and again on the 13th, the game opened only on the 14th.
    const s = settleUpkeep(0, started(), ['2026-12-12', '2026-12-13'], '2026-12-14');
    expect(s.bonus).toBe(15);
    expect(s.bonusFor).toBe('2026-12-12');
    // Read again: paid once.
    expect(settleUpkeep(0, s, ['2026-12-12', '2026-12-13'], '2026-12-15').bonus).toBe(15);
  });

  it('charges nothing before the game starts', () => {
    expect(settleUpkeep(0, NEW_OFFICE, [], '2026-12-10')).toBe(NEW_OFFICE);
  });
});
