#!/usr/bin/env python3
# Katana Desk, the desktop version of Katana.
# SPDX-License-Identifier: GPL-3.0-or-later
"""Builds the small Project Gutenberg number -> kind table the library's pie sorts books by
(src-tauri/resources/pg-kinds.bin, read by src-tauri/src/kinds.rs with include_bytes!).

    python -I tools/build-pg-kinds.py <pg_catalog.csv> src-tauri/resources/pg-kinds.bin

Source: Project Gutenberg's catalog, https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv
(the catalog's metadata is in the public domain). Download it outside the repo; it never goes into git.

Each book's catalog Subjects, its "Category:" bookshelves and its LoCC class decide its kind, the same
words kinds.rs uses for a book's own dc:subject:
    poetry & plays  poetry, poems, verse, drama, plays, tragedies, comedies, sonnets, ballads (and none of fiction's)
    fiction         fiction, stories, novel, fairy tale, fables, legends, romance(s), adventure, detective, mystery,
                    ghost, or a LoCC class starting PZ
    non-fiction     anything else the catalog lists

File: b"PGK1", u32 little-endian n (the highest number + 1), then n two-bit values, four to a byte, lowest bits
first: 0 not in the catalog, 1 fiction, 2 non-fiction, 3 poetry & plays (shown as fiction).
"""
import csv
import re
import struct
import sys

FIC = re.compile(r"fiction|stories|novel|fairy tale|fables|legends|romances?\b|adventure|detective|mystery|ghost", re.I)
POE = re.compile(r"poetry|poems|verse|drama|plays|tragedies|comedies|sonnets|ballads", re.I)


def kind_of(text, locc=""):
    if POE.search(text) and not FIC.search(text):
        return 3
    if FIC.search(text) or locc.startswith("PZ"):
        return 1
    return 2 if text else 0


def main(src, out):
    kinds = {}
    with open(src, encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            try:
                n = int(r["Text#"])
            except (KeyError, ValueError):
                continue
            shelves = "; ".join(s for s in (r.get("Bookshelves") or "").split("; ") if s.startswith("Category:"))
            kinds[n] = kind_of((r.get("Subjects") or "") + " | " + shelves, r.get("LoCC") or "")
    n = max(kinds) + 1
    packed = bytearray((n + 3) // 4)
    for i, k in kinds.items():
        packed[i // 4] |= (k & 3) << ((i % 4) * 2)
    data = b"PGK1" + struct.pack("<I", n) + bytes(packed)
    with open(out, "wb") as f:
        f.write(data)
    counts = {k: sum(1 for v in kinds.values() if v == k) for k in (1, 2, 3)}
    print(f"{len(kinds)} books, highest {n - 1}, {len(data)} bytes; fiction {counts[1]}, non-fiction {counts[2]}, poetry & plays {counts[3]}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
