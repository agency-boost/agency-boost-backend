import { main } from './load-premium-tables';

/**
 * **P19.37-T2 AC-2, P19.42-T2 AC-3 — the operator's loader** (ADR-0302 §4): the 2 Dec files through the upload's own
 * routes, with the tabel-premi README's answers; a count or a question the README does not give stops the file and
 * deletes its draft. *Production is no longer refused* (`--confirmed-by-client` retired; ADR-0301 §6).
 */
describe('tools/load-premium-tables (ADR-0302 §4)', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });

  it('P19.42-T2 AC-3 answers its usage, and no longer refuses production (the --confirmed-by-client refusal retired)', async () => {
    const lines: string[] = [];
    expect(await main([], (l) => lines.push(l))).toBe(2);
    expect(lines.join('\n')).not.toContain('confirmed-by-client');
    process.env.AB_TOKEN = 'token';
    const calls: string[] = [];
    global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${String(url)}`);
      return new Response(JSON.stringify({ products: [] }), { status: 200 });
    }) as never;
    expect(await main(['--api', 'https://api.agencyboost.id', '--company', 'c1', '--only', 'pca.csv'], (l) => lines.push(l))).toBe(1);
    expect(calls).toEqual(['GET https://api.agencyboost.id/api/v1/product-data/companies/c1/products']);
    delete process.env.AB_TOKEN;
  });

  it('uploads each file, applies it with the README’s answers, and deletes a draft a question or a count stops', async () => {
    process.env.AB_TOKEN = 'token';
    const calls: string[] = [];
    global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const path = String(url).replace('https://api.staging.test/api/v1', '');
      calls.push(`${init?.method ?? 'GET'} ${path}`);
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
      // PRUCinta by code; PRUCritical Amanah by its exact name only, as production's might be; PRUFuture's count is off.
      if (path.endsWith('/products')) {
        return json({ products: [
          { productId: 'p-cinta', code: 'PRUCINTA' }, { productId: 'p-pca', code: 'PCA-1', name: 'PRUCritical Amanah' },
          { productId: 'p-future', code: 'PRUFUTURE' }, { productId: 'p-anu', code: 'PRUANUGERAH' },
        ] });
      }
      if (path.includes('/products/p-cinta/premium-tables')) return json({ rateTableId: 't1', version: 3, summary: { rows: 1128, kind: 'up_options' }, samples: [], questions: [{ key: 'payTerm' }, { key: 'smokerSame' }] });
      if (path.includes('/products/p-pca/premium-tables')) return json({ rateTableId: 't2', version: 1, summary: { rows: 1200, kind: 'plans' }, samples: [], questions: [{ key: 'unknownQuestion' }] });
      if (path.includes('/products/p-future/premium-tables')) return json({ rateTableId: 't3', version: 1, summary: { rows: 5459, kind: 'up_options' }, samples: [], questions: [] });
      return json({});
    }) as never;
    const lines: string[] = [];
    const code = await main(['--api', 'https://api.staging.test', '--company', 'c1', '--only', 'prucinta.csv,pca.csv,prufuture.csv'], (l) => lines.push(l));
    expect(code).toBe(1);
    expect(calls).toEqual([
      'GET /product-data/companies/c1/products',
      'POST /product-data/companies/c1/products/p-future/premium-tables',
      'DELETE /product-data/companies/c1/rate-tables/t3',
      'POST /product-data/companies/c1/products/p-cinta/premium-tables',
      'POST /product-data/companies/c1/premium-tables/t1/apply',
      'POST /product-data/companies/c1/products/p-pca/premium-tables',
      'DELETE /product-data/companies/c1/rate-tables/t2',
    ]);
    expect(lines.join('\n')).toContain('NOT APPLIED');
    delete process.env.AB_TOKEN;
  });
});
