"""Audit lateral pairs without assuming that every structure must have a twin."""
import argparse
from collections import Counter, defaultdict
import csv
import hashlib
import json
from pathlib import Path
import re
import zipfile

from atlas_geometry import BASE, write_json, write_rows

BODY = BASE / "content/anatomy/body"
DEST = BASE / "docs/anatomy-body"
PENDING = "待医学审核"
INVENTORIES = {
    "partof_parts_list_e.txt": "9224080557053e6f1322f1e13ab27f0ecde0db19bb3b505f0631afad230eeebd",
    "partof_element_parts.txt": "3f5f6df1028eb122b30de77c711597b6bb8e5541658e5985859fd228adbf88ea",
}


def read(file):
    return json.loads(file.read_text(encoding="utf8"))


def rows(path, delimiter="\t"):
    with path.open(encoding="utf8", newline="") as stream:
        return list(csv.reader(stream, delimiter=delimiter))[1:]


def check_prefix(part):
    side = part["side"]
    if side in ("left", "right"):
        if not part["zh"].startswith({"left": "左", "right": "右"}[side]):
            raise ValueError("Missing side in Chinese name " + part["id"])
        if any(word != side for word in re.findall(r"\b(left|right)\b", part["en"].casefold())):
            raise ValueError("English side mismatch " + part["id"])


def pairs(parts):
    panels = defaultdict(list)
    for field in ("id", "en", "zh"):
        values = [p[field].strip().casefold() for p in parts]
        if not all(values) or len(set(values)) != len(parts):
            raise ValueError("Empty or duplicate label " + field)
    for part in parts:
        check_prefix(part)
        if part["side"] in ("left", "right"):
            en = re.sub(r"\b(?:left|right)\b *", "", part["en"].casefold()).strip()
            panels[en].append(part)
    matched, lone = [], []
    for en, group in sorted(panels.items()):
        if len(group) == 1:
            lone.append(group[0])
            continue
        if len(group) != 2 or {p["side"] for p in group} != {"left", "right"}:
            raise ValueError("Ambiguous pair " + en)
        a, b = sorted(group, key=lambda p: p["side"])
        if (a["zh"][1:] != b["zh"][1:] or a["layer"] != b["layer"] or
                a["region"] != b["region"] or a.get("depth") != b.get("depth")):
            raise ValueError("Check paired names or layers " + en)
        matched.append((a, b))
    if len({p["zh"][1:] for p in lone}) != len(lone):
        raise ValueError("Potential English-side mismatch")
    return matched, lone


def legs():
    original = {}
    for name in ("manifest", "leg", "limb", "skin"):
        data = read(BODY.parent / "context" / (name + ".json"))
        for part in data["parts"]:
            if part["id"] != "UM41":
                original[part["id"]] = part
    table = rows(DEST / "leg/leg-names.csv", ",")
    if (len(original) != 260 or len(table) != len(original) or
            len({r[0] for r in table}) != len(original) or
            len({r[2] for r in table}) != len(original) or
            len({r[4].casefold() for r in table}) != len(original)):
        raise ValueError("Existing leg name coverage changed")
    for k, other, right, left, en, layer, _ in table:
        p = original[k]
        base = p["zh"].replace("（右侧）", "")
        if (not base or not en or other != "L-" + k or right != "右" + base or
                left != "左" + base or en != p["en"] or layer != p["layer"]):
            raise ValueError("Original or reflected name mismatch " + k)
    return len(table)


def report_names(primary, companion):
    seen, used = {}, {}
    matches = [["版本", "左ID", "左中文", "左英文", "右ID", "右中文", "右英文", "层", "区域", "审核"]]
    solo = [["版本", "ID", "中文", "源英文", "层", "区域", "核对情况", "审核"]]
    reasons = dict(rows(BODY / "lateral-notes.tsv"))
    summary = {}
    for source in (primary, companion):
        parts = source["parts"]
        label = source["dataset"]
        for p in parts:
            k = p["id"].removeprefix("BP3-")
            identity = [p[x] for x in ("zh", "en", "side", "layer")]
            if k in seen and identity != seen[k]:
                raise ValueError("Cross-version FMA label conflict " + k)
            seen[k] = identity
            used[p["id"]] = k
        paired, other = pairs(parts)
        summary[label] = dict(names=len(parts), pairs=len(paired), single=len(other),
                              sides=dict(Counter(p["side"] for p in parts)))
        for a, b in paired:
            matches.append([label, a["id"], a["zh"], a["en"], b["id"], b["zh"], b["en"],
                            a["layer"], a["region"], PENDING])
        for p in other:
            solo.append([label, p["id"], p["zh"], p["en"], p["layer"], p["region"],
                         reasons.pop(p["id"]), PENDING])
    if reasons or len(used) != sum(len(s["parts"]) for s in (primary, companion)):
        raise ValueError("Stale note or duplicate ID")
    summary.update(repeatedConcepts=len(used) - len(seen), distinctConcepts=len(seen),
                   existingLegPairs=legs(), review="pending")
    write_rows(DEST / "lateral-pairs.csv", matches)
    write_rows(DEST / "lateral-single.csv", solo)
    return summary


def file_labels(path, expected):
    labels = {}
    with zipfile.ZipFile(path) as z:
        for name in z.namelist():
            if not name.endswith(".obj"):
                continue
            key = Path(name).stem
            if key in labels or not re.fullmatch(r"FJ\d+M?", key):
                raise ValueError("Unexpected element " + name)
            with z.open(name) as src:
                header = src.read(1024).decode("utf8")
            fields = dict(re.findall(r"^# ([^:\n]+?)[ \t]*:[ \t]*([^\n]*)", header, re.M))
            if fields["File ID"] != key:
                raise ValueError("File ID conflict " + name)
            labels[key] = fields.get("English name", "").strip()
    if set(labels) != expected:
        raise ValueError("Unindexed or missing OBJ")
    return labels


def coverage(source, archive, primary, companion):
    # The two 4.0 hierarchies can group the same FJ elements differently.
    # Do not promote a parent label to an independent mesh.
    expected = {**primary["inputs"], **companion["inputs"], **INVENTORIES}
    for name, sha in expected.items():
        path = archive if name == "isa_BP3D_4.0_obj_99.zip" else source / name
        with path.open("rb") as handle:
            if hashlib.file_digest(handle, "sha256").hexdigest() != sha:
                raise ValueError("Source release changed " + name)
    catalogs, elements = {}, {}
    for name, prefix in (("4.0 IS-A", "isa"), ("4.0 PART-OF", "partof")):
        catalogs[name] = {k: en for k, _, en in rows(source / (prefix + "_parts_list_e.txt"))}
        elements[name] = defaultdict(set)
        for k, _, element in rows(source / (prefix + "_element_parts.txt")):
            elements[name][k].add(element)
    catalogs["3.0"] = dict(rows(source / "parts_list_e.txt"))
    elements["3.0"] = {}
    with zipfile.ZipFile(source / "BodyParts3D_3.0_obj_95.zip") as z:
        for file in z.namelist():
            if file.endswith(".obj"):
                k = Path(file).stem
                elements["3.0"][k] = {k}
    used = {"4.0": {f["element"] for p in primary["parts"] for f in p["sources"] if not f.get("held")},
            "3.0": {p["representation"] for p in companion["parts"]}}
    file_ids = {tag: set().union(*index.values()) for tag, index in elements.items()}
    if not file_ids["4.0 PART-OF"] <= file_ids["4.0 IS-A"]:
        raise ValueError("Inspect additional PART-OF elements")
    headers = file_labels(archive, file_ids["4.0 IS-A"])
    for tag, catalog in catalogs.items():
        if not used[tag[:3]] <= file_ids["3.0" if tag == "3.0" else "4.0 IS-A"]:
            raise ValueError("Unknown source element")
        if not elements[tag].keys() <= catalog.keys():
            raise ValueError("Missing index label")
    table = [["目标", "索引", "命中概念数", "源ID与原名", "对应元素数", "其中已显示元素",
              "同名OBJ头或3.0同ID文件", "检索表达式", "限制"]]
    for title, pattern in rows(BODY / "coverage-queries.tsv"):
        term = re.compile(r"\b(?:" + pattern + r")s?\b", re.I)
        for tag, catalog in catalogs.items():
            result = {k: en for k, en in catalog.items() if term.search(en)}
            selected = set().union(*(elements[tag].get(k, set()) for k in result))
            direct = selected if tag == "3.0" else {k for k in file_ids[tag] if term.search(headers[k])}
            table.append([title, tag, len(result), " | ".join(k + " " + en for k, en in result.items()),
                          len(selected), len(selected & used[tag[:3]]), " ".join(sorted(direct)), pattern,
                          "仅作索引筛查，命中含上位概念和组成部分，未命中不排除异名或未标注表面"])
    write_rows(DEST / "source-coverage.csv", table)
    # A 4.0 PART-OF lobe label describes constituent objects. List every
    # member and inspect its pinned IS-A OBJ title before classifying it.
    members = [["4.0 PART-OF 概念", "原名", "FJ", "4.0 IS-A 文件头原名", "4.0 收录", "3.0 同ID独立网格", "审核"]]
    tag = "4.0 PART-OF"
    for k in ("FMA7333", "FMA7337", "FMA7370", "FMA7371", "FMA7383"):
        for key in sorted(elements[tag][k]):
            if not re.search(r"arter|vein|bronch", headers[key], re.I):
                raise ValueError("Check possible additional lung surface " + key)
            members.append([k, catalogs[tag][k], key, headers[key],
                            "是" if key in used["4.0"] else "否",
                            "是" if k in file_ids["3.0"] else "否", PENDING])
    write_rows(DEST / "lobe-elements.csv", members)
    return {"partOfInputs": INVENTORIES, "concepts": {k: len(v) for k, v in catalogs.items()},
            "elements": {k: len(v) for k, v in file_ids.items()},
            "lobeElements": len({r[2] for r in members[1:]}),
            "additionalPartOfElements": len(file_ids["4.0 PART-OF"] - file_ids["4.0 IS-A"]),
            "selectedElements": {k: len(v) for k, v in used.items()}}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--archive", type=Path)
    args = parser.parse_args()
    primary, companion = read(BODY / "manifest.json"), read(BODY / "comparison/manifest.json")
    archive = args.archive or args.source / "isa_BP3D_4.0_obj_99.zip"
    info = coverage(args.source, archive, primary, companion)
    info["labels"] = report_names(primary, companion)
    write_json(DEST / "source-identity.json", info)
    print(json.dumps(info, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
