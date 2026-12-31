"""Compact contact totals for review. The full report remains authoritative."""
import argparse
import csv
import json
from pathlib import Path


def compact(report):
    groups = {}
    rules = []
    for i, rule in enumerate(report['rules']):
        rules.append({**{k: rule[k] for k in ('a', 'b', 'kind', 'start', 'end', 'reason', 'referencePairs')},
                      'rule': i, 'required': rule.get('required', False), 'events': 0, 'abnormal': 0,
                      'shots': set(), 'sets': set()})
    for row in report['events']:
        if row['rule'] is not None:
            rule = rules[row['rule']]
            if row['classification'] == 'abnormal':
                rule['abnormal'] += 1
            else:
                rule['events'] += 1
                rule['shots'].add(row['shot'])
                rule['sets'].add(row['facePairsSha256'])
                rule.setdefault('firstSeen', row['t'])
                rule['lastSeen'] = row['t']
                rule['minPairs'] = min(rule.get('minPairs', row['trianglePairs']), row['trianglePairs'])
                if row['trianglePairs'] > rule.get('peakPairs', 0):
                    rule['peakPairs'] = row['trianglePairs']
                    rule['peakAt'] = row['t']
        key = tuple(row[k] for k in ('shot', 'a', 'b', 'classification', 'rule', 'reason'))
        if key not in groups:
            groups[key] = {
                'shot': row['shot'], 'a': row['a'], 'b': row['b'],
                'axisIndex': [report.get('assemblies', {}).get(x, {}).get('axisIndex')
                              for x in (row['a'], row['b'])],
                'category': row['category'], 'classification': row['classification'],
                'reason': row['reason'], 'rule': row['rule'], 'events': 0,
                'firstSeen': row['t'], 'peakPairs': 0,
            }
        group = groups[key]
        group['events'] += 1
        group['lastSeen'] = row['t']
        if row['trianglePairs'] > group['peakPairs']:
            group['peakPairs'] = row['trianglePairs']
            group['peakAt'] = row['t']
            group['exampleFaceIds'] = row['sampleFaceIds'][:2]
    summary = {k: report[k] for k in ('inputSha256', 'sampleCount', 'firstSecond', 'lastSecond',
               'maxStepSeconds', 'pairSamples', 'shotSamples', 'categorySamples', 'counts',
               'missingCoreCategories', 'coverageFailures', 'contactCheckPassed', 'elapsedSeconds')}
    metadata = report.get('fields', {}).get('metadata', {})
    for key in ('animation', 'sourceRevision', 'hz', 'shots', 'duration'):
        if key in report.get('fields', {}):
            summary[key] = report['fields'][key]
    for key in ('selected', 'requestedHz', 'complete', 'notes', 'warnings', 'skippedRules',
                'skipped', 'boardSha256', 'poseSha256', 'rigSha256', 'policyFiles'):
        if key in metadata:
            summary[key] = metadata[key]
    summary['objects'] = {k: {'role': v['role'], 'axisIndex': v.get('axisIndex'),
                               'components': len(v['members']), 'triangles': v['triangles']}
                          for k, v in report.get('assemblies', {}).items()}
    order = {'abnormal': 0, 'unclassified': 1, 'baseline': 2, 'expected': 3}
    summary['byShotAndPair'] = sorted(groups.values(), key=lambda row: order[row['classification']])
    for rule in rules:
        rule['shots'] = list(sorted(rule['shots'], key=lambda s: int(s) if str(s).isdigit() else 0))
        rule['distinctFaceSets'] = len(rule.pop('sets'))
        if (rule['kind'] == 'baseline' and rule['start'] <= report['firstSecond']
                and rule['end'] >= report['lastSecond']):
            rule['sameReferenceAtEverySample'] = (
                rule['events'] == report['sampleCount'] and not rule['abnormal']
                and rule['distinctFaceSets'] == 1 and rule.get('minPairs') == rule['referencePairs'])
    summary['byRule'] = rules
    summary['limits'] = 'First and last observed times do not imply continuous contact. ' + report['limits']
    return summary


def write_csv(data, path):
    def cell(value):
        if isinstance(value, str) and value.lstrip().startswith(('=', '+', '-', '@')):
            return "'" + value
        return value
    columns = ['shot', 'a', 'b', 'category', 'classification', 'rule', 'firstSeen', 'lastSeen',
               'events', 'peakPairs', 'peakAt', 'reason']
    with path.open('x', encoding='utf-8-sig', newline='') as out:
        table = csv.writer(out)
        table.writerow(['镜次', '对象 A', '对象 B', '组合类别', '接触分类', '规则序号（从零起）', '首次检出秒',
                        '末次检出秒', '检出次数', '峰值三角面对数', '峰值秒', '原因'])
        for row in data['byShotAndPair']:
            table.writerow(cell(row[k]) for k in columns)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('report', type=Path)
    ap.add_argument('--output', type=Path)
    ap.add_argument('--csv', type=Path, help='One row per shot, object pair, rule and classification')
    args = ap.parse_args()
    data = compact(json.loads(args.report.read_bytes()))
    text = json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False)
    if args.output:
        with args.output.open('x', encoding='utf-8', newline='\n') as stream:
            print(text, file=stream)
    elif not args.csv:
        print(text)
    if args.csv:
        write_csv(data, args.csv)
