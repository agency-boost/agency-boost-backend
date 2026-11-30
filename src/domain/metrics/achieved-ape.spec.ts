import { achievedApe, monthAchievedApe, yearAchievedApe } from './achieved-ape';

const JT = 1_000_000 * 100;

describe('ACHIEVED_APE — one achieved number (P19.33-T1; R3, UI-225; ADR-0292 §1)', () => {
  it('P19.33-T1 AC-1 not uploaded: the member\'s own number, *Angka Anda*', () => {
    expect(achievedApe({ uploadedMinor: null, own: { minor: 450 * JT, inForce: true } }))
      .toEqual({ minor: 450 * JT, source: 'own', uploaded: false, edited: false });
  });

  it('P19.33-T1 AC-2 not uploaded and nothing typed: Rp 0, never null (*Rp 0 / 120 Jt*)', () => {
    expect(achievedApe({ uploadedMinor: null, own: null }))
      .toEqual({ minor: 0, source: 'own', uploaded: false, edited: false });
  });

  it('P19.33-T1 AC-1 uploaded: the uploaded production, *Diunggah*', () => {
    expect(achievedApe({ uploadedMinor: 50 * JT, own: null }))
      .toEqual({ minor: 50 * JT, source: 'uploaded', uploaded: true, edited: false });
    // A typed figure the period's rule does not put in force (an upload written after it) is not the number.
    expect(achievedApe({ uploadedMinor: 50 * JT, own: { minor: 500 * JT, inForce: false } }).minor).toBe(50 * JT);
  });

  it('P19.33-T1 AC-1 uploaded but changed by the member: their number, *Angka Anda* with *Diubah oleh Anda*', () => {
    expect(achievedApe({ uploadedMinor: 50 * JT, own: { minor: 500 * JT, inForce: true } }))
      .toEqual({ minor: 500 * JT, source: 'own', uploaded: true, edited: true });
  });

  it('P19.33-T1 AC-1 never negative', () => {
    expect(achievedApe({ uploadedMinor: null, own: { minor: -5, inForce: true } }).minor).toBe(0);
  });

  it('P19.33-T1 AC-1 the year reads a plan as GoalService answers it', () => {
    expect(yearAchievedApe({ achieved: { minor: 0, provenance: 'self_reported' }, official: null }))
      .toEqual({ minor: 0, source: 'own', uploaded: false, edited: false });
    expect(yearAchievedApe({ achieved: { minor: 50 * JT, provenance: 'imported' }, official: { minor: 50 * JT } }))
      .toEqual({ minor: 50 * JT, source: 'uploaded', uploaded: true, edited: false });
    expect(yearAchievedApe({ achieved: { minor: 500 * JT, provenance: 'self_reported' }, official: { minor: 50 * JT } }))
      .toEqual({ minor: 500 * JT, source: 'own', uploaded: true, edited: true });
    expect(yearAchievedApe({ achieved: { minor: 60 * JT, provenance: 'corrected' }, official: { minor: 60 * JT } }).source)
      .toBe('uploaded');
  });
});

describe('a month\'s ACHIEVED_APE (P19.33-T1; ADR-0240 §3 kept)', () => {
  it('P19.33-T1 AC-1 the month: the member\'s figure over the upload whenever there is one, else the upload, else 0', () => {
    expect(monthAchievedApe({ uploadedMinor: 50 * JT, manualMinor: 60 * JT }))
      .toEqual({ minor: 60 * JT, source: 'own', uploaded: true, edited: true });
    expect(monthAchievedApe({ uploadedMinor: 50 * JT, manualMinor: null }))
      .toEqual({ minor: 50 * JT, source: 'uploaded', uploaded: true, edited: false });
    expect(monthAchievedApe({ uploadedMinor: null, manualMinor: 20 * JT }))
      .toEqual({ minor: 20 * JT, source: 'own', uploaded: false, edited: false });
    expect(monthAchievedApe({ uploadedMinor: null, manualMinor: null }))
      .toEqual({ minor: 0, source: 'own', uploaded: false, edited: false });
  });
});
