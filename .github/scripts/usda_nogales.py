"""Reads the USDA's daily Phoenix shipping point report (IX_FV120, public PDF) and writes the
Nogales crossings section as numbers: market.json {source, reports:[{date, items:[...]}]}.
Each run adds that day's report, so market history builds up from the first run.
Usage: python3 -I usda_nogales.py <report.pdf> <market.json>"""
import json, os, re, site, sys
from datetime import datetime
sys.path.append(site.getusersitepackages())
from pypdf import PdfReader

pdf, out = sys.argv[1], sys.argv[2]
text = "\n".join(p.extract_text() for p in PdfReader(pdf).pages)
date = datetime.strptime(re.search(r"IX_FV120\s+Email us[^\n]*\n([A-Z][a-z]+ \d{1,2}, ?\d{4})", text).group(1).replace(", ", ","), "%B %d,%Y").date().isoformat()

FURN = re.compile(r"^(Source:.*|Phoenix, AZ|85003|https://mymarketnews\S*|Phone \(.*|Phoenix Shipping Point Vegetables Prices.*|Agricultural Marketing Service|Specialty Crops Market News|Page \d+|IX_FV120|Email us with.*|[A-Z][a-z]+ \d{1,2}, ?\d{4}|)$")
lines = [l.strip() for l in text.split("\n")]
lines = [l for l in lines if not FURN.match(l)]
start = next(i for i, l in enumerate(lines) if l.startswith("MEXICO CROSSINGS THROUGH NOGALES"))
end = next((i for i in range(start + 1, len(lines)) if re.match(r"^[A-Z][A-Z ,/&]+$", lines[i]) and i + 1 < len(lines)
            and any("Sales F.O.B." in x for x in lines[i + 1:i + 3])), len(lines))
sec = lines[start:end]

PRICE = re.compile(r"^(?P<size>.*?)\s*(?P<lo>\d+\.\d\d)(?:-(?P<hi>\d+\.\d\d))?(?:\s+mostly\s+(?P<mlo>\d+\.\d\d)(?:-(?P<mhi>\d+\.\d\d))?)?")
NOISE = re.compile(r"^(occasional|higher|lower|commitments|few |previous|and lower)", re.I)
PACK = re.compile(r"\b(cartons?|bushel|crates?|flats|containers?|rpc)\b", re.I)
items, prod, head, var, pack, size, market = [], None, "", "", "", "", ""
for l in sec:
    m = re.match(r"^---(.+?):(.*)$", l)
    if m:
        prod, head, var, pack, size, reading = m.group(1).strip(), m.group(2).strip(), "", "", "", True
        market = ""
        continue
    if prod is None: continue
    if reading and (not head.endswith(".") or re.search(r"^(Some |Wide range|Extra services|included|commitments)|MARKET|DEMAND|SUPPLY|quality and|condition\.", l)):
        head += " " + l
        continue
    if reading:
        reading = False
        k = re.search(r"MARKET ([^.]*)\.", head); market = k.group(1).lower() if k else ""
    if NOISE.match(l) and not re.search(r"\d+\.\d\d-", l): continue
    p = PRICE.match(l)
    if not p:
        if PACK.search(l): pack = l
        elif l.lower() == "greenhouse": var = "greenhouse"
        else: var = (("greenhouse " if var.startswith("greenhouse") else "") + l.lower()).strip()
        continue
    s = p["size"].strip()
    if PACK.search(s): pack, s = s, ""           # "1 1/9 bushel cartons 12.00-16.00"
    q = "fair" if "fair quality" in s.lower() else "ordinary" if "ordinary quality" in s.lower() else ""
    s = re.sub(r"\s*(Fair|Ordinary) Quality", "", s, flags=re.I).strip()
    if q and not s: s = size
    else: size = s
    f = lambda k: float(p[k]) if p[k] else None
    lo, hi = f("lo"), f("hi") or f("lo")
    items.append(dict(product=prod, variety=var, pack=pack, size=s, quality=q, low=lo, high=hi,
                      mostlyLow=f("mlo"), mostlyHigh=f("mhi") or f("mlo"), market=market))
if len(items) < 10: sys.exit("Only %d prices read; the report's layout may have changed. Nothing written." % len(items))
d = json.load(open(out)) if os.path.exists(out) else {"source": "USDA Market News, Phoenix shipping point vegetables (IX_FV120), Mexico crossings through Nogales", "url": "https://mymarketnews.ams.usda.gov/viewReport/2403", "reports": []}
KEEP = re.compile(r"^(BEANS|EGGPLANT|PEPPERS|SQUASH, (GREY|YELLOW|ZUCCHINI)|TOMATILLOS|TOMATOES, PLUM)")   # what HM quotes
items = [i for i in items if KEEP.match(i["product"])]
d["reports"] = sorted([r for r in d["reports"] if r["date"] != date] + [dict(date=date, items=items)], key=lambda r: r["date"])[-400:]
json.dump(d, open(out, "w"), separators=(",", ":"))
print(date, len(items), "prices")
