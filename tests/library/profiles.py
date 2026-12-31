"""Independent offline calculation for TeamPulse's Chinese purpose classifier.

Uses the checked-out Java marker table and the fixed sample corpus. No network
calls, binary dependencies or database. Run from any directory with Python 3.9+.
"""
import argparse
import collections
import hashlib
import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
JAVA = ROOT / 'backend/src/main/java/com/teampulse/module/library'
CORPUS = ROOT / 'backend/src/main/resources/library/purpose-examples.tsv'
LABELS = ('需求分析', '设计文档', '交付记录', '测试报告', '会议纪要', '学习笔记', '实验记录', '其他资料')
OTHER = LABELS[-1]


def require(value, reason):
    if not value:
        raise ValueError(reason)


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def reference():
    rows = []
    for line in CORPUS.read_text(encoding='utf-8-sig').splitlines():
        label, text = line.split('\t')
        require(label in LABELS and label not in text and text.strip(), 'Unexpected example')
        rows.append((label, text))
    require(len(rows) == len(set(s for _, s in rows)) == 120, 'Corpus size or duplicates')
    for start in (0, 40, 80):
        counts = collections.Counter(k for k, _ in rows[start:start + 40])
        require(all(counts[k] == 5 for k in LABELS), 'Corpus group counts')
    return rows


def read_config():
    rules = re.findall(r'new Purpose\("([^"]+)","([^"]+)",\s+"([^"]+)"\)',
                       (JAVA / 'TextIndex.java').read_text(encoding='utf8'))
    require(len(rules) == 7 and set(r[0] for r in rules) == set(LABELS[:-1]), 'Check TextIndex definition')
    constants = re.findall(r'private static final (?:int|double) ([A-Z_]+) = ([0-9.]+);',
                           (JAVA / 'PurposeProfiles.java').read_text(encoding='utf8'))
    return rules, {name: float(v) for name, v in constants}


def marker(config, text):
    heading = re.split(r'[\r\n。！？：:]', text.strip(), maxsplit=1)[0].strip()
    if len(heading.encode('utf-16-le')) > 80 or '，' in heading or '；' in heading:
        heading = ''
    best, score = OTHER, 1
    for label, markers, clues in config[0]:
        strong = [label, *markers.split()]
        if any(heading.endswith(t) for t in strong):
            return label, 8
        total = 3 * sum(t in text for t in strong) + sum(t in text for t in clues.split())
        if total > score:
            best, score = label, min(total, 7)
    return best, score


def terms(text, width):
    return {s[i:i+width] for s in re.findall(r'[\u4e00-\u9fff]+', text)
            for i in range(len(s) - width + 1)}


def fit(train):
    """Build every count and weight using only the current training split."""
    result = []
    for width in (1, 2):
        docs = [(label, terms(text, width)) for label, text in train]
        freq = collections.Counter(w for _, words in docs for w in words)
        weights = {w: math.log1p(len(train) / (1 + n)) for w, n in freq.items()}
        profiles = collections.defaultdict(list)
        for label, words in docs:
            norm = math.sqrt(math.fsum(weights[w] for w in words))
            profiles[label].append((words, norm))
        result.append((weights, profiles))
    return result


def infer(config, profiles, text):
    prior, points = marker(config, text)
    threshold = config[1]
    if points >= 4:
        return prior, prior, 'decisive-marker'
    values = dict.fromkeys(LABELS, 0.0)
    for width, (weights, patterns) in enumerate(profiles, 1):
        matches = terms(text, width).intersection(weights)
        if len(matches) < threshold['MIN_CHARS' if width == 1 else 'MIN_PAIRS']:
            return prior, prior, 'sparse'
        length = math.sqrt(math.fsum(weights[w] for w in matches))
        for label, documents in patterns.items():
            total = 0
            for words, norm in documents:
                total += math.fsum(weights[w] for w in words & matches) / (norm * length)
            values[label] += total / (2 * len(documents))
    best, second = sorted(LABELS, key=values.get, reverse=True)[:2]
    prefix = 'MIN_' if prior == OTHER else 'CORRECTION_'
    if values[best] < threshold[prefix+'SCORE'] or values[best]-values[second] < threshold[prefix+'LEAD']:
        return prior, prior, 'uncertain'
    return prior, best, 'profile-other' if best == OTHER else 'profile'


def metrics(gold, predicted):
    require(len(gold) == len(predicted) and set(gold) == set(LABELS), 'Label coverage')
    f1 = []
    for label in LABELS:
        tp = sum(y == p == label for y, p in zip(gold, predicted))
        f1.append(2 * tp / (gold.count(label) + predicted.count(label)))
    return {'hit': sum(y == p for y, p in zip(gold, predicted)), 'n': len(gold),
            'macroF1': round(sum(f1)/len(LABELS), 6)}


def validation(config, rows):
    folds = []
    for start in (0, 40, 80):
        model = fit(rows[:start]+rows[start+40:])
        test = rows[start:start+40]
        gold = [label for label, _ in test]
        pairs = [infer(config, model, text) for _, text in test]
        folds.append({'group': start//40+1, 'prior': metrics(gold, [t[0] for t in pairs]),
                      'default': metrics(gold, [t[1] for t in pairs])})
    return folds


def replay(config, rows, directory):
    """Cross-check all predictions with the matching three upload runs."""
    model = fit(rows)
    samples = read(directory/'samples.json')
    fingerprint = sha(directory/'samples.json')
    require(fingerprint == read(directory/'design.json')['samplesSHA256'], 'Sample fingerprint')
    require(len(samples) == len(set(v['id'] for v in samples)) == 24, 'IDs')
    inputs = [v['title']+'。'+v['body'] for v in samples]
    require(len(set(inputs)) == 24 and not set(inputs).intersection(x[1] for x in rows), 'Repeated documents')
    first = {s['id']: s['label'] for s in samples}
    gold = list(first.values())
    require(all(gold.count(k) == 3 for k in LABELS), 'Unbalanced evaluation set')
    result = [infer(config, model, t) for t in inputs]
    prior, default, reasons = map(list, zip(*result))
    runs, decisions = [], []
    for number in (1, 2, 3):
        log = read(directory/f'predictions-{number}.json')
        require(log['round'] == number and log['sampleHash'] == fingerprint, 'Round fingerprint')
        records = {v['id']: v for v in log['rows']}
        require(list(range(1, 25)) == [v['revision'] for v in log['rows']], 'Version history')
        require(set(records) == set(first), 'Sample identities')
        observed = [records[key]['rule'] for key in first]
        require(observed == default, 'Default prediction differs from current source')
        guess = [records[key]['guess'] for key in first]
        combined = [g if d == OTHER and g in LABELS else d for d, g in zip(default, guess)]
        require(combined == [records[k]['combined'] for k in first], 'Simulated policy')
        measures = [metrics(gold, p) for p in (default, guess, combined)]
        require([q['hit'] for q in measures] == log['measures'], 'Recorded total')
        runs.append({'round': number, 'default': measures[0], 'modelOnly': measures[1],
                     'policy': measures[2], 'invalid': sum(k not in LABELS for k in guess),
                     'corrected': sum(a != y == b for a, b, y in zip(default, combined, gold)),
                     'worsened': sum(a == y != b for a, b, y in zip(default, combined, gold))})
        decisions.append(list(zip(default, guess, combined)))
    return {'samplesSHA256': fingerprint, 'priorFromSource': metrics(gold, prior),
            'decisionPaths': dict(collections.Counter(reasons)), 'runs': runs,
            'stableAcrossAllOutputs': sum(len(set(row)) == 1 for row in zip(*decisions))}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('cases', type=Path, nargs='*', help='directories of three completed classification runs')
    args = parser.parse_args()
    config, refs = read_config(), reference()
    print(json.dumps({'corpusSHA256': sha(CORPUS), 'tuningFolds': validation(config, refs),
                      'evaluation': [replay(config, refs, p) for p in args.cases]},
                     ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
