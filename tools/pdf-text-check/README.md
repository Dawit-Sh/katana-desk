# PDF text check

PDF highlights are kept as places in a page's text (`page:12:340-388`, see `src/reader/pagesrc.ts`). If a new
PDF.js builds that text differently, old highlights land on the wrong words. Before raising `pdfjs-dist`, check
that the text stays the same:

```
mkdir old new
cd old && npm init -y && npm install pdfjs-dist@<current> && cd ..
cd new && npm init -y && npm install pdfjs-dist@<next> && cd ..
node dump.mjs old/node_modules/pdfjs-dist list.txt old.json 25
node dump.mjs new/node_modules/pdfjs-dist list.txt new.json 25
python compare.py old.json new.json
```

`list.txt` has one PDF path per line (use forward slashes). `dump.mjs` takes the first 25 pages of each and ten
more spread through it, with the same `pdfText` as the app (keep the copy in step with `pagesrc.ts`), plus the
contents, page labels and page sizes. `compare.py` prints what differs; "problems: 0" means old highlights stay
where they were.

5.7.284 to 6.5.438 (2026-12-08): 616 pages of 23 PDFs, 539 of them with text (1.1 million characters), no
differences.
