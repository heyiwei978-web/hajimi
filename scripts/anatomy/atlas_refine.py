"""Revisit rejected display interfaces by testing smaller, lower-loss subsets."""
from collections import defaultdict
from functools import lru_cache

import manifold3d as md
from scipy.spatial import cKDTree

from atlas_geometry import write_rows
from atlas_relax import (Sheet, clean, clearance, guard, intersect, prepare, scan,
                         self_count, sizes, to_mesh)
from atlas_review import distance
from atlas_source import ROOT, table


def neighborhoods(checks):
    graph = defaultdict(set)
    for _, group in checks[:3]:
        for a, b in group:
            graph[a].add(b)
            graph[b].add(a)
    return graph


def references(parts):
    targets = defaultdict(set)
    scope = ROOT/"comparison" if all(p["stage"]=="comparison" for p in parts.values()) else ROOT
    for row in table("targets",scope):
        k,b = row["source"],row["target"]
        if k in parts and b in parts:
            targets[k].add(b)
    return targets


def near_preserved(a, candidate, targets):
    for target in targets:
        # An actual vertex pair within 2 mm already proves proximity.
        if cKDTree(target.vertices).query(candidate.vertices,distance_upper_bound=2.)[0].min() <= 2.:
            continue
        d = distance(candidate,target)
        if d > 2.:
            old = distance(a,target)
            if old <= 2. or d > old+.015:
                return False
    return True


class LocalStudy:
    def __init__(self, parts, models, current):
        self.parts = parts
        self.models = models
        self.relations = neighborhoods(current)
        self.goals = references(parts)
        self.bounds = {k: obj.bounds.copy() for k,obj in models.items() if parts[k]["layer"] in
                       ("muscle","vessel","nerve","bone")}
        self.sheets = {}

    def sheet(self, k):
        if k not in self.sheets:
            self.sheets[k] = Sheet(self.models[k])
        return self.sheets[k]

    def validate(self, k, q):
        old = self.relations[k]
        here = Sheet(q)
        neighbors = set()
        for b, (lo,hi) in self.bounds.items():
            if k == b or (here.hi<lo).any() or (here.lo>hi).any():
                continue
            if intersect(here,self.sheet(b)) is not None:
                if b not in old:
                    return set(),"引入新交叉"
                neighbors.add(b)
        cleared = old-neighbors
        if not cleared:
            return set(),"交叉对未减少"
        if not near_preserved(self.models[k], q, [self.models[b] for b in sorted(self.goals[k])]):
            return set(),"邻域间距增大"
        return cleared,""

    def apply(self, k, q, cleared):
        self.models[k] = q
        self.bounds[k] = q.bounds.copy()
        self.sheets.pop(k,None)
        for b in cleared:
            self.relations[b].remove(k)
            self.relations[k].remove(b)


def subtract(src,tools,m,base,closed_limit):
    if not tools:
        return None,"没有可用闭合体"
    op = md.Manifold.batch_boolean([src,*tools],md.OpType.Subtract)
    if not op.num_tri() or op.volume() < .9*base.volume:
        return None,"体积保护"
    result = to_mesh(op.simplify(.004))
    if not result.is_watertight or self_count(result)>closed_limit:
        result = clean(result)
    if result.volume < .9*base.volume or result.volume > m.volume*1.003:
        return None,"体积保护"
    reason = guard(base,result,closed_limit)
    return (None,reason) if reason else (result,"")


def refine_fixed(parts,raw,models,rejected,dest):
    current = scan(parts,models,include_tubes=False)
    print("Prior to focused adjustments",sizes(current),flush=True)
    study = LocalStudy(parts,models,current)
    @lru_cache(maxsize=100)
    def cutter(b):
        obj = prepare(models[b])
        return clearance(obj,.032) if obj is not None else None
    goals = [(k,{b for b in peers if parts[b]["layer"]!="muscle"})
             for k,peers in study.relations.items() if parts[k]["layer"]=="muscle"]
    log = [["ID","肌肉","原先未通过原因","固定邻居数","采用修整","消除接触","体积比例","剩余或限制"]]
    for k,peers in sorted(goals,key=lambda item:(-len(item[1]),item[0])):
        if not peers:
            continue
        m = models[k]
        original = raw[k]
        source = prepare(m)
        limit = self_count(m)
        reason = "源拓扑或体积保护"
        rule = "原样保留"
        cleared = set()
        prior = rejected.get(k,"")
        if source is not None and m.volume > .9 * original.volume:
            active = {b:cutter(b) for b in sorted(peers) if cutter(b) is not None}
            # Try the minimal fixed-anatomy set first. If the collective
            # subtraction fails, exclude high-cost cutters by intersection
            # volume and try progressively smaller sets.
            def attempts():
                yield sorted(active),"全部固定邻居"
                expense = {b:max(0.,(source ^ value).volume()) for b,value in active.items()}
                ordered = sorted(active,key=lambda b:(expense[b],b))
                available = source.volume() - .9005*original.volume
                chosen = []
                for b in ordered:
                    if expense[b] <= available:
                        chosen.append(b)
                        available -= expense[b]
                if len(chosen) == len(ordered):
                    chosen = chosen[:-1]
                while chosen:
                    yield chosen,"小体积交界优先"
                    step = 1 if len(chosen)<9 else max(1,len(chosen)//5)
                    chosen = chosen[:-step]
            for ids,label in attempts():
                if not ids:
                    continue
                q,reason = subtract(source,[active[b] for b in ids],m,original,limit)
                if q is None:
                    continue
                improved,reason = study.validate(k,q)
                if improved and improved.intersection(peers):
                    study.apply(k,q,improved)
                    cleared = improved
                    rule = label
                    rejected.pop(k,None)
                    break
        ratio = models[k].volume / original.volume if original.volume>0 else None
        note = reason or ("仍有交叉" if study.relations[k] else "未检出交叉")
        log.append([k,parts[k]["zh"],prior,len(peers),rule," ".join(sorted(cleared)),
                    round(ratio,6) if ratio else "",note+"，待医学审核"])
        print(k,parts[k]["zh"],len(peers),len(cleared),rule,note,flush=True)
    if len(log)>1:
        write_rows(dest/"fixed-trials.csv",log)
    return current,study
