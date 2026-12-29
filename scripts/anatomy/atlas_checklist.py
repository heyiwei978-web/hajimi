"""Create the offline review index from the shipped, human-readable tables.

One row is one review observation. Categories overlap. Nothing in this index
modifies a clinical decision, an approval, or the protected source files.
"""
import argparse
from collections import Counter
import csv
import hashlib
import json
from pathlib import Path
import re

BASE = Path(__file__).resolve().parents[2]
CONTENT = BASE / "content/anatomy/body"
REPORT = BASE / "docs/anatomy-body"
AREAS = dict(pelvis="骨盆",floor="盆底",leg="下肢",arm="上肢",hand="手部",shoulder="肩带",
             spine="脊柱",thorax="胸廓",back="背部",abdomen="腹部",orbit="眼眶",throat="咽喉",
             neck="颈部",skull="头颅",face="面部",ocular="眼部",brainstem="脑干与小脑",
             cranial="头颈血管神经",core="大脑深部",cortex="大脑表面",ventricles="脑室",
             heart="心脏",airway="气道",gut="消化道与胰脾",liver="肝胆",renal="泌尿与肾上腺",
             surface="体表",jaw="咀嚼肌",dorsal="背部",wall="腹壁与膈",chest="胸部",
             lungs="肺叶与气道",viscera="胸腹脏器",humerus="肱骨")
COLUMNS = ["分组","版本","部位","结构或主题","主编号","关联编号","指标","核查要点","图谱链接","来源表","状态"]
MAIN, PEER, LEG = "4.0 主版","3.0 对照","左右腿教学"


def load(path):
    return json.loads(path.read_text(encoding="utf8"))


def rows(folder, name):
    with (folder/name).open(encoding="utf8",newline="") as src:
        return list(csv.reader(src,delimiter="\t" if name.endswith(".tsv") else ","))[1:]


def area(part):
    return AREAS[part["region"].removesuffix("3")]


def build(content, reports):
    catalogs = [load(p/"manifest.json") for p in (content,content/"comparison")]
    parts = {p["id"]:p for data in catalogs for p in data["parts"]}
    if sum(len(data["parts"]) for data in catalogs) != len(parts):
        raise ValueError("Overlapping IDs between releases")
    hashes = [m["sha256"] for data in catalogs for m in data["models"]]
    index = hashlib.sha256(json.dumps(hashes,separators=(",",":")).encode("ascii")).hexdigest()
    contacts = load(content/"crossings.json")
    if contacts["index"] != index:
        raise ValueError("Stale display catalogue")
    locations = {(a,b):(x,y,len(g)) for a,b,_,x,y,g in contacts["pairs"]}
    names = rows(reports,"leg/leg-names.csv")
    legacy = {row[i] for row in names for i in (0,1)}
    result = []

    def add(group, release, region, topic, primary, related, metric, note, url, origin):
        if url and not re.fullmatch(r"/anatomy\?[a-zA-Z0-9&=~_-]+",url):
            raise ValueError("Non-local link")
        if url and "structure=" in url:
            if url != link(primary):
                raise ValueError("Missing primary structure " + primary)
            if related and not related.startswith("FJ") and not link(related):
                raise ValueError("Missing related structure " + related)
        values = [group,release,region,topic,primary,related,metric,note,url,origin,"待医学审核"]
        if any(not isinstance(v,str) or v.lstrip().startswith(("=","+","-","@")) for v in values):
            raise ValueError("Unsafe display cell " + str(values))
        result.append(values)

    def link(k):
        if k in parts:
            return "/anatomy?atlas=whole&structure="+k
        if k in legacy:
            return "/anatomy?atlas="+("leftleg" if k.startswith("L-") else "leg")+"&structure="+k
        return ""

    def item(group,k,topic,metric,note,source,related="",url=None):
        p = parts[k]
        add(group,PEER if k.startswith("BP3-") else MAIN,area(p),topic,k,related,
            metric,note,link(k) if url is None else url,source)

    for k,mirror,zh,_,amount,now,_ in rows(reports,"leg/leg-paths.csv"):
        if float(amount) > 10:
            add("既有位移超 10 mm",LEG,"下肢",zh,k,mirror,amount+" mm",
                "既有右腿校正，左腿共用镜像。此次额外位移 "+now+" mm。须核对两侧示意。",
                link(k),"leg/leg-paths.csv")
    for _,a,title,b,other,_,d,*_ in rows(reports,"connections.csv"):
        if float(d) > 2:
            item("管道缺段",a,title+" / "+other,d+" mm","两段表面分离，未补画连接。核对模型是否缺段。",
                 "connections.csv",b)
    for k,zh,end,j,target,_,val,note,_,state in rows(reports,"attachments.csv"):
        if not j:
            item("缺端点",k,zh,"未定位",state+"，不能据整面最短距离推断两端。","attachments.csv")
        else:
            item("跟腱取样",k,zh+" / "+end,val+" mm",note+"。参照为"+target+"。","attachments.csv",j)

    for folder in ("","comparison/"):
        for k,zh,j,target,region,src,display,_,status,_ in rows(reports,folder+"target-distances.csv"):
            if float(display) > 2:
                item("专项距离超 2 mm",k,zh+" / "+target,display+" mm",
                     region+"，原面 "+src+" mm。"+status+"。整面最近距离不能确认止点。",
                     folder+"target-distances.csv",j)
        for k,zh,_,_,j,title,pre,after,*_ in rows(reports,folder+"bone-changes.csv"):
            item("其他骨面近接变化",k,zh+" / "+title,pre+" → "+after+" mm",
                 "整面距离跨过 2 mm。未确认为附着点，另查最大分量。",
                 folder+"bone-changes.csv",j)
        for row in rows(reports,folder+"bone-neighborhoods.csv"):
            if not int(row[6]):
                item("未见近邻骨面",row[0],row[1],"2 mm 内为 0",
                     "已查 "+row[4]+" 组骨面。邻近组织可能并非骨，不能据此认定悬空。",
                     folder+"bone-neighborhoods.csv")
        for k,_,zh,_,d,_ in rows(reports,folder+"paths.csv"):
            if float(d):
                item("本轮路径变化",k,zh,d+" mm","展示静脉的最大局部位移。源面未移动。",
                     folder+"paths.csv")
        for row in rows(reports,folder+"course-screen.csv"):
            k,zh = row[:2]
            if int(row[22]):
                item("路径距骨肌超 10 mm",k,zh,row[21]+" mm",
                     row[22]+" 个样本距可用骨肌表面超过 10 mm。最远处附近为 "+row[23]+
                     "。该距离不是路径位移，须核对附近组织是否缺失。",
                     folder+"course-screen.csv",row[23])
        for row in rows(reports,folder+"course-overlaps.csv"):
            version,k,zh,j,other,layer,count,hits,d,*tail = row
            if version == "展示面":
                item("疑在肌内" if layer == "muscle" else "疑在骨内",k,zh+" / "+other,d+" mm",
                     count+" 个样本，"+hits+" 对交叉面。"+tail[-1]+"。最大值按顶点和面心估算。",
                     folder+"course-overlaps.csv",j)
        if (reports/folder/"muscle-inclusions.csv").exists():
            screen = load(reports/folder/"muscle-inclusions.json")
            changes = set(map(tuple,screen["newDirections"]))
            for row in rows(reports,folder+"muscle-inclusions.csv"):
                if row[0] != "展示面":
                    continue
                k,j = row[2],row[5]
                new = (k,j,k) in changes or (j,k,k) in changes
                note = ("原面未见同方向信号。" if new else "原面也有同方向信号。")
                note += ("本分量无交叉面。首面序号 "+row[9]+"，"+row[12]+"/"+row[11]+
                         " 个取样点绝对绕数超过一半。参照通过网格体积检查为"+row[18]+
                         "。不能据此确认包埋，需查开放面、自交和孤片。")
                item("分量内部疑点",k,row[3]+" / "+row[6],row[10]+" 个三角面",note,
                     folder+"muscle-inclusions.csv",j)
        for row in rows(reports,folder+"crossing-samples.csv"):
            if not row[6]:
                a,b = row[1:3]
                item("退化面",a,parts[a]["zh"]+" / "+parts[b]["zh"],"局部 "+row[3],
                     row[-1],folder+"crossing-samples.csv",b,row[-2])
        for row in rows(reports,folder+"side-components.csv"):
            k,zh = row[:2]
            item("跨侧小片与主片",k,zh,row[7]+" 个面",row[5]+"分量 "+row[6]+
                 "，面积占比 "+row[12]+"。"+row[-1],folder+"side-components.csv")
        for row in rows(reports,folder+"muscle-surfaces.csv"):
            if int(row[9]) or int(row[11]) > int(row[10]) or float(row[7]) < .93:
                item("肌面形状",row[0],row[2],"自交 "+row[9]+" 对",
                     "分量 "+row[10]+" → "+row[11]+"，估算体积比 "+row[7]+"。"+row[-1],
                     folder+"muscle-surfaces.csv")
        for k,_,zh,_,_,_,sealed,hits,_,_,note in rows(reports,folder+"organ-surfaces.csv"):
            if sealed != "是" or int(hits):
                item("器官表面",k,zh,"自交 "+hits+" 对","封闭情况为"+sealed+"。"+note,
                     folder+"organ-surfaces.csv")
        tubes = {(r[0],r[4]):r for r in rows(reports,folder+"tube-pairs.csv")}
        for row in rows(reports,folder+"crossings.csv"):
            _,group,a,zh,_,b,title,_,pre,after,count,url,note = row
            if locations.pop((a,b)) != (int(pre),int(after),int(count)):
                raise ValueError("Stale location table")
            if group == "管-管":
                record = tubes[(a,b)]
                group = "管道同类交会" if record[2] == record[6] else "管道异类交会"
                note = record[-1]
                if record[11]:
                    note += "。封闭表面重叠估算 "+record[11]+" mm³。"
            else:
                group = "交会 · "+group
            item(group,a,zh+" / "+title,after+" 对三角面",count+" 个局部，原面 "+pre+" 对。"+note,
                 folder+"crossings.csv",b,url)
    if locations:
        raise ValueError("Unlisted display contacts")

    for k,note in load(content/"review-notes.json").items():
        item("名称与范围",k,parts[k]["zh"],parts[k]["en"],note,"review-notes.json")
    for row in rows(reports,"lateral-single.csv"):
        _,k,zh,en,_,_,note,_ = row
        item("单侧名与分组",k,zh,en,note,"lateral-single.csv")
    for source in ("hold.json","fragment-review.json"):
        for obj,entry in load(content/source).items():
            k = entry["id"]
            note = entry.get("reason") or entry.get("note")
            region = area(parts[k]) if k in parts else "源文件"
            add("源文件隔离与取舍",MAIN,region,parts[k]["zh"] if k in parts else k,
                k,obj,obj,note,link(k),source)
    for stage,region,topic,issue,choice,_ in rows(content,"gaps.tsv"):
        release = PEER if stage == "comparison" else MAIN
        add("缺项与限制",release,region,topic,"","","待核",issue+"。"+choice,"","gaps.tsv")
    for source,side in [("leg/leg-interfaces.csv","右腿"),("leg/left-interfaces.csv","左腿镜像")]:
        for family,a,zh,b,title,_,count,note in rows(reports,source):
            if int(count):
                add("教学腿交会",LEG,side,zh+" / "+title,a,b,count+" 对三角面",
                    family+"。"+note,link(a),source)
    for tendon,bundle,ref,label,_,right,left,note in rows(reports,"leg/leg-attachments.csv"):
        a,b = tendon.split()[0],ref.split()[0]
        add("教学腿附着取样",LEG,"下肢",tendon+" / "+ref,a,b,right+" mm",
            label+"，束 "+bundle+"。左侧镜像 "+left+" mm。"+note,link(a),"leg/leg-attachments.csv")
    for row in rows(reports,"leg/leg-course-screen.csv"):
        if int(row[22]) or int(row[27]) or int(row[29]):
            add("教学腿路径排查",LEG,"下肢",row[1],row[0],"L-"+row[0],row[21]+" mm",
                "距骨肌表面最远样本。超过 10 mm 的样本 "+row[22]+" 个，疑在肌内 "+row[27]+
                " 个，疑在骨内 "+row[29]+" 个。"+row[-1],link(row[0]),"leg/leg-course-screen.csv")
    counts = Counter(r[0] for r in result)
    return dict(index=index,columns=COLUMNS,groups=counts,rows=result)


def write(checklist, destination):
    destination.mkdir(parents=True,exist_ok=True)
    with (destination/"review-list.csv").open("w",encoding="utf8",newline="") as f:
        csv.writer(f,lineterminator="\n").writerows([checklist["columns"],*checklist["rows"]])
    lines = [json.dumps(row,ensure_ascii=False,separators=(",",":")) for row in checklist["rows"]]
    headers = {k:v for k,v in checklist.items() if k != "rows"}
    body = json.dumps(headers,ensure_ascii=False,indent=2)[:-2]+',\n  "rows": [\n    '
    (destination/"review-list.json").write_text(body+',\n    '.join(lines)+'\n  ]\n}\n',
                                                encoding="utf8",newline="\n")
    if load(destination/"review-list.json") != checklist:
        raise ValueError("Checklist mismatch")


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--dest",type=Path,default=REPORT)
    compiled = build(CONTENT,REPORT)
    write(compiled,cli.parse_args().dest)
    print(len(compiled["rows"]),compiled["groups"],flush=True)
