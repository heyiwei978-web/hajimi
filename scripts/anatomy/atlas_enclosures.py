"""Screen disconnected patches that would escape a face-only crossing report.

Enumerate muscle versus muscle, bone and vessel/nerve in each release separately.
This is a screening signal on triangulations, not a statement about anatomy.
"""
import argparse
from collections import Counter
import csv
from pathlib import Path

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components

from atlas_geometry import KINDS, tests, write_json, write_rows
from atlas_relax import Sheet, intersect
from atlas_review import DEST, exported
from atlas_source import ROOT


def winding(sheet, probes):
    # Evaluate the solid-angle sum directly in float64 for these small sets
    # of probes. No tree approximation near an open or irregular boundary.
    result = []
    dot = lambda a,b: np.einsum("ij,ij->i",a,b)
    tri = sheet.v[sheet.f]
    for p in probes:
        a,b,c = (tri-p).transpose(1,0,2)
        x,y,z = (np.sqrt(dot(u,u)) for u in (a,b,c))
        if (np.minimum(np.minimum(x,y),z) == 0).any():
            raise ValueError("Coincident unused sample")
        denominator = x*y*z + dot(a,b)*z + dot(b,c)*x + dot(c,a)*y
        numerator = dot(a,np.cross(b,c))
        result.append(np.arctan2(numerator,denominator).sum()/(2*np.pi))
    return np.asarray(result)


class Components(Sheet):
    def __init__(self, obj):
        super().__init__(obj)
        # Group through shared vertex indices. Do not close holes, merge
        # coincident vertices, delete fragments or modify the displayed mesh.
        edges = np.concatenate((self.f[:, :2], self.f[:, 1:]), axis=0)
        shape = (len(self.v),)*2
        graph = csr_matrix((np.ones(len(edges),dtype=np.uint8),tuple(edges.T)),shape=shape)
        _, labels = connected_components(graph,directed=False)
        _, self.first, self.group, self.sizes = np.unique(
            labels[self.f[:,0]],return_index=True,return_inverse=True,return_counts=True)
        self.samples = self.v[self.f[self.first,0]]
        self.sealed = bool(obj.is_volume)

    def examine(self, other, touched):
        candidate = ((self.samples >= other.lo) & (self.samples <= other.hi)).all(axis=1)
        candidate[self.group[touched]] = False
        ids = np.flatnonzero(candidate)
        if not len(ids):
            return
        values = winding(other,self.samples[ids])
        if not np.isfinite(values).all():
            raise ValueError("Non-finite winding")
        for group in ids[np.abs(values) > .5]:
            indices = np.flatnonzero(self.group == group)
            v = self.v[np.unique(self.f[indices])]
            # Sample extrema and face centres as a second check. For an
            # open boundary these probes can disagree even without crossings.
            extrema = np.unique(np.r_[v.argmin(0),v.argmax(0)])
            chosen = np.unique(np.linspace(0,len(indices)-1,min(len(indices),5),dtype=int))
            centres = self.v[self.f[indices[chosen]]].mean(axis=1)
            sample = np.unique(np.vstack([self.samples[group],v[extrema],centres]),axis=0)
            val = np.abs(winding(other,sample))
            if not np.isfinite(val).all():
                raise ValueError("Non-finite secondary winding")
            yield [int(self.first[group]),int(self.sizes[group]),len(val),int((val>.5).sum()),
                   round(float(val.min()),7),round(float(val.max()),7),
                   *[round(float(x),5) for x in self.samples[group]],
                   "是" if other.sealed else "否"]


def run(directory, source, report, output):
    parts,raw,display = exported(directory,source)
    with (report/"interfaces.csv").open(encoding="utf8",newline="") as f:
        expected = {(a,b):(kind,int(before),int(after)) for kind,a,_,b,_,before,after,_ in csv.reader(f)
                    if kind in KINDS[:3]}
    remaining = {k for k,v in expected.items() if v[2]}
    columns = ["版本面","类别","被检查结构","名称","部位","参照结构","参照名","参照部位","结构对交叉面数",
               "分量首面序号","分量面数","复核点数","绝对绕数过半点数","最小绝对绕数","最大绝对绕数",
               "首点X mm","首点Y mm","首点Z mm","参照通过网格体积检查","图谱链接","限制"]
    rows = []
    counts = {}
    signals = {}
    for pass_id,(version,models) in enumerate([("原面",raw),("展示面",display)]):
        print("Scanning",version,flush=True)
        sheets = {}
        count = Counter()
        results = set()
        for kind,pairs in zip(KINDS[:3],tests(parts,models)[:3]):
            seen = set()
            for a,b in pairs:
                count["pairs"] += 1
                if a not in sheets:
                    sheets[a] = Components(models[a])
                if b not in sheets:
                    sheets[b] = Components(models[b])
                left,right = sheets[a],sheets[b]
                if ((left.hi < right.lo) | (right.hi < left.lo)).any():
                    continue
                record = expected.get((a,b))
                count["boxes"] += 1
                if not count["boxes"]%1000:
                    print(version,kind,count,flush=True)
                # All crossing face counts have already been measured on these
                # exported surfaces. Fetch the indices only for positive rows.
                hits = intersect(left,right) if record and record[1+pass_id] else None
                i,j = (np.empty(0,dtype=int),)*2 if hits is None else hits
                if len(i) != (record[1+pass_id] if record else 0):
                    raise ValueError("Surface mismatch "+a+" "+b)
                if len(i):
                    count["contacts"] += 1
                    seen.add((a,b))
                for k,l,faces in [(a,b,i),(b,a,j)]:
                    for observation in sheets[k].examine(sheets[l],faces):
                        results.add((a,b,k))
                        count["patches"] += 1
                        if not len(i):
                            count["withoutSurface"] += 1
                        if observation[2] == observation[3]:
                            count["corroborated"] += 1
                        link = "/anatomy?atlas=whole&structure="+k
                        if (a,b) in remaining:
                            link = "/anatomy?atlas=whole&contact="+a+"~"+b
                        rows.append([version,kind,k,parts[k]["zh"],parts[k]["region"],l,
                                     parts[l]["zh"],parts[l]["region"],len(i),*observation,link,
                                     "分量本身无交叉面。取样不代表整片包埋。开放、自交、重合边界均可能误报。待医学审核"])
            if seen != {k for k,v in expected.items() if v[0]==kind and v[1+pass_id]}:
                raise ValueError("Missing pairs "+kind)
            print(version,kind,count,flush=True)
        counts[version] = dict(count)
        signals[version] = results
    change = lambda a,b: sorted([list(pair) for pair in signals[a]-signals[b]])
    info = dict(counts=counts,newDirections=change("展示面","原面"),lostDirections=change("原面","展示面"))
    rows.sort(key=lambda r:(r[0]!="展示面",bool(r[8]),r[1],r[2],r[5],r[9]))
    write_rows(output/"muscle-inclusions.csv",[columns,*rows])
    write_json(output/"muscle-inclusions.json",info)
    print("Completed",len(rows),"new directions",len(info["newDirections"]),flush=True)


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--models",type=Path,required=True)
    cli.add_argument("--dest",type=Path,default=DEST)
    cli.add_argument("--companion",action="store_true")
    args = cli.parse_args()
    suffix = "comparison" if args.companion else ""
    run(args.models,ROOT/suffix,DEST/suffix,args.dest/suffix)
