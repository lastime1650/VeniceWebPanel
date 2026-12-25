"""Atomic writes into public/ (2026-12-11, orchestrator).

Render pages block vite HMR (scripts/render/lab-load.mjs openLab), so a write into public/ no longer
reloads a running render. A render that fetches the file at that moment must still see either the old
or the new file, never a half-written one. So write to a temp file in the same folder, then
os.replace() it over the target, retrying while Windows holds the target.

    from atomic_write import atomic_copy, atomic_write_text, atomic_write_bytes
    sys.path.insert(0, 'scripts/render')

Order for several files: write the files that others point to first (models, tiles), then the
index/spec that points to them (e.g. B12.glb before yangjae.buildings.json).
Delete stale files only after the new set is in place.
"""
import os, shutil, tempfile, time


def _replace(tmp, dst, tries=12):
    """Rename tmp over dst. If a reader holds dst (vite dev keeps some public files open, 2026-12-11),
    a plain replace is refused on Windows. Then move the held file aside (allowed: Node opens files with
    FILE_SHARE_DELETE), put the new file in place, and delete the old one (it disappears when the reader
    closes it). The name is missing only for the instant between the two renames."""
    for i in range(tries):
        try:
            os.replace(tmp, dst)
            return
        except PermissionError:
            time.sleep(0.25)
    aside = f"{dst}.~old{os.getpid()}{int(time.time() * 1000)}"
    os.rename(dst, aside)
    try:
        os.replace(tmp, dst)
    except Exception:
        os.rename(aside, dst)   # put the old file back
        raise
    try:
        os.remove(aside)
    except OSError:
        pass   # still held: delete-pending or left as *.~old*, harmless


def _tmp_for(dst):
    d = os.path.dirname(os.path.abspath(dst)) or '.'
    os.makedirs(d, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix='.~', suffix='.part', dir=d)
    os.close(fd)
    return tmp


def atomic_write_bytes(dst, data):
    tmp = _tmp_for(dst)
    try:
        with open(tmp, 'wb') as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        _replace(tmp, dst)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


def atomic_write_text(dst, text, encoding='utf-8'):
    atomic_write_bytes(dst, text.encode(encoding))


def atomic_copy(src, dst):
    tmp = _tmp_for(dst)
    try:
        shutil.copyfile(src, tmp)
        _replace(tmp, dst)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


if __name__ == '__main__':   # python scripts/render/atomic_write.py <src> <dst>  (one file)
    import sys
    atomic_copy(sys.argv[1], sys.argv[2])
    print('atomic copy', sys.argv[1], '->', sys.argv[2])
