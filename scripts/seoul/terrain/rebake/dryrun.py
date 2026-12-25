# 의존 층 다시 굽기 드라이런 (terrain-core 2026-12-14, 오케스트레이터): 남의 스크립트를 고치지 않고, 불러오는 scripts/ 모듈 소스에서
#  공용 땅 경로(public/seoul-ground)를 다른 땅 폴더로, 지정한 출력 경로를 드라이런 폴더로 바꿔 같은 프로세스에서 실행.
#  python -I -X utf8 dryrun.py <ground_dir> <script.py> [--sub OLD=>NEW ...] [--call module:func(args-literal)] -- <script argv...>
#  (공개 뒤 진짜 다시 굽기는 원래 스크립트를 그대로 돌림: 그때 public/seoul-ground = 새 땅)
import sys, os, re, importlib.abc, importlib.util, runpy, ast
ROOT = 'C:/VeniceWeb'; os.chdir(ROOT)
a = sys.argv[1:]; GD = a.pop(0).rstrip('/'); script = a.pop(0); subs = []; call = None
while a and a[0] != '--':
    k = a.pop(0)
    if k == '--sub': o, n = a.pop(0).split('=>'); subs.append((o, n))
    elif k == '--call': call = a.pop(0)
if a and a[0] == '--': a.pop(0)
gname = GD.split('/')[-1]
PAT = re.compile(r"(?:C:/VeniceWeb/)?public/seoul-ground(?![-\w])")
def fix(src):
    src = PAT.sub(GD, src); src = src.replace("'public', 'seoul-ground')", repr(GD) + ')').replace("'public', 'seoul-ground',", repr(GD) + ',')
    for o, n in subs: src = src.replace(o, n)
    return src
class Finder(importlib.abc.MetaPathFinder, importlib.abc.Loader):
    def find_spec(self, name, path, target=None):
        if '.' in name or path is not None: return None   # 꾸러미 안 상대 모듈(scipy 등)은 건드리지 않음
        for p in sys.path:
            f = os.path.join(p, name.split('.')[-1] + '.py')
            if os.path.isfile(f) and os.path.abspath(f).replace('\\', '/').startswith(ROOT + '/scripts/'):
                return importlib.util.spec_from_file_location(name, f, loader=self)
        return None
    def create_module(self, spec): return None
    def exec_module(self, m):
        f = m.__spec__.origin; m.__file__ = f; exec(compile(fix(open(f, encoding='utf8').read()), f, 'exec'), m.__dict__)
sys.path[:0] = [p for p in os.environ.get('DRY_PATH', '').split(';') if p]   # -I 는 PYTHONPATH 를 무시
sys.meta_path.insert(0, Finder())
sd = os.path.dirname(os.path.abspath(script)); sys.path.insert(0, sd)
print(f'[dryrun] ground={GD} script={script} subs={subs}', flush=True)
if call:
    mod, rest = call.split(':', 1); fn, args = rest.split('(', 1); args = ast.literal_eval('(' + args)
    m = importlib.import_module(mod); r = getattr(m, fn)(*args); print('[dryrun] result', r)
else:
    sys.argv = [script] + a; g = {'__name__': '__main__', '__file__': os.path.abspath(script)}
    exec(compile(fix(open(script, encoding='utf8').read()), script, 'exec'), g)
