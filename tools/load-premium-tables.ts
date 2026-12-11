import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PACKAGE_2026_12_02, packageFilesDirectory, type PackageTableFile } from '@/modules/product-data/package-2026-12-02';

/**
 * **The 2 December package's seven premium tables, loaded through the upload** (P19.37-T2 AC-2; *since P19.42-T2 AC-3,
 * ADR-0302 §4:* the 2 Dec files and the tabel-premi README's answers, `package-2026-12-02.ts`). One command, from the
 * operator's machine, against the API — the very routes the product page's *Unggah* and *Terapkan* call, signed in as a
 * Super Admin, so what an environment holds is what a person uploading them would have made:
 *
 *   AB_EMAIL=superadmin@… AB_PASSWORD=… pnpm --dir backend premium-tables:load -- \
 *     --api https://staging-api.agencyboost.id --company <Prudential's company id>
 *
 * (`AB_TOKEN=<access token>` in place of the email and password.) For each of the seven files in `--dir` (default
 * `assets/premium-tables/2026-12-02`) it finds the product by code, then by its exact name, uploads the file with its
 * *Berlaku mulai* (2 December 2026, OD-614), prints *lama → baru* and the questions, and answers them with the README's
 * answers. **A price count other than the README's, or a question it does not answer, stops that file**: its draft is
 * deleted and nothing applies (*"stop and check with the owner"*). `--dry-run` uploads, prints and deletes each draft.
 * `--only prucinta.csv,pca.csv` loads some.
 *
 * *Retired 2026-12-04 (P19.42-T2 AC-3; ADR-0302 §4; ADR-0301 §6, superseding ADR-0296 §7 and OD-498's default):* the
 * refusal of production without `--confirmed-by-client`. The client asked for production (*"load to production"*), and
 * migration 0085 loads the tables there at the deploy; this tool remains for a table to load by hand. Exits `0` when
 * every file applied, `1` when one did not, `2` on a usage error.
 */
const USAGE = 'Usage: pnpm --dir backend premium-tables:load -- --api <API origin> --company <company id> '
  + '[--dir <folder>] [--only a.csv,b.csv] [--dry-run]\n'
  + '       AB_TOKEN, or AB_EMAIL and AB_PASSWORD (a Super Admin).';

interface Args { api: string; company: string; dir: string; only: string[] | null; dryRun: boolean }

function argsOf(argv: readonly string[]): Args | null {
  const get = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] ?? null : null;
  };
  const api = get('--api');
  const company = get('--company');
  if (!api || !company) return null;
  return {
    api: api.replace(/\/+$/, ''),
    company,
    dir: resolve(get('--dir') ?? packageFilesDirectory()),
    only: get('--only')?.split(',').map((s) => s.trim()).filter(Boolean) ?? null,
    dryRun: argv.includes('--dry-run'),
  };
}

async function tokenOf(api: string): Promise<string> {
  if (process.env.AB_TOKEN) return process.env.AB_TOKEN;
  const email = process.env.AB_EMAIL;
  const password = process.env.AB_PASSWORD;
  if (!email || !password) throw new Error('Set AB_TOKEN, or AB_EMAIL and AB_PASSWORD.');
  const res = await fetch(`${api}/api/v1/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
  });
  const body = await res.json() as { accessToken?: string; status?: string; error?: { message?: string } };
  if (!res.ok || !body.accessToken) throw new Error(`Sign-in refused: ${body.error?.message ?? body.status ?? res.status}`);
  return body.accessToken;
}

async function call<T>(api: string, token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${api}/api/v1${path}`, {
    ...init, headers: { authorization: `Bearer ${token}`, 'accept-language': 'id', ...(init.headers ?? {}) },
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) as T & { error?: { code?: string; message?: string; details?: unknown } } : ({} as T & { error?: undefined });
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path}: ${res.status} ${body.error?.code ?? ''} ${body.error?.message ?? ''} ${JSON.stringify(body.error?.details ?? '')}`);
  return body;
}

interface Preview {
  rateTableId: string;
  version: number;
  summary: { rows: number; kind: string };
  samples: { gender: string; age: number; oldMinor: number | null; newMinor: number }[];
  questions: { key: string }[];
}

const rupiah = (minor: number | null) => (minor === null ? '—' : `Rp ${(minor / 100).toLocaleString('id-ID')}`);

async function loadOne(args: Args, token: string, entry: PackageTableFile, productId: string, out: (line: string) => void): Promise<boolean> {
  const bytes = readFileSync(join(args.dir, entry.file));
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: 'text/csv' }), entry.file);
  form.append('effectiveFrom', entry.effectiveFrom);
  const at = `/product-data/companies/${args.company}`;
  const preview = await call<Preview>(args.api, token, `${at}/products/${productId}/premium-tables`, { method: 'POST', body: form });
  out(`  ${entry.file} → ${entry.productCode} v${preview.version}: ${preview.summary.rows} prices (${preview.summary.kind}), berlaku ${entry.effectiveFrom}`);
  for (const s of preview.samples) out(`    ${s.gender === 'male' ? 'Pria' : 'Wanita'} ${s.age} th: ${rupiah(s.oldMinor)} → ${rupiah(s.newMinor)}`);
  const unanswered = preview.questions.filter((q) => !(q.key in entry.answers));
  const discard = () => call(args.api, token, `${at}/rate-tables/${preview.rateTableId}`, { method: 'DELETE' });
  if (preview.summary.rows !== entry.prices) {
    out(`    NOT APPLIED — ${preview.summary.rows} prices, the README's ${entry.prices}; the draft is deleted`);
    await discard();
    return false;
  }
  if (unanswered.length > 0) {
    out(`    NOT APPLIED — the README does not answer: ${unanswered.map((q) => q.key).join(', ')}; check with the owner; the draft is deleted`);
    await discard();
    return false;
  }
  if (args.dryRun) {
    out(`    dry run — would answer ${JSON.stringify(entry.answers)}; the draft is deleted`);
    await discard();
    return true;
  }
  await call(args.api, token, `${at}/premium-tables/${preview.rateTableId}/apply`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answers: entry.answers }),
  });
  out(`    applied with ${JSON.stringify(entry.answers)}`);
  return true;
}

export async function main(argv: readonly string[], out: (line: string) => void = (l) => process.stdout.write(`${l}\n`)): Promise<number> {
  const args = argsOf(argv);
  if (!args) {
    out(USAGE);
    return 2;
  }
  const token = await tokenOf(args.api);
  const overview = await call<{ products: { productId: string; code: string; name?: string }[] }>(args.api, token, `/product-data/companies/${args.company}/products`);
  const byCode = new Map(overview.products.map((p) => [p.code, p.productId]));
  const byName = (name: string) => {
    const found = overview.products.filter((p) => (p.name ?? '').trim().toLowerCase() === name.toLowerCase());
    return found.length === 1 ? found[0].productId : undefined;
  };
  let ok = true;
  for (const entry of PACKAGE_2026_12_02) {
    if (args.only && !args.only.includes(entry.file)) continue;
    const productId = byCode.get(entry.productCode) ?? byName(entry.productName);
    if (!productId) {
      out(`  ${entry.file}: no product ${entry.productCode} in this company — skipped`);
      ok = false;
      continue;
    }
    try {
      ok = (await loadOne(args, token, entry, productId, out)) && ok;
    } catch (err) {
      out(`  ${entry.file}: ${err instanceof Error ? err.message : String(err)}`);
      ok = false;
    }
  }
  return ok ? 0 : 1;
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (err) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
