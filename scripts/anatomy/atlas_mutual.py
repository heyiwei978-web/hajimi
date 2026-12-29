"""Test both sides of remaining muscle/muscle contacts, with guarded rollbacks."""
from collections import Counter,defaultdict
import numpy as np

from atlas_geometry import write_rows
from atlas_refine import LocalStudy,subtract
from atlas_relax import clearance, prepare, scan, self_count, sizes, solid


def refine_mutual(parts,raw,models,rejected,dest,initial=None):
    current = initial if initial is not None else scan(parts,models,include_tubes=False)
    prior = sizes(current)
    study = LocalStudy(parts,models,current)
    reasons = defaultdict(Counter)
    outcome = {}
    prepared,cutters,limit = {},{},{}

    def body(k):
        if k not in prepared:
            m = models[k]
            limit[k] = self_count(m)
            if not limit[k] and m.is_volume and solid(m).num_tri():
                prepared[k] = solid(m)
            else:
                prepared[k] = prepare(m)
        return prepared[k]

    def tool(k):
        if k not in cutters:
            s = body(k)
            cutters[k] = clearance(s,.032) if s is not None else None
        return cutters[k]

    def budget(k):
        volume = raw[k].volume
        return max(0.,models[k].volume-volume*.9005) if volume > 0 else 0.

    def trial(k, others):
        if not budget(k):
            return False,"体积保护"
        src = body(k)
        if src is None or any(tool(b) is None for b in others):
            return False,"无可靠闭合体"
        candidate, reason = subtract(src,[tool(b) for b in others],models[k],raw[k],limit[k])
        if candidate is None:
            return False,reason
        cleared, reason = study.validate(k,candidate)
        if not cleared.intersection(others):
            return False,reason or "未消除本对"
        study.apply(k,candidate,cleared)
        for b in cleared:
            outcome[tuple(sorted((k,b)))] = k
        rejected.pop(k,None)
        prepared.pop(k,None)
        cutters.pop(k,None)
        return True,""

    # Try groups of small intersections, then the opposite muscle and
    # progressively smaller sets. Each local decision is independently
    # checked against all currently displayed muscles, bones and paths.
    print("Muscle pair baseline",prior,flush=True)
    pairs = current[0][1]
    for pass_id in range(2):
        groups = defaultdict(list)
        for a,b in sorted(pairs):
            if b not in study.relations[a]:
                continue
            sequence = sorted((a,b),key=lambda k:(-budget(k),k))
            if pass_id:
                sequence.reverse()
            k,other = sequence
            if pass_id and not budget(k):
                k,other = other,k
            groups[k].append(other)
        for k,others in sorted(groups.items(), key=lambda item:(-len(item[1]),item[0])):
            active = [b for b in others if b in study.relations[k]]
            if not active:
                continue
            def reject(ids,note):
                for b in ids:
                    reasons[tuple(sorted((k,b)))][note]+=1
            if not budget(k) or body(k) is None:
                reject(active,"体积保护" if not budget(k) else "无可靠闭合体")
                continue
            costs = []
            for b in active:
                blocker = tool(b)
                if blocker is None:
                    reject([b],"无可靠闭合体")
                    continue
                cost = max(0.,(body(k)^blocker).volume())
                if cost>budget(k):
                    reject([b],"体积保护")
                    continue
                costs.append((cost,b))
            pending = []
            allowance = budget(k)
            for volume,b in sorted(costs):
                if volume <= allowance:
                    pending.append(b)
                    allowance -= volume
                else:
                    reject([b],"累计体积保护")
            batches = [pending] if pending else []
            while batches:
                ids = [b for b in batches.pop(0) if b in study.relations[k]]
                if not ids:
                    continue
                ok,reason = trial(k,ids)
                if ok:
                    print("Group",pass_id,k,parts[k]["zh"],len(ids),len(outcome),flush=True)
                else:
                    reject(ids,reason)
                    if len(ids)>1:
                        middle = len(ids)//2
                        batches.extend([ids[:middle],ids[middle:]])
    log = [["肌肉 A","名称 A","肌肉 B","名称 B","处理结构","状态"]]
    for a,b in sorted(pairs):
        note = ("已分离" if b not in study.relations[a] else
                "、".join(sorted(reasons[a,b])) or "仍有交叉")
        log.append([a,parts[a]["zh"],b,parts[b]["zh"],outcome.get((a,b),""),note+"，待医学审核"])
    write_rows(dest/"mutual-trials.csv",log)
    print("Mutual fit",len(outcome),"gains",flush=True)
    return set(outcome.values())
