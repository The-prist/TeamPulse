"""Build the small, offline weather index from the two pinned MIT datasets.
See docs/weather.md for inputs, versions and notices. Does not use a network.
"""
import csv
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "backend/src/main/resources/data"
SOURCE = Path(sys.argv[1])
# Separate prefectures administered directly by a province have no shared city centre.
DIRECT = {"4190", "4290", "4690", "6590"}
MUNICIPAL = {"1101", "1201", "3101", "5001", "5002"}
# DataV public administrative centres, plus Xinxing and Baiyang (OSM, see notices).
EXTRA = {
    "2202": (43.84, 126.55),  # The original row for 吉林市 has (0, 0).
    "429021": (31.74, 110.67), "659005": (47.35, 87.82), "659007": (44.84, 82.35),
    "659008": (43.68, 80.64), "659009": (37.21, 79.29), "659010": (44.69, 84.83),
    "659011": (42.80, 93.74), "659012": (46.73, 82.89),
}


def input_file(name, digest):
    file = SOURCE / name
    if hashlib.sha256(file.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Unexpected version of {name}")
    return file.open(encoding="utf-8-sig")


with input_file("area3.csv", "dd5a1594565b65fa3fea5ce4b9935e0b28908226949ae44f07ebfd533428e8ff") as f:
    aliases = {r["id"]: r for r in csv.DictReader(f)}


def short(node):
    if node["code"] == "2202":
        return "吉林"
    return aliases.get(node["code"], {}).get("name", node["name"])


tree = json.loads((DATA / "pca-code.json").read_text(encoding="utf-8"))
wanted = {}
for province in tree:
    for city in province["children"]:
        city_id = city["code"]
        prefix = short(province)
        if city_id not in MUNICIPAL | DIRECT:
            prefix += short(city)
        if city_id not in DIRECT:
            wanted[city_id] = [prefix]
        for district in city.get("children", []):
            code = district["code"]
            name = short(district)
            variants = [name]
            if name.endswith("新区"):
                variants.append(name[:-2])
            if name.endswith(("县", "区", "市")) and len(name) > 2:
                variants.append(name[:-1])
            wanted[code] = [prefix + v for v in variants if len(v) >= 2]
            if code in {"130181", "130682"}:
                wanted[code].append(short(province) + name)

keys = {k for v in wanted.values() for k in v}
coords = {}
with input_file("coords.txt", "dc2c7aba17d78508f377f249f894902ffd5189cbfbf5b3bd5d92ca942d8b4f3f") as f:
    for line in f:
        m = re.match(r'^"([^"]+)": \[(-?[\d.]+), (-?[\d.]+)\]', line)
        if m and m[1] in keys:
            coords.setdefault(m[1], (float(m[3]), float(m[2])))

output = []
for code, variants in sorted(wanted.items()):
    point = EXTRA.get(code) or next((coords[n] for n in variants if n in coords), None)
    if not point:
        if len(code) == 4 or code[:4] in DIRECT:
            raise ValueError(f"Missing city centre for {code}")
        continue  # Returned as city-level weather in the UI, never claimed as district-level.
    lat, lon = point
    if not (3 < lat < 55 and 72 < lon < 136):
        raise ValueError(f"Invalid point {code}")
    row = aliases.get(code[:2] if code in MUNICIPAL else code, {})
    pinyin = row.get("pinyin", "").replace(" ", "").replace("ü", "u")
    if code == "2202":
        pinyin = "jilin"
    output.append(f"{code}\t{lat:.2f}\t{lon:.2f}\t{pinyin or '-'}\n")

(DATA / "sky-centres.tsv").write_bytes("".join(output).encode("utf-8"))
print(f"Wrote {len(output)} centres. {len(wanted) - len(output)} areas use city-level data.")
