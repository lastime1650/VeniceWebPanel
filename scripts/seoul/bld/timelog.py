"""Per-building step log (pipeline v2 §4) → refs/roadview/<area>/bld/<id>/time.json
  python scripts/seoul/bld/timelog.py <area> <id> start|end <step> [note]      steps: prior rectify override build review submit
  python scripts/seoul/bld/timelog.py <area> <id> count builds|locks|images [n=1]
  python scripts/seoul/bld/timelog.py <area> <id> show"""
import sys, json, os, time
A, BID, op = sys.argv[1:4]; P = f'C:/VeniceWeb/refs/roadview/{A}/bld/{BID}/time.json'
T = json.load(open(P, encoding='utf8')) if os.path.exists(P) else {'id': BID, 'steps': [], 'builds': 0, 'locks': 0, 'images': 0}
now = time.strftime('%Y-%m-%d %H:%M:%S')
if op == 'start': T['steps'].append({'step': sys.argv[4], 'start': now, 'note': ' '.join(sys.argv[5:])})
elif op == 'end':
    for s in reversed(T['steps']):
        if s['step'] == sys.argv[4] and 'end' not in s:
            s['end'] = now; s['min'] = round((time.mktime(time.strptime(now, '%Y-%m-%d %H:%M:%S')) - time.mktime(time.strptime(s['start'], '%Y-%m-%d %H:%M:%S'))) / 60, 1); break
elif op == 'count': T[sys.argv[4]] += int(sys.argv[5]) if len(sys.argv) > 5 else 1
mins = [s.get('min', 0) for s in T['steps']]; T['totalMin'] = round(sum(mins), 1)
json.dump(T, open(P, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
if op == 'show': print(json.dumps(T, ensure_ascii=False, indent=1))
