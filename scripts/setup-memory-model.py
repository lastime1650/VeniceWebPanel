"""One-time public asset install. Does not read settings or any workspace memory."""
from pathlib import Path
import hashlib
import os
import urllib.request
from uuid import uuid4

base = "https://huggingface.co/Xenova/multilingual-e5-small/resolve/761b726dd34fb83930e26aab4e9ac3899aa1fa78/"
out = Path(__file__).resolve().parents[1] / "models" / "memory-e5"
out.mkdir(exist_ok=True, parents=True)
for name, size, sha in (
    ("tokenizer.json", 17082730, "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39"),
    ("onnx/model_int8.onnx", 118054593, "4d24e2bc01a447951524466ef533e52944bf48509e6552810bcee1a2711cb02c"),
):
    dest = out / Path(name).name
    if dest.exists():
        if hashlib.sha256(dest.read_bytes()).hexdigest() != sha:
            raise ValueError("Existing file differs: "+name)
        continue
    tmp = out / str(uuid4())
    try:
        with urllib.request.urlopen(base+name, timeout=90) as r, tmp.open("xb") as f:
            if r.status != 200:
                raise ValueError("Download incomplete")
            h = hashlib.sha256()
            while chunk := r.read(1024*1024):
                f.write(chunk)
                h.update(chunk)
                if f.tell() > size:
                    raise ValueError("Unexpected size")
            if f.tell() != size or h.hexdigest() != sha:
                raise ValueError("Model integrity check failed")
        os.link(tmp, dest)
        print(name, size, sha)
    finally:
        tmp.unlink(missing_ok=True)
