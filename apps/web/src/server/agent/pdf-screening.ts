import "server-only";
import { createRequire } from "node:module";
import { dirname, join, sep } from "node:path";
import { ValidationError } from "../erp/money";

const MAX_PAGES = 8;
const MAX_PAGE_EDGE = 1600;
const MAX_TEXT_PER_PAGE = 16_000;

/** Render and check one page at a time so a PDF cannot accumulate canvases in memory. */
export async function screenPdfPages(
  bytes: Uint8Array,
  check: (page: { image: Buffer; text: string }) => Promise<void>,
  signal?: AbortSignal,
) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const resolve = createRequire(import.meta.url).resolve;
  const assets = dirname(resolve("pdfjs-dist/package.json"));
  const loading = getDocument({
    standardFontDataUrl: join(assets, "standard_fonts") + sep,
    cMapUrl: join(assets, "cmaps") + sep,
    iccUrl: join(assets, "iccs") + sep,
    wasmUrl: join(assets, "wasm") + sep,
    data: Uint8Array.from(bytes),
    stopAtErrors: true,
    enableXfa: false,
    canvasMaxAreaInBytes: MAX_PAGE_EDGE ** 2 * 4,
  });
  try {
    const pdf = await loading.promise;
    if (pdf.numPages < 1 || pdf.numPages > MAX_PAGES)
      throw new ValidationError(`The agent can read PDFs of up to ${MAX_PAGES} pages`);
    const factory = pdf.canvasFactory as {
      create(width: number, height: number): { canvas: HTMLCanvasElement & { toBuffer(format: "image/png"): Buffer } };
      destroy(value: { canvas: HTMLCanvasElement }): void;
    };
    for (let index = 1; index <= pdf.numPages; index++) {
      signal?.throwIfAborted();
      const page = await pdf.getPage(index);
      const size = page.getViewport({ scale: 1 });
      const scale = MAX_PAGE_EDGE / Math.max(size.width, size.height);
      const viewport = page.getViewport({ scale });
      const surface = factory.create(Math.max(1, Math.ceil(viewport.width)), Math.max(1, Math.ceil(viewport.height)));
      try {
        const text = (await page.getTextContent()).items.map((item) => "str" in item ? item.str : "").join(" ").trim();
        if (text.length > MAX_TEXT_PER_PAGE) throw new ValidationError("A PDF page exceeds the text limit");
        signal?.throwIfAborted();
        const rendering = page.render({ canvas: surface.canvas, viewport });
        const cancel = () => rendering.cancel();
        signal?.addEventListener("abort", cancel, { once: true });
        try {
          await rendering.promise;
        } finally {
          signal?.removeEventListener("abort", cancel);
        }
        await check({ image: surface.canvas.toBuffer("image/png"), text });
      } finally {
        page.cleanup();
        factory.destroy(surface);
      }
    }
  } finally {
    await loading.destroy();
  }
}
