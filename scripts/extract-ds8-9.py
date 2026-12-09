"""
Extract DS 8-9 (July 2021) Tables 2-11 from the data sheet PDF.

Usage (from a scratch directory, not the repo):
    pdftoppm -f 33 -l 40 -r 144 -png FMDS0809.pdf hi      # page images, for green-cell detection
    python3 extract-ds8-9.py FMDS0809.pdf > t89.json

Cells are assigned to the 20 K-factor columns by word position (the header is
asserted to match), and a cell counts as green (250 gpm hose, 60 min) when the
rendered page is green around it. src/shared/data/ds8-9-tables.json is built
from this output plus Tables 14a/14b, transcribed by hand. Every value was
checked against the page images.
"""
import pdfplumber, re, json, sys
PDF = sys.argv[1]
COLS = [("wet","pendent","quick",k) for k in ["11.2","14.0","16.8","22.4","25.2","25.2EC"]] + \
       [("wet","pendent","standard",k) for k in ["11.2","14.0","19.6","25.2"]] + \
       [("wet","upright","quick",k) for k in ["11.2","14.0","16.8","25.2EC"]] + \
       [("wet","upright","standard",k) for k in ["11.2","16.8","25.2"]] + \
       [("dry","upright","standard",k) for k in ["11.2","16.8","25.2"]]
pdf = pdfplumber.open(PDF)
out = {}
for pno in range(33, 41):
    page = pdf.pages[pno-1]
    words = page.extract_words()
    titles = [w for w in words if re.match(r"Table\d+\.", w["text"])]
    from PIL import Image
    img = Image.open(f"hi-{pno:03d}.png").convert("RGB")
    sc = img.width / float(page.width)
    def green(x, y):
        # majority vote over a small patch left of the text centre
        g = 0; n = 0
        for dx in (-14, -12, 12, 14):
            for dy in (0, 4, 8):
                r, gg, b = img.getpixel((int((x+dx)*sc), int((y+dy)*sc)))
                n += 1; g += gg > 180 and r < 120 and b < 120
        return g >= n // 2
    for ti, t in enumerate(titles):
        top = t["top"]; bottom = titles[ti+1]["top"] if ti+1 < len(titles) else 10**6
        ws = [w for w in words if top <= w["top"] < bottom]
        num = re.match(r"Table(\d+)\.", t["text"])[1]
        title = " ".join(w["text"] for w in ws if abs(w["top"]-top) < 2)
        ks = [w for w in ws if re.fullmatch(r"K\d+\.\d(EC)?", w["text"])]
        assert [w["text"][1:] for w in ks] == [c[3] for c in COLS], (num, [w["text"] for w in ks])
        xs = [(w["x0"]+w["x1"])/2 for w in ks]
        rows = []
        hs = [w for w in ws if re.fullmatch(r"\d+\(\d+\.\d\)", w["text"]) and w["x0"] < xs[0]-10]
        for h in hs:
            ft = int(h["text"].split("(")[0])
            cells = []
            for w in ws:
                if abs(w["top"]-h["top"]) > 2.5: continue
                m = re.fullmatch(r"(\d+)@(\d+)", w["text"])
                if not m and re.fullmatch(r"\d+@", w["text"]):
                    # Cell wrapped onto two lines: "12 @" / "100 (6.9)"
                    nxt = [v for v in ws if 4 < v["top"] - w["top"] < 14 and abs(v["x0"] - w["x0"]) < 10 and re.match(r"\d+\(", v["text"])]
                    if nxt: m = re.fullmatch(r"(\d+)@(\d+)", w["text"] + nxt[0]["text"].split("(")[0])
                if not m: continue
                cx = (w["x0"]+w["x1"])/2
                i = min(range(len(xs)), key=lambda j: abs(xs[j]-cx))
                assert abs(xs[i]-cx) < 12, (num, ft, w["text"], cx)
                # superscript note marker on the bar line below
                note = any(re.fullmatch(r"\(\d+\.\d\)[a-z]", v["text"]) and abs((v["x0"]+v["x1"])/2 - cx) < 14 and 4 < v["top"]-h["top"] < 14 for v in ws)
                sysm, ori, resp, k = COLS[i]
                cells.append(dict(system=sysm, orientation=ori, response=resp, k=k, n=int(m[1]), psi=int(m[2]), green=green(cx, h["top"]), note=note))
            see = " ".join(w["text"] for w in ws if abs(w["top"]-h["top"]) < 2.5 and w["text"].startswith("See"))
            rows.append(dict(ceiling_ft=ft, cells=cells, **({"dryNote": "See Section 2.3.6.1"} if see else {})))
        lines = sorted({round(w["top"]) for w in ws})
        notes = [" ".join(w["text"] for w in ws if abs(w["top"]-ln) < 2) for ln in lines]
        out[num] = dict(page=pno, title=title, rows=rows, footnotes=[n for n in notes if "acceptable" in n.lower()])
json.dump(out, sys.stdout, indent=1)
