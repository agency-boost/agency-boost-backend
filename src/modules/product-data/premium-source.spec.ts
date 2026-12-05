import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

/**
 * **P19.42-T1 AC-1 — one premium source, by the source** (ADR-0302 §2; README *Shared rules* (2 Dec): *"Never keep a
 * second copy of the rates or a separate formula in either flow"*). Proposal (`modules/proposals`) and the Financial
 * Needs Analysis (`modules/fna`) take every premium from the one calculation (`premium-quote.ts`, through
 * `PremiumQuoteService.quoteFor` or its `estimateFromColumns`) and **declare no rate, divisor, factor or premium formula
 * of their own**. This reads their code — the syntax tree, so a comment never counts — and fails on:
 *
 * - **a premium multiplied or divided** — `premiumMinor / 12`, `cover * monthly / column` — anything named for a premium
 *   on either side of `*` or `/`;
 * - **the monthly divisor** — anything `/ 11`;
 * - **the calculation's own parts** — its divisor and rounding (`PREMIUM_DERIVED`), a `divideBy` rule, `derivedPremium`,
 *   `scaledPremium` — named outside it.
 *
 * The frontend's flows are held to the same by `frontend/src/app/flow-gates.spec.ts` (*one premium source*).
 */
const ROOTS = ['proposals', 'fna'].map((m) => join(__dirname, '..', m));
const OWN = new Set(['PREMIUM_DERIVED', 'divideBy', 'derivedPremium', 'scaledPremium']);
/**
 * **What the scan lets stand, each with its reason** — none of them works a premium out:
 *
 * - **the total paid** over the term (*Total dibayar*, §B.34): a premium the calculation answered, times the payments a
 *   year (`PROPOSAL.PAYMENTS_PER_YEAR`) and the years — what it adds up to, never a premium of its own.
 *
 * *Since P19.44 (ADR-0304 §2):* the Financial Needs Analysis' 10% premium budget and *what a share of it buys* are gone
 * (P0-6), and their exception with them.
 */
const ALLOWED = [/\bperYear\b/];

function findings(): string[] {
  const out: string[] = [];
  for (const root of ROOTS) {
    for (const name of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
      if (!name.endsWith('.ts') || name.includes('.spec.')) continue;
      const file = join(root, name);
      const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
      const where = (n: ts.Node) => `${file.slice(file.indexOf('modules/'))}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
      const visit = (n: ts.Node) => {
        if (ts.isBinaryExpression(n) && [ts.SyntaxKind.SlashToken, ts.SyntaxKind.AsteriskToken].includes(n.operatorToken.kind)) {
          const text = n.getText(sf);
          const sides = [n.left, n.right].map((side) => side.getText(sf));
          const premium = sides.some((side) => /premi/i.test(side));
          // The monthly divisor: a number divided by 11 (`11 * gap` in a page's layout is not one).
          const eleven = n.operatorToken.kind === ts.SyntaxKind.SlashToken && n.right.getText(sf).trim() === '11';
          if ((premium || eleven) && !ALLOWED.some((ok) => ok.test(text))) out.push(`${where(n)} ${text}`);
        }
        if (ts.isIdentifier(n) && OWN.has(n.text)) out.push(`${where(n)} ${n.text}`);
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
  }
  return out;
}

describe('P19.42-T1 AC-1 one premium source: no rate, divisor, factor or premium formula in Proposal or the Financial Needs Analysis', () => {
  it('P19.42-T1 AC-1 finds none in modules/proposals and modules/fna', () => {
    expect(findings()).toEqual([]);
  });

  it('P19.42-T1 AC-1 the Financial Needs Analysis prices a santunan through the calculation’s estimate mode', () => {
    const formulas = readFileSync(join(__dirname, '..', 'fna', 'fna.formulas.ts'), 'utf8');
    expect(formulas).toMatch(/from '@\/modules\/product-data\/premium-quote'/);
    expect(formulas).toMatch(/estimateFromColumns\(/);
  });
});
