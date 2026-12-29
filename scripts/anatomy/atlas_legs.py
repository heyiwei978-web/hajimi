"""Read-only check of #248 meshes, their reflected instance and named contacts.

Run from the repo with Python 3.12 + Node 22. Output is separate from #248.
"""
import argparse
import csv
import gzip
import hashlib
import io
import json
import subprocess
from pathlib import Path

import numpy as np
import trimesh

from atlas_geometry import BASE, TUBES, audit, gap, mesh, report, write_json, write_rows

ORIGINAL = BASE / "content/anatomy/context"
EVIDENCE = BASE / "docs/anatomy-contact"
FEET = {("UM62", "NRBX"), ("UM63", "NRAH"), ("UM64", "NRMB"),
        ("UM65", "NRFB"), ("UM66", "NRQP")}


def sources():
    parts, meshes, files = {}, {}, {}
    for key in ("manifest", "leg", "limb", "skin"):
        data = json.loads((ORIGINAL / (key + ".json")).read_text(encoding="utf-8"))
        for part in data["parts"]:
            if part["id"] != "UM41":
                parts[part["id"]] = part
        for m in data["models"].values() if key == "limb" else [data["model"]]:
            raw = (ORIGINAL / m["file"]).read_bytes()
            files[m["file"]] = hashlib.sha256(raw).hexdigest()
            assert files[m["file"]] == m["sha256"]
            glb = gzip.decompress(raw)
            assert hashlib.sha256(glb).hexdigest() == m["glbSha256"]
            scene = trimesh.load(io.BytesIO(glb), file_type="glb", process=False)
            for name in scene.graph.nodes_geometry:
                transform, key = scene.graph[name]
                assert np.array_equal(transform, np.eye(4))
                obj = scene.geometry[key]
                if name != "UM41":
                    meshes[name] = mesh(obj.vertices * 1000, obj.faces)
    files["contact.bin.gz"] = hashlib.sha256((ORIGINAL / "contact.bin.gz").read_bytes()).hexdigest()
    assert len(meshes) == 260 and set(meshes) == set(parts)
    return parts, meshes, files


def decoded(raw):
    # The same JS Float32Array operations as contact_check.py and the viewer.
    js = """
import {contactPositions} from './js/anatomy-transport.mjs';
import {gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
const b = gunzipSync(readFileSync('content/anatomy/context/contact.bin.gz'));
const start = b.readUInt32LE()+4, {parts} = JSON.parse(b.subarray(4,start));
const input = readFileSync(0);
let offset = 0;
const out = [];
for (const [id,n] of JSON.parse(process.argv[1])) {
  const v = new Float32Array(input.buffer,input.byteOffset+offset,n*3);
  offset += n*12;
  const q = parts[id]?.offset == null ? v : contactPositions(v,b.subarray(start),parts[id]);
  out.push(Buffer.from(q.buffer,q.byteOffset,q.byteLength));
}
process.stdout.write(Buffer.concat(out));
"""
    shape = [[k, len(m.vertices)] for k, m in raw.items()]
    payload = (np.vstack([m.vertices for m in raw.values()]) / 1000).astype("<f4")
    out = subprocess.run(["node", "--input-type=module", "-e", js, json.dumps(shape)],
                         cwd=BASE, check=True, input=payload.tobytes(), stdout=subprocess.PIPE).stdout
    v = np.frombuffer(out, "<f4").reshape(payload.shape).astype(float) * 1000
    chunks = np.split(v, np.cumsum([n for k, n in shape])[:-1])
    return {k: mesh(points, raw[k].faces) for k, points in zip(raw, chunks)}


def attachment_rows(parts, right, left):
    # Reviewed separately from the geometry. Never infer a target by proximity.
    rows = [["结构", "束", "原指定目标", "类别", "原记录 mm", "右侧 mm", "左侧镜像 mm", "说明"]]
    with (EVIDENCE / "attachments.csv").open(encoding="utf-8", newline="") as stream:
        pins = list(csv.reader(stream))[1:]
    assert len(pins) == 73
    for name, sequence, other, _, expected, *_ in pins:
        k, target = name.split()[0], other.split()[0]
        root = parts[target]["layer"] == "muscle"
        distances = []
        for side in (right, left):
            source = side[k]
            if sequence != "整体":
                runs = parts[k]["runs"]
                i = int(sequence) - 1
                first = sum(r["stations"] for r in runs[:i]) * 12
                stop = first + 12 * runs[i]["stations"]
                if root:
                    assert runs[i]["muscle"] == target
                    stop = first + 60
                else:
                    first = stop - 24
                f = source.faces
                f = f[(f.min(1) >= first) & (f.max(1) < stop)]
                source = mesh(source.vertices[first:stop], f - first)
            distances.append(round(gap(source, side[target]), 6))
        assert abs(distances[0] - float(expected)) < 0.00002, (k, sequence, distances, expected)
        assert distances[0] == distances[1] and distances[1] <= 2
        rows.append([name, sequence, other, "肌腹根部" if root else "整体" if sequence == "整体" else "指定骨端",
                     expected, *distances, "局部最短距离，待医学审核"])
    return rows


def main(dest):
    parts, raw, hashes = sources()
    right = decoded(raw)
    left = {k: mesh(m.vertices * [-1, 1, 1], m.faces[:, ::-1]) for k, m in right.items()}
    print("source and corrected right, then mirrored left", flush=True)
    pre, after, reflect = [audit(parts, meshes) for meshes in (raw, right, left)]
    assert [len(x[1]) for x in pre[:3]] == [90, 29, 109]
    assert set(after[2][1]) == FEET and not after[0][1] and not after[1][1]
    assert after == reflect
    with (EVIDENCE / "interfaces.csv").open(encoding="utf-8", newline="") as stream:
        baseline = {(row[0].split()[0], row[1].split()[0]): (int(row[2]), int(row[3]))
                    for row in list(csv.reader(stream))[1:]}
    for p, q in zip(pre[:3], after[:3]):
        for pair in set(p[1]) | set(q[1]):
            assert baseline[pair] == (p[1].get(pair, 0), q[1].get(pair, 0)), pair

    def reason(a, b):
        if (a, b) in FEET:
            return "既有足部肌支接触，待医学审核"
        for child, parent in [(a, b), (b, a)]:
            if any(j.get("parent") == parent for run in parts[child].get("runs", [])
                   for j in run.get("joins", [])):
                return "原清单有分支连接记录，接触范围待医学审核"
        return "未确认管壁交会性质，待修及医学审核"

    counts = report(pre, after, parts, dest / "leg-interfaces.csv", reason)
    # The mirror is applied *after* the authored overlay. No second fitting.
    report(after, reflect, parts, dest / "left-interfaces.csv", reason, "L-")
    pins = attachment_rows(parts, right, left)
    write_rows(dest / "leg-attachments.csv", pins)
    courses = [["原ID", "镜像ID", "中文名", "英文原名", "既有校正最大位移 mm", "本轮局部位移 mm", "状态"]]
    for k, p in parts.items():
        if p["layer"] in TUBES:
            maximum = float(np.linalg.norm(right[k].vertices - raw[k].vertices, axis=1).max())
            courses.append([k, "L-"+k, p["zh"], p["en"], round(maximum, 4), 0,
                            "超过 10 mm，待医学审核" if maximum > 10 else "待医学审核"])
    write_rows(dest / "leg-paths.csv", courses)
    names = [["右ID", "左ID", "右中文", "左中文", "源英文", "层", "审核"]]
    for k, p in parts.items():
        assert p["zh"] and p["en"]
        zh = p["zh"].replace("（右侧）", "")
        names.append([k, "L-"+k, "右"+zh, "左"+zh, p["en"], p["layer"], "镜像教学示意，待医学审核"])
    write_rows(dest / "leg-names.csv", names)
    result = dict(method="AABB + libigl CGAL intersect_other, rendered float32", source=hashes,
                  beforeAndAfter248=counts, mirrorIdentical=after == reflect,
                  legNames=len(names)-1, vesselsAndNerves=len(courses)-1, pins=len(pins)-1,
                  pinsOver2mm=sum(r[6] > 2 for r in pins[1:]),
                  priorCoursesOver10mm=[r[0] for r in courses[1:] if r[4] > 10],
                  newCoursesOver10mm=[], review="pending")
    write_json(dest / "leg-checks.json", result)
    print(result)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("dest", type=Path)
    main(parser.parse_args().dest)
