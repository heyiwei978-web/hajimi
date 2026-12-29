"""Populate catalogue review notes only from the GLB interface reports."""
from collections import defaultdict
import csv
from pathlib import Path
import argparse

from atlas_geometry import BASE,write_json


def flags(dest, root):
    links = defaultdict(lambda:dict(source=[[],[]], display=[[],[]]))
    for file in ("interfaces.csv","course-bones.csv"):
        with (dest/file).open("r",encoding="utf8",newline="") as data:
            for row in list(csv.reader(data))[1:]:
                if file=="interfaces.csv":
                    if row[0]!="肌肉-血管神经":
                        continue
                    key,target,layer,values=row[3],row[1],1,row[5:7]
                else:
                    key,target,layer,values=row[0],row[2],0,row[4:6]
                for view,n in zip(("source","display"),values):
                    if int(n):
                        links[key][view][layer].append(target)
    write_json(root/"course-flags.json",dict(sorted(links.items())))
    print(dest.name,len(links),"paths with surface notes",flush=True)


if __name__=="__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--comparison",action="store_true")
    args = parser.parse_args()
    folder = Path("comparison") if args.comparison else Path(".")
    flags(BASE/"docs/anatomy-body"/folder,BASE/"content/anatomy/body"/folder)
