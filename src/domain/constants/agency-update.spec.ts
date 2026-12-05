import { AGENCY_UPDATE, ASSET_LIMITS, TANYA_BOOST, TANYA_BOOST_KINDS } from '@/domain/constants';

describe('AGENCY_UPDATE and TANYA_BOOST — the numbers of Phase 19.40 (ADR-0299; metrics §B.54)', () => {
  it('P19.40-T1 AC-2 a post is Baru, and the newest one stands on Home, for seven days after posting (R9)', () => {
    expect(AGENCY_UPDATE.NEW_FOR_DAYS).toBe(7);
  });

  it('P19.40-T1 AC-1 a post is a title of at most 120 characters and exactly one PDF, under every upload’s 25 MB', () => {
    expect(AGENCY_UPDATE.TITLE_MAX_LENGTH).toBe(120);
    expect(AGENCY_UPDATE.MIME_TYPES).toEqual(['application/pdf']);
    expect(ASSET_LIMITS.MAX_BYTES).toBe(25 * 1024 * 1024);
    expect(AGENCY_UPDATE.UPLOAD_FOLDER).toBe('agency-updates');
    expect(AGENCY_UPDATE.LIST_LIMIT).toBe(100);
  });

  it('P19.40-T3 AC-2 Tanya Boost takes a question of at most 300 characters, thirty per ten minutes per account', () => {
    expect(TANYA_BOOST.QUESTION_MAX_LENGTH).toBe(300);
    expect(TANYA_BOOST.ASKS_PER_WINDOW).toBe(30);
    expect(TANYA_BOOST.WINDOW_SECONDS).toBe(600);
  });

  it('P19.40-T3 AC-2 an answer is short: eight names, eight products, three modules, three suggestions', () => {
    expect(TANYA_BOOST.TEAM_NAMES_SHOWN).toBe(8);
    expect(TANYA_BOOST.PRODUCTS_SHOWN).toBe(8);
    expect(TANYA_BOOST.TRAINING_SHOWN).toBe(3);
    expect(TANYA_BOOST.SUGGESTIONS).toBe(3);
  });

  it('P19.40-T3 AC-2 a how-to entry answers only when half its words are in the question — never the nearest guess', () => {
    expect(TANYA_BOOST.MATCH_THRESHOLD).toBe(0.5);
  });

  it('names every kind of answer the chat draws', () => {
    expect(TANYA_BOOST_KINDS).toEqual([
      'howto', 'product', 'premium', 'training', 'numbers', 'team', 'ask_missing', 'refusal', 'out_of_scope',
    ]);
  });
});
