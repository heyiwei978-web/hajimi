"""Re-check the actual decoded contact overlay against all source triangles."""

import csv
import json
import random
import subprocess
from functools import lru_cache
from contact import (
    ROOT,
    M,
    P,
    bind,
    tree,
    pairs,
    detect,
    bones,
    muscles,
    tendons,
    paths,
    subset,
    rings,
    sources,
    fcl,
    np,
    itertools,
    length,
    self_pairs,
)

PROOF = ROOT.parents[2] / "docs/anatomy-contact"
PROOF.mkdir(exist_ok=True)


def decode():
    # Use the same JS float32 decoder as WebGL. Avoid auditing the solver's
    # intermediate float64 state, which may have different near-contacts.
    script = """
import {contactPositions} from './js/anatomy-transport.mjs';
import {gunzipSync} from 'node:zlib';
import {readFileSync,writeSync} from 'node:fs';
const b=gunzipSync(readFileSync('content/anatomy/context/contact.bin.gz'));
const start=b.readUInt32LE()+4, {parts}=JSON.parse(b.subarray(4,start));
const input=readFileSync(0);
let index=0;
for(const [id,n] of JSON.parse(process.argv[1])){
  const v=new Float32Array(input.buffer,input.byteOffset+index,n*3);
  index+=n*12;
  const q=parts[id]?.offset==null?v:contactPositions(v,b.subarray(start),parts[id]);
  const chunk=Buffer.from(q.buffer,q.byteOffset,q.byteLength);
  let pos=0;
  while(pos<chunk.length) pos+=writeSync(1,chunk,pos,chunk.length-pos);
}
"""
    payload = np.vstack([sources[k] for k in M])
    shape = [[k, len(m.vertices)] for k, m in M.items()]
    out = subprocess.run(
        ["node", "--input-type=module", "-e", script, json.dumps(shape)],
        cwd=ROOT.parents[2],
        check=True,
        input=(payload * 0.001).astype("<f4").tobytes(),
        stdout=subprocess.PIPE,
    ).stdout
    v = np.frombuffer(out, dtype="<f4").astype(float).reshape(payload.shape) * 1000
    for k, part in zip(M, np.split(v, np.cumsum([n for k, n in shape])[:-1])):
        M[k].vertices = part
    for k in bones:
        assert np.array_equal(sources[k], M[k].vertices)


def attachments():
    @lru_cache(None)
    def target(k):
        return tree(k)

    def gap(k, b, start, end):
        m = M[k]
        f = m.faces
        selected = f[(f.min(1) >= start) & (f.max(1) < end)] - start
        a = fcl.BVHModel()
        a.beginModel(len(selected), end - start)
        a.addSubModel(m.vertices[start:end], selected)
        a.endModel()
        return fcl.distance(
            fcl.CollisionObject(a), target(b), fcl.DistanceRequest(), fcl.DistanceResult()
        )

    tips = {(k, i + 1, b): gap(k, b, ids[-2, 0], ids[-1, -1] + 1) for k, i, b, ids in bind()}
    for k, b in [("UM13", "UM4"), ("UM13", "UM2"), ("UM14", "UM4"), ("UM67", "UM35")]:
        tips[k, 0, b] = gap(k, b, 0, len(M[k].vertices))
    roots = {}
    for k in tendons:
        if not k.startswith("TN"):
            continue
        start = 0
        for i, (r, s) in enumerate(rings(k)):
            if r.get("muscle"):
                b = r["muscle"]
                roots[k, i + 1, b] = gap(k, b, start, start + 60)
            start += s.size // 3
    return tips, roots


def intersections():
    return {(a, b): len(c) for a, b, c in detect(pairs())}


def write_csv(file, rows):
    with (PROOF / file).open("w", encoding="utf-8", newline="") as stream:
        csv.writer(stream, lineterminator="\n").writerows(rows)


if __name__ == "__main__":
    before = intersections()
    pre, prior = attachments()
    decode()
    after = intersections()
    tips, roots = attachments()
    assert len(roots) == 24 and len(tips) == 49 and max(roots.values()) <= 0.01
    assert set(after) == {
        ("UM62", "NRBX"),
        ("UM63", "NRAH"),
        ("UM64", "NRMB"),
        ("UM65", "NRFB"),
        ("UM66", "NRQP"),
    }
    assert not list(detect(itertools.product(tendons + ["UM13"] + paths, bones)))
    assert not list(detect(itertools.product(subset("skin"), muscles + paths)))
    assert all(0 <= d < (0.005 if i else 0.05) for (k, i, b), d in tips.items())
    assert all(
        len(self_pairs(k, m.vertices)) <= len(self_pairs(k, sources[k]))
        for k, m in M.items()
        if k in muscles
    )
    for label, data in [("before", before), ("after", after)]:
        for group in (muscles, bones, paths):
            hits = [n for (a, b), n in data.items() if b in group]
            print(label, P[group[0]]["layer"], len(hits), sum(hits))
    print("max tip mm", max(d for (k, i, b), d in tips.items() if i))
    print(
        "max muscle movement mm",
        max(float(length(M[k].vertices - sources[k]).max()) for k in muscles),
    )
    print(
        "max course movement mm", max(float(length(M[k].vertices - sources[k]).max()) for k in paths)
    )
    rows = [["结构", "相邻结构", "原相交三角面对数", "校正后", "备注"]]
    for a, b in sorted(before.keys() | after.keys()):
        rows.append(
            [
                a + " " + P[a]["zh"],
                b + " " + P[b]["zh"],
                before.get((a, b), 0),
                after.get((a, b), 0),
                "末肌支接触，待医学审核" if (a, b) in after else "待医学审核",
            ]
        )
    write_csv("interfaces.csv", rows)
    rows = [["结构", "束序号", "对照面", "原最短间隙 mm", "校正后 mm", "抽样", "状态"]]
    sample = random.Random(244).sample([key for key in tips if key[1]], 5)
    for key, d in list(tips.items()) + list(roots.items()):
        k, i, b = key
        original = pre[key] if key in tips else prior[key]
        row = [
            k + " " + P[k]["zh"],
            i or "整体",
            b + " " + P[b]["zh"],
            "相交" if original < 0 else round(original, 5),
            "相交" if d < 0 else round(d, 5),
            "✓" if key in sample else "",
            "待医学审核",
        ]
        if key in sample:
            print(row)
        rows.append(row)
    write_csv("attachments.csv", rows)
