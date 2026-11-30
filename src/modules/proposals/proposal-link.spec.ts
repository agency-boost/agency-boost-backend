import { ProposalLinkSigner, proposalLinkUrl } from './proposal-link';

const SECRET = 'a-secret-of-at-least-thirty-two-characters!';
const KPM = '66f0000000000000000000a1';
const PROPOSAL = '66f0000000000000000000b2';
const NOW = new Date('2026-11-29T03:00:00Z');
const DONE = new Date('2026-11-29T02:59:59.123Z');

/**
 * **The short link *Kirim* puts in a WhatsApp message** (P19.38-T3 AC-2; ADR-0297 §7; OD-562): signed, short, alive 30
 * days, naming the office, the proposal and the moment it was finished — and nothing a stranger can alter.
 */
describe('P19.38 proposal-link', () => {
  const signer = new ProposalLinkSigner(SECRET);

  it('P19.38-T3 AC-2 signs a short token that opens to the same claims', () => {
    const { token, expiresAt } = signer.sign({ kpmId: KPM, proposalId: PROPOSAL, doneAt: DONE }, NOW);
    expect(token).toMatch(/^[A-Za-z0-9_-]{68}$/);
    expect(expiresAt.toISOString()).toBe('2026-12-29T03:00:00.000Z');
    expect(signer.open(token, NOW)).toEqual({ kpmId: KPM, proposalId: PROPOSAL, doneAtMs: DONE.getTime(), expiresAt: expiresAt.getTime() / 1000 });
    expect(proposalLinkUrl('https://agencyboost.id/', token)).toBe(`https://agencyboost.id/p/${token}`);
  });

  it('P19.38-T3 AC-2 refuses an altered, foreign, malformed or expired link', () => {
    const { token } = signer.sign({ kpmId: KPM, proposalId: PROPOSAL, doneAt: DONE }, NOW);
    const flipped = token.slice(0, 10) + (token[10] === 'A' ? 'B' : 'A') + token.slice(11);
    expect(signer.open(flipped, NOW)).toBeNull();
    expect(new ProposalLinkSigner(`${SECRET}-other`).open(token, NOW)).toBeNull();
    expect(signer.open('short', NOW)).toBeNull();
    expect(signer.open(`${token}xx`, NOW)).toBeNull();
    expect(signer.open(token, new Date('2026-12-29T03:00:00Z'))).toBeNull();
    expect(signer.open(token, new Date('2026-12-29T02:59:59Z'))).not.toBeNull();
  });

  it('P19.38-T3 AC-2 will not sign without a real secret or with ids that are not ids', () => {
    expect(() => new ProposalLinkSigner('short')).toThrow();
    expect(() => signer.sign({ kpmId: 'kpm', proposalId: PROPOSAL, doneAt: DONE }, NOW)).toThrow();
  });
});
