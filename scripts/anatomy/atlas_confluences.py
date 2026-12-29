"""Optional display-only vein trials with matched motion across confluences.

A connected patch of touching vein triangles is a single degree of freedom.
Arteries and nerves remain fixed. Reject any change of the vein/vein triangle
pairs, new intersection, coverage regression, excessive strain or large shift.
"""
from collections import Counter

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra,connected_components
from scipy.spatial import cKDTree

from atlas_geometry import mesh, TUBES, write_rows
from atlas_relax import Sheet, intersect, scan, self_count, stored
from atlas_tubes import unit, normals, plausible, contacts, nested


class Veins:
    def __init__(self, parts, models, checks):
        self.keys = sorted(k for k,p in parts.items() if p.get("vein"))
        veins = set(self.keys)
        self.index = {}
        edges, lengths = [],[]
        locked = []
        count = 0
        for k in self.keys:
            obj = models[k]
            ids = np.arange(len(obj.vertices), dtype=np.int32)+count
            self.index[k]=ids
            edges.append(obj.edges_unique+count)
            lengths.append(obj.edges_unique_length)
            if not obj.is_volume or self_count(obj):
                locked.append(ids)
            count += len(ids)
        join = []
        self.targets = []
        for (a,b),(i,j) in sorted(checks.items()):
            if b in veins:
                a,b,i,j = b,a,j,i
            if a not in veins:
                continue
            left = self.index[a][models[a].faces[i]]
            if b in veins:
                right = self.index[b][models[b].faces[j]]
                # All six vertices of two intersecting triangles must share
                # the exact same translation, also across transitive links.
                pair = np.column_stack((left,right))
                join.append(np.column_stack((pair[:,0].repeat(5),pair[:,1:].ravel())))
            elif parts[b]["layer"]=="nerve":
                locked.append(np.unique(left))
            else:
                self.targets.append((len(i),a,b))
        if not count:
            return
        link = np.vstack(join).T if join else np.empty((2,0),dtype=int)
        ties = csr_matrix((np.ones(link.shape[1]),tuple(link)),shape=(count,count))
        n,labels = connected_components(ties,directed=False)
        self.labels = labels
        self.offsets = {k:labels[ids] for k,ids in self.index.items()}
        pairs = labels[np.vstack(edges)]
        length = np.concatenate(lengths)
        # Several edges may collapse onto the same graph edge. Take the
        # shortest rather than summing weights in the sparse constructor.
        code = np.sort(pairs.astype(np.int64),axis=1)
        key = code[:,0]*n+code[:,1]
        order = np.lexsort((length,key))
        pick = order[np.r_[True,np.diff(key[order])!=0]]
        pick = pick[code[pick,0]!=code[pick,1]]
        self.graph = csr_matrix((length[pick],tuple(code[pick].T)),shape=(n,n))
        self.border = (self.geodesic(np.unique(labels[np.concatenate(locked)])) if locked else
                       np.full(n,np.inf))

    def geodesic(self,seeds):
        return dijkstra(self.graph, directed=False, indices=seeds, min_only=True, limit=20.)

    def fields(self,k,vertices,models):
        groups = np.unique(self.offsets[k][vertices])
        if self.border[groups].min()<.25:
            return
        dist = self.geodesic(groups)
        tree = cKDTree(models[k].vertices[vertices])
        near = {key:dist[ids] for key,ids in self.offsets.items() if dist[ids].min() < 20.}
        for radius in (9.,5.,14.,2.5,19.,1.25):
            weight = np.minimum(np.maximum(1.-dist/radius,0),np.minimum(self.border/radius,1.))
            if weight[groups].min()<.5:
                continue
            weight = weight**2*(3.-2.*weight)
            active = {}
            for key in near:
                v = weight[self.offsets[key]]
                moved = np.flatnonzero(v>1.e-6)
                if not len(moved):
                    continue
                if np.max(tree.query(models[key].vertices[moved])[0])>22.:
                    break
                active[key]=np.where(v>1.e-6,v,0.)[:,None]
            else:
                if k in active:
                    yield radius,active


def directions(vein,artery,hits):
    i,j = hits
    a,b = -normals(vein,i), normals(artery,j)
    points = np.vstack((vein.vertices[np.unique(vein.faces[i])],
                        artery.vertices[np.unique(artery.faces[j])]))
    delta = vein.triangles_center[np.unique(i)].mean(0)-artery.triangles_center[np.unique(j)].mean(0)
    axis = np.linalg.svd(points-points.mean(0),full_matrices=False)[2][-1]
    if np.dot(axis,a+b)<0:
        axis=-axis
    seen = []
    for value in [unit(a+b),a,b,axis,unit(delta)]:
        if np.linalg.norm(value)>.99 and not any(v@value>.999 for v in seen):
            seen.append(value)
            yield value


def shifted(model,w,d):
    return mesh(stored(model.vertices+w*d),model.faces)


def patch(old,new):
    changed = np.flatnonzero((old.vertices!=new.vertices).any(1))
    if not len(changed):
        return None
    tris = old.faces[np.isin(old.faces,changed).any(1)]
    nodes = np.unique(tris)
    points = np.vstack((old.vertices[nodes],new.vertices[nodes]))
    return points.min(0),points.max(0)


class Study:
    def __init__(self,parts,raw,models):
        self.parts,self.raw,self.models = parts,raw,models
        self.bounds = {k:m.bounds.copy() for k,m in models.items()}
        self.sheets = {}
        self.history = {}

    def sheet(self,k):
        if k not in self.sheets:
            self.sheets[k]=Sheet(self.models[k])
        return self.sheets[k]

    def contacts(self,k,b):
        if (k,b) not in self.history:
            self.history[k,b]=contacts(self.sheet(k),self.sheet(b))
        return self.history[k,b]

    def test(self,k,artery,changes):
        updated = {i:Sheet(obj) for i,obj in changes.items()}
        spans = {i:patch(self.models[i],obj) for i,obj in changes.items()}
        for a,span in spans.items():
            if span is None:
                continue
            lo,hi = span
            for b,(low,high) in self.bounds.items():
                if a==b or (a==k and b==artery):
                    continue
                if b in changes:
                    low,high = np.minimum(low,updated[b].lo),np.maximum(high,updated[b].hi)
                if (hi<low).any() or (lo>high).any():
                    continue
                old = self.contacts(a,b)
                now = contacts(updated[a],updated[b] if b in updated else self.sheet(b))
                if now - old:
                    return "与其他结构新增交叉面"
                if self.parts[b]["layer"] in TUBES:
                    if self.parts[b].get("vein") or self.parts[b]["layer"]=="nerve":
                        if old!=now:
                            return "管道交会改变"
                    if not now and old and nested(changes[a],changes.get(b,self.models[b])):
                        return "管道包埋"
        if nested(changes[k],self.models[artery]):
            return "动静脉包埋"
        return ""

    def trial(self,k,other,weights,direction):
        current = self.models[k]
        main = shifted(current,weights[k],direction)
        if intersect(Sheet(main),self.sheet(other)) is not None:
            return "未分开"
        if not plausible(self.raw[k],main):
            return "静脉形变限制"
        changes = {k:main}
        for j,w in weights.items():
            if k==j:
                continue
            q = shifted(self.models[j],w,direction)
            if not plausible(self.raw[j],q):
                return "邻静脉形变限制"
            changes[j]=q
        reason = self.test(k,other,changes)
        if not reason:
            for j,q in changes.items():
                self.sheets[j]=Sheet(q)
                self.bounds[j]=q.bounds.copy()
                self.models[j]=q
                d = np.linalg.norm(q.vertices-self.raw[j].vertices,axis=1).max()
                if d>0:
                    self.parts[j].update(routeShiftMm=round(float(d),6),displayTriangles=len(q.faces))
            self.history.clear()
        return reason


def consider(graph,study,k,other):
    counts = Counter()
    m = study.models[k]
    hits = intersect(study.sheet(k),study.sheet(other))
    if hits is None:
        return "同轮已分离",0,0,[],""
    vertices = np.unique(m.faces[hits[0]])
    weights = list(graph.fields(k,vertices,study.models))
    if not weights:
        return "保留",0,0,[],"交会涉及锁定结构或超出局部范围"
    choices = list(directions(m,study.models[other],hits))
    for distance in (.025,.055,.10,.17,.25,.34,.45,.60,.76,.94,1.15,1.35,1.49):
        for d in choices:
            # All vertices of a crossed face share the full displacement
            # except where a locked neighbourhood attenuates the field.
            failed_full = False
            for radius,w in weights:
                full = w[k][vertices].min()>.999999999
                if full and failed_full:
                    continue
                reason = study.trial(k,other,w,d*distance)
                if not reason:
                    return "已分离",radius,distance,sorted(w),"同移相交三角面，保留全部静脉交会"
                counts[reason]+=1
                if full and reason=="未分开":
                    # Check just the original intersecting faces. Only skip
                    # future radii if these identical rigid faces still hit.
                    q=shifted(m,w[k],d*distance)
                    assert w[k][vertices].max()<=1.
                    still = intersect(Sheet(q),study.sheet(other))
                    failed_full = (np.all(w[k][vertices]==1.) and still is not None and
                                   bool(np.intersect1d(still[0],hits[0]).size))
    return "保留",0,0,[],"、".join(sorted(counts)) or "无可靠法向"


def match(parts,raw,models,dest):
    tubes = {k:v for k,v in models.items() if parts[k]["layer"] in TUBES}
    before = scan(parts,tubes)[3][1]
    graph = Veins(parts,models,before)
    study = Study(parts,raw,models)
    rows = [["静脉ID","静脉","动脉ID","动脉","调整前面数对","结果","传播半径 mm","试验位移 mm",
             "联动静脉","原因"]]
    for i,(n,k,b) in enumerate(sorted(graph.targets)):
        event,radius,step,group,note = consider(graph,study,k,b)
        rows.append([k,parts[k]["zh"],b,parts[b]["zh"],n,event,radius,step,
                     " ".join(group),note+"，待医学审核"])
        if event!="保留" or i%10==0:
            print("Confluence trial",i,k,b,n,event,radius,step,len(group),note,flush=True)
    if not graph.targets:
        return
    after = scan(parts,{k:models[k] for k in tubes})[3][1]
    if set(after)-set(before):
        raise ValueError("New tube pair")
    for (a,b),(i,j) in before.items():
        if (a,b) not in after:
            if (not (parts[a].get("vein") or parts[b].get("vein")) or
                parts[a].get("vein")==parts[b].get("vein") or
                parts[a]["layer"]!="vessel" or parts[b]["layer"]!="vessel" or nested(models[a],models[b])):
                raise ValueError("Invalid separation")
        elif parts[a].get("vein") and parts[b].get("vein"):
            if set(zip(i,j))!=set(zip(*after[a,b])):
                raise ValueError("Confluence changed")
    write_rows(dest/"vein-groups.csv",rows)
    print("Tube contacts",len(before),len(after),"adjusted",
          {k:p["routeShiftMm"] for k,p in parts.items() if p.get("routeShiftMm")},flush=True)


if __name__ == "__main__":
    import argparse
    from pathlib import Path
    from atlas_review import exported, DEST
    parser = argparse.ArgumentParser(description="Trial only. Never writes model bytes or manifests.")
    parser.add_argument("directory",type=Path)
    parser.add_argument("--report",type=Path,default=DEST)
    args = parser.parse_args()
    match(*exported(args.directory),args.report)
