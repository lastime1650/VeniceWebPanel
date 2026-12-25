"""Build one replica building from its spec.json (headless Blender).
  "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup -P scripts/seoul/bld/build.py -- <spec.json> [out_dir=public/replica/bld] [--qa] [--preview]
  Pipeline v2: run in the Blender lane →  RENDER_LANE=blender node scripts/render/render-lock.mjs run -- "<blender.exe>" -b … -- <spec> <out> --qa --preview
  --qa: qa.py checks on LOD0 (writes <id>.qa.json; exit code 3 on failure → do not install). --preview: Workbench views from 2 capture cameras.
"""
import sys, os, ctypes
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bldlib
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
flags = {a for a in argv if a.startswith('--')}; argv = [a for a in argv if not a.startswith('--')]
spec = argv[0]; out = argv[1] if len(argv) > 1 else 'public/replica/bld'
os.makedirs(out, exist_ok=True)
res = {}
def hook(sp, objs):
    if '--qa' in flags or '--preview' in flags:
        import qa
        if '--qa' in flags: res['qa'] = qa.run(sp, objs, out)
        if '--preview' in flags: qa.preview(sp, objs, out)
bldlib.build(spec, out, after_lod0=hook)
try:      # peak RAM of this Blender process (Windows)
    class PMC(ctypes.Structure):
        _fields_ = [('cb', ctypes.c_ulong), ('PageFaultCount', ctypes.c_ulong), ('PeakWorkingSetSize', ctypes.c_size_t), ('WorkingSetSize', ctypes.c_size_t),
                    ('QuotaPeakPagedPoolUsage', ctypes.c_size_t), ('QuotaPagedPoolUsage', ctypes.c_size_t), ('QuotaPeakNonPagedPoolUsage', ctypes.c_size_t),
                    ('QuotaNonPagedPoolUsage', ctypes.c_size_t), ('PagefileUsage', ctypes.c_size_t), ('PeakPagefileUsage', ctypes.c_size_t)]
    c = PMC(); c.cb = ctypes.sizeof(PMC)
    k32 = ctypes.windll.kernel32; k32.GetCurrentProcess.restype = ctypes.c_void_p
    gpm = ctypes.windll.psapi.GetProcessMemoryInfo; gpm.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong]
    gpm(k32.GetCurrentProcess(), ctypes.byref(c), c.cb)
    print('PEAK_RAM_MB', round(c.PeakWorkingSetSize / 2 ** 20))
except Exception as e: print('PEAK_RAM_MB ?', e)
if res.get('qa') and not res['qa']['ok']: sys.exit(3)
