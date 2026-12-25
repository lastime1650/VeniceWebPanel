# 줄 끝 보존: python eol.py save <list.json> files... / python eol.py restore <list.json>
import sys, json
mode, lst = sys.argv[1], sys.argv[2]
if mode == 'save':
    d = {f: (b'\r\n' in open(f, 'rb').read()) for f in sys.argv[3:]}
    json.dump(d, open(lst, 'w')); print(d)
else:
    for f, crlf in json.load(open(lst)).items():
        b = open(f, 'rb').read(); n = b.replace(b'\r\n', b'\n')
        if crlf: n = n.replace(b'\n', b'\r\n')
        if n != b: open(f, 'wb').write(n); print('fixed', f)
