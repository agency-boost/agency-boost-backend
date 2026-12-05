import { canonical, insuredFacts, plain, squeezed, wordsOf } from './boost-text';

describe('P19.40-T3 AC-2 how Boost reads a question (ADR-0299 §5)', () => {
  it('lower-cases, drops punctuation and keeps a decimal’s mark between digits', () => {
    expect(plain('Usia masuk PRUCinta??')).toBe('usia masuk prucinta');
    expect(plain('UP 1,5 M — ok!')).toBe('up 1,5 m ok');
  });

  it('reads the ways people type the same word as one word', () => {
    expect(canonical('gimana')).toBe('cara');
    expect(canonical('brp')).toBe('berapa');
    expect(canonical('prospek')).toBe('leads');
    expect(canonical('aktifitas')).toBe('aktivitas');
    expect(canonical('closingnya')).toBe('closing');
    expect(canonical('caranya')).toBe('cara');
  });

  it('keeps a submission apart from a closing: one is logged, the other is the office’s upload (walk 19.41, finding 1)', () => {
    expect(canonical('submission')).toBe('submission');
    expect(canonical('submit')).toBe('submission');
    expect(canonical('polis')).toBe('closing');
    expect(canonical('submission')).not.toBe(canonical('closing'));
  });

  it('joins a period’s two words, and leaves the stop words out', () => {
    expect([...wordsOf('Closing saya bulan ini?')].sort()).toEqual(['bulanini', 'closing', 'saya']);
    expect(wordsOf('Siapa di tim yang belum lapor?').has('belumlapor')).toBe(true);
    expect(wordsOf('aktivitas hari ini').has('hariini')).toBe(true);
    expect(wordsOf('gimana caranya bikin proposal ya').has('proposal')).toBe(true);
  });

  it('squeezes a product’s name to letters and digits, so pru cinta is PRUCinta', () => {
    expect(squeezed('pru cinta')).toBe(squeezed('PRUCinta'));
    expect(squeezed('PRUWell Medical')).toBe('pruwellmedical');
  });

  describe('the insured, as a question gives them — never guessed', () => {
    it('reads age, gender, UP in juta and a Cara bayar', () => {
      expect(insuredFacts('premi PRUCinta pria 36 tahun UP 250 juta bulanan')).toEqual({
        age: 36, gender: 'male', smoker: null, upMinor: 250_000_000 * 100, frequency: 'monthly',
      });
    });

    it('reads umur n, a woman, UP in miliar with a decimal comma, and a smoker', () => {
      expect(insuredFacts('wanita umur 42 up 1,5 M perokok tahunan')).toEqual({
        age: 42, gender: 'female', smoker: true, upMinor: 1_500_000_000 * 100, frequency: 'annual',
      });
    });

    it('reads 30th, laki-laki, 500jt and tidak merokok', () => {
      expect(insuredFacts('laki-laki 30th 500jt tidak merokok')).toMatchObject({
        age: 30, gender: 'male', smoker: false, upMinor: 500_000_000 * 100,
      });
    });

    it('leaves out what the question does not say', () => {
      expect(insuredFacts('Usia masuk PRUCinta?')).toEqual({ age: null, gender: null, smoker: null, upMinor: null, frequency: null });
    });

    it('says nothing about gender when the question names both', () => {
      expect(insuredFacts('pria atau wanita 30 tahun').gender).toBeNull();
    });

    it('reads a UP written in full rupiah after UP', () => {
      expect(insuredFacts('premi up 500.000.000 pria 40 tahun').upMinor).toBe(500_000_000 * 100);
    });
  });
});
