import { Injectable } from '@nestjs/common';
import type { TDocumentDefinitions } from 'pdfmake/interfaces';
import { FNA } from '@/domain/constants/fna';
import { pdfRuler, renderPdf, type RenderedPdf } from '@/modules/proposals/proposal-pdf.builder';
import { FNA_DENSITIES, fnaDocument, type FnaPdfModel } from './fna-pdf.layout';

/** **Three pages at no density** — a bound raised without the six-goal test: a `500`, never a fourth page. */
export class FnaPdfTooLong extends Error {
  constructor(readonly pages: number) {
    super(`The Financial Needs Analysis PDF did not fit ${FNA.PDF_PAGES} pages at its last density (${pages}).`);
  }
}

/** What the builder answers: the file, its pages, and the density it fitted at (0 = most room). */
export interface BuiltFnaPdf extends RenderedPdf { density: number }

/**
 * **The Financial Needs Analysis' file, built in memory each time and never kept** (P19.39-T3 AC-2; ADR-0298 §7).
 *
 * - **Always exactly three A4 pages** (R8, owner 27 Nov): the layout breaks before pages 2 and 3; each page is laid out
 *   alone at each density, most room first — the padding first, then the font, down to 10,5 px (`FNA_DENSITIES`) — and
 *   keeps the first at which it is one page; the file is then rendered with each page at its own. Were none to, {@link FnaPdfTooLong}: the service answers `500` and no
 *   fourth page is ever sent. The tests lay out one goal and six.
 * - **The proposal's renderer** (`renderPdf`; ADR-0222 §3): the app's Inter, no URL fetched, no local path read.
 * - **At most `FNA.PDF_CONCURRENCY` builds at once** in one process.
 */
@Injectable()
export class FnaPdfBuilder {
  private running = 0;
  private readonly queue: (() => void)[] = [];

  constructor() {
    pdfRuler();
  }

  async build(model: FnaPdfModel, createdAt: Date): Promise<BuiltFnaPdf> {
    await this.turn();
    try {
      // Each page alone, most room first: the first density at which it is one page is its own.
      const chosen: number[] = [];
      for (let page = 0; page < FNA.PDF_PAGES; page += 1) {
        let fit = FNA_DENSITIES.length;
        for (let density = 0; density < FNA_DENSITIES.length; density += 1) {
          const at = FNA_DENSITIES.map((_, i) => FNA_DENSITIES[i === page ? density : 0]);
          if ((await this.render(fnaDocument(model, at, createdAt, [page]))).pages === 1) { fit = density; break; }
        }
        if (fit === FNA_DENSITIES.length) throw new FnaPdfTooLong(page + 2);
        chosen.push(fit);
      }
      const out = await this.render(fnaDocument(model, chosen.map((i) => FNA_DENSITIES[i]), createdAt));
      if (out.pages !== FNA.PDF_PAGES) throw new FnaPdfTooLong(out.pages);
      return { ...out, density: Math.max(...chosen) };
    } finally {
      this.done();
    }
  }

  /** One render; a seam a test may replace. */
  protected render(definition: TDocumentDefinitions): Promise<RenderedPdf> {
    return renderPdf(definition);
  }

  private turn(): Promise<void> {
    if (this.running < FNA.PDF_CONCURRENCY) {
      this.running += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.queue.push(() => { this.running += 1; resolve(); }));
  }

  private done(): void {
    this.running -= 1;
    this.queue.shift()?.();
  }
}
