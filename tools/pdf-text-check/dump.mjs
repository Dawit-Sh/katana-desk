// Dumps what Katana Desk's page view takes from PDF.js (pagesrc.ts: pdfText, outline, labels, sizes)
// for a list of PDFs, with one PDF.js version. Usage: node dump.mjs <pdfjs-dist dir> <list.txt> <out.json> [pages]
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const [dir, listFile, out, pagesArg] = process.argv.slice(2);
const PAGES = Number(pagesArg ?? 25);
const lib = await import(pathToFileURL(join(dir, "legacy/build/pdf.mjs")).href);
lib.GlobalWorkerOptions.workerSrc = pathToFileURL(join(dir, "legacy/build/pdf.worker.mjs")).href;
const { Util } = lib;
const slash = (p) => p.replace(/\\/g, "/") + "/";

// copied from src/reader/pagesrc.ts (pdfText), unchanged
async function pdfText(page) {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  let str = "";
  const runs = [];
  let prev = null;
  for (const item of tc.items) {
    if (!("str" in item)) continue;
    const t = item.str;
    if (!t) {
      if (item.hasEOL && str && !str.endsWith("\n")) str += "\n";
      continue;
    }
    const tx = Util.transform(vp.transform, item.transform);
    const h = Math.hypot(tx[2], tx[3]);
    if (h <= 0) continue;
    const a = Math.atan2(tx[1], tx[0]);
    const asc = h * 0.85;
    const x = a === 0 ? tx[4] : tx[4] + asc * Math.sin(a);
    const y = a === 0 ? tx[5] - asc : tx[5] - asc * Math.cos(a);
    const w = item.width;
    if (prev && str && !/\s$/.test(str) && !/^\s/.test(t)) {
      if (prev.eol) str += "\n";
      else if (Math.abs(y - prev.y) > prev.h * 0.6) str += "\n";
      else if (x - prev.x2 > h * 0.15) str += " ";
    } else if (prev?.eol && str && !str.endsWith("\n")) str += "\n";
    const s = str.length;
    str += t;
    runs.push({ s, e: str.length, x: x / vp.width, y: y / vp.height, w: w / vp.width, h: h / vp.height, a });
    prev = { x2: x + w, y, h, eol: !!item.hasEOL };
  }
  return runs.length ? { str, runs } : null;
}

async function outline(doc) {
  const raw = await doc.getOutline().catch(() => null);
  if (!raw) return [];
  const walk = async (items) => {
    const o = [];
    for (const it of items) {
      let page = null;
      try {
        const dest = typeof it.dest === "string" ? await doc.getDestination(it.dest) : it.dest;
        if (Array.isArray(dest) && dest[0] != null) page = typeof dest[0] === "object" ? await doc.getPageIndex(dest[0]) : Number(dest[0]);
      } catch {
        page = null;
      }
      o.push({ title: (it.title ?? "").trim() || "Untitled", page, items: it.items?.length ? await walk(it.items) : [] });
    }
    return o;
  };
  return walk(raw);
}

const files = readFileSync(listFile, "utf8").split(/\r?\n/).filter(Boolean);
const result = { version: lib.version, books: {} };
for (const f of files) {
  const t0 = Date.now();
  const task = lib.getDocument({
    data: new Uint8Array(readFileSync(f)),
    cMapUrl: slash(join(dir, "cmaps")),
    cMapPacked: true,
    standardFontDataUrl: slash(join(dir, "standard_fonts")),
    wasmUrl: slash(join(dir, "wasm")),
    iccUrl: slash(join(dir, "iccs")),
    isEvalSupported: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    const n = doc.numPages;
    // the first pages, then pages spread through the book
    const want = new Set();
    for (let i = 1; i <= Math.min(n, PAGES); i++) want.add(i);
    for (let k = 1; k <= 10; k++) want.add(Math.max(1, Math.round((n * k) / 11)));
    const pages = {};
    for (const p of [...want].sort((a, b) => a - b)) {
      const page = await doc.getPage(p);
      const v = page.getViewport({ scale: 1 });
      pages[p] = { w: v.width, h: v.height, text: await pdfText(page) };
    }
    result.books[f] = { n, outline: await outline(doc), labels: await doc.getPageLabels().catch(() => null), pages, ms: Date.now() - t0 };
  } catch (e) {
    result.books[f] = { error: String(e) };
  }
  await task.destroy();
  process.stderr.write(`${lib.version} ${Date.now() - t0} ms ${f}\n`);
}
writeFileSync(out, JSON.stringify(result));
