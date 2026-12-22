import { leadsMgmtStatus } from './leads-managed';

const WINDOW = { from: '2026-10-22', to: '2026-11-20' };

describe('MANAGED_LEADS_RATE — a member’s Leads Mgmt (P19.19-T3 AC-2; OD-395; aktif kelola lead, 2026-12-21)', () => {
  it('a lead acted on themselves inside the 30 days, both ends included, is done', () => {
    expect(leadsMgmtStatus({ lastAct: '2026-11-20', holdsLeads: true }, WINDOW)).toBe('active');
    expect(leadsMgmtStatus({ lastAct: '2026-10-22', holdsLeads: true }, WINDOW)).toBe('active');
    // A lead they no longer hold — closed, or handed on — still shows they work their leads.
    expect(leadsMgmtStatus({ lastAct: '2026-11-01', holdsLeads: false }, WINDOW)).toBe('active');
  });

  it('the last act before the window, or a lead only somebody else touched, is not', () => {
    expect(leadsMgmtStatus({ lastAct: '2026-10-21', holdsLeads: true }, WINDOW)).toBe('inactive');
    expect(leadsMgmtStatus({ lastAct: '2026-10-21', holdsLeads: false }, WINDOW)).toBe('inactive');
    expect(leadsMgmtStatus({ lastAct: null, holdsLeads: true }, WINDOW)).toBe('inactive');
  });

  it('no lead held and none ever acted on reads no_leads', () => {
    expect(leadsMgmtStatus({ lastAct: null, holdsLeads: false }, WINDOW)).toBe('no_leads');
  });

  it('an act after the window\'s end is not counted as inside it', () => {
    expect(leadsMgmtStatus({ lastAct: '2026-11-21', holdsLeads: true }, WINDOW)).toBe('inactive');
  });
});
