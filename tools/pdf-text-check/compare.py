import json, sys
a = json.load(open(sys.argv[1], encoding="utf-8"))
b = json.load(open(sys.argv[2], encoding="utf-8"))
print(a["version"], "vs", b["version"])
total_pages = same_text = same_runs = 0
problems = []
for f, A in a["books"].items():
    B = b["books"].get(f)
    name = f.replace("\\", "/").split("/")[-1][:60]
    if "error" in A or "error" in B:
        problems.append(f"{name}: error {A.get('error')} | {B.get('error')}")
        continue
    if A["n"] != B["n"]:
        problems.append(f"{name}: page count {A['n']} vs {B['n']}")
    if A["outline"] != B["outline"]:
        problems.append(f"{name}: outline differs")
    if A["labels"] != B["labels"]:
        problems.append(f"{name}: page labels differ")
    for p, PA in A["pages"].items():
        PB = B["pages"][p]
        total_pages += 1
        if abs(PA["w"] - PB["w"]) > 1e-6 or abs(PA["h"] - PB["h"]) > 1e-6:
            problems.append(f"{name} p{p}: size {PA['w']}x{PA['h']} vs {PB['w']}x{PB['h']}")
        ta, tb = PA["text"], PB["text"]
        if (ta is None) != (tb is None):
            problems.append(f"{name} p{p}: text on one side only")
            continue
        if ta is None:
            same_text += 1; same_runs += 1
            continue
        if ta["str"] == tb["str"]:
            same_text += 1
        else:
            sa, sb = ta["str"], tb["str"]
            i = next((k for k in range(min(len(sa), len(sb))) if sa[k] != sb[k]), min(len(sa), len(sb)))
            problems.append(f"{name} p{p}: text differs at {i} (len {len(sa)} vs {len(sb)}): {sa[max(0,i-30):i+30]!r} | {sb[max(0,i-30):i+30]!r}")
        ra, rb = ta["runs"], tb["runs"]
        worst = 0.0
        ok = len(ra) == len(rb)
        if ok:
            for x, y in zip(ra, rb):
                if x["s"] != y["s"] or x["e"] != y["e"]:
                    ok = False; break
                worst = max(worst, *(abs(x[k] - y[k]) for k in ("x", "y", "w", "h", "a")))
        if ok and worst < 1e-4:
            same_runs += 1
        else:
            problems.append(f"{name} p{p}: runs differ (count {len(ra)} vs {len(rb)}, worst {worst:.6f})")
print(f"pages compared: {total_pages}; same text: {same_text}; same runs (boxes within 0.01%): {same_runs}")
print(f"problems: {len(problems)}")
for p in problems[:60]:
    print(" -", p)
