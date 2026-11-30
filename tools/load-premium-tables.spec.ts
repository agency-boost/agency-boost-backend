import { isStaging, main } from './load-premium-tables';

/**
 * **P19.37-T2 AC-2 — the operator's loader** (OD-498): staging through the upload's own routes; production refused
 * without the client's confirmation; a question the notes do not answer stops the file and deletes its draft.
 */
describe('tools/load-premium-tables (OD-498)', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });

  it('answers its usage, and refuses production without --confirmed-by-client', async () => {
    const lines: string[] = [];
    expect(await main([], (l) => lines.push(l))).toBe(2);
    expect(await main(['--api', 'https://api.agencyboost.id', '--company', 'c1'], (l) => lines.push(l))).toBe(2);
    expect(lines.join('\n')).toContain('OD-498');
    expect(isStaging('https://api.staging.agencyboost.id')).toBe(true);
    expect(isStaging('http://localhost:4000')).toBe(true);
    expect(isStaging('https://api.agencyboost.id')).toBe(false);
  });

  it('uploads each file, applies it with its notes’ answers, and deletes a draft a question stops', async () => {
    process.env.AB_TOKEN = 'token';
    const calls: string[] = [];
    global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const path = String(url).replace('https://api.staging.test/api/v1', '');
      calls.push(`${init?.method ?? 'GET'} ${path}`);
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
      if (path.endsWith('/products')) return json({ products: [{ productId: 'p-cinta', code: 'PRUCINTA' }, { productId: 'p-pcb', code: 'PRUCRITICAL_BENEFIT_88' }] });
      if (path.includes('/products/p-cinta/premium-tables')) return json({ rateTableId: 't1', version: 3, summary: { rows: 1128, kind: 'up_options' }, samples: [], questions: [{ key: 'payTerm' }, { key: 'smokerSame' }] });
      if (path.includes('/products/p-pcb/premium-tables')) return json({ rateTableId: 't2', version: 1, summary: { rows: 120, kind: 'fixed_premium' }, samples: [], questions: [{ key: 'unknownQuestion' }] });
      return json({});
    }) as never;
    const lines: string[] = [];
    const code = await main(['--api', 'https://api.staging.test', '--company', 'c1', '--only', 'prucinta.csv,pcb88.csv'], (l) => lines.push(l));
    expect(code).toBe(1);
    expect(calls).toEqual([
      'GET /product-data/companies/c1/products',
      'POST /product-data/companies/c1/products/p-cinta/premium-tables',
      'POST /product-data/companies/c1/premium-tables/t1/apply',
      'POST /product-data/companies/c1/products/p-pcb/premium-tables',
      'DELETE /product-data/companies/c1/rate-tables/t2',
    ]);
    expect(lines.join('\n')).toContain('NOT APPLIED');
    delete process.env.AB_TOKEN;
  });
});
