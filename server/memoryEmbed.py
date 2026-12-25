"""Offline passage ranking. No network, filesystem memory index, logs or dynamic model code."""
import os
os.environ.update(OMP_NUM_THREADS="2", OPENBLAS_NUM_THREADS="1", MKL_NUM_THREADS="1",
                  TOKENIZERS_PARALLELISM="false")
import hashlib
import json
import sys
from collections import OrderedDict
from pathlib import Path
import numpy as np
from tokenizers import Tokenizer
import onnxruntime as ort

folder = Path(__file__).resolve().parents[1]/"models"/"memory-e5"
for filename, sha in [
    ("model_int8.onnx","4d24e2bc01a447951524466ef533e52944bf48509e6552810bcee1a2711cb02c"),
    ("tokenizer.json","0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39"),
]:
    with (folder/filename).open("rb") as f:
        digest = hashlib.sha256()
        while data := f.read(1024*1024):
            digest.update(data)
        if digest.hexdigest() != sha:
            raise RuntimeError("Model integrity check failed")

tok = Tokenizer.from_file(str(folder/"tokenizer.json"))
tok.enable_truncation(max_length=160)
tok.enable_padding(pad_id=1,pad_token="<pad>")
opts=ort.SessionOptions()
opts.intra_op_num_threads=3
opts.inter_op_num_threads=1
opts.enable_mem_pattern=False
opts.add_session_config_entry("session.intra_op.allow_spinning","0")
net=ort.InferenceSession(str(folder/"model_int8.onnx"),opts,providers=["CPUExecutionProvider"])
cache=OrderedDict()

def vectors(texts):
    keys=[hashlib.sha256(text.encode("utf-8")).digest() for text in texts]
    missing={}
    for key,text in zip(keys,texts):
        if key in cache:
            cache.move_to_end(key)
        else:
            missing[key]=text
    pending=sorted(missing,key=lambda k:len(missing[k]))
    for start in range(0,len(pending),16):
        chunk=pending[start:start+16]
        encoded=tok.encode_batch([missing[k] for k in chunk])
        data={name:np.array([getattr(t,field) for t in encoded],dtype=np.int64) for name,field in
              (("input_ids","ids"),("attention_mask","attention_mask"),("token_type_ids","type_ids"))}
        hidden=net.run(None,data)[0]
        mask=data["attention_mask"][:,:,None].astype(np.float32)
        pooled=(hidden*mask).sum(axis=1)/np.maximum(mask.sum(axis=1),1)
        norm=pooled/np.maximum(np.linalg.norm(pooled,axis=1,keepdims=True),1e-9)
        for k,v in zip(chunk,norm):
            cache[k]=v.copy()
    result=np.stack([cache[k] for k in keys])
    while len(cache)>8192:
        cache.popitem(last=False)
    return result

def rank(payload):
    # Encode query separately so quantization is independent of cache hits.
    q=vectors(["query: "+payload["query"]])[0]
    passages=vectors(["passage: "+t for t in payload["items"]])
    return (passages@q).round(6).tolist()

for line in sys.stdin.buffer:
    try:
        request=json.loads(line)
        if request.get("pack"):
            import base64
            prefix = "query: " if request.get("query") else "passage: "
            rows = vectors([prefix + item for item in request["items"]])
            quantized = np.rint(np.clip(rows, -1, 1) * 127).astype(np.int8)
            result = [base64.b64encode(row.tobytes()).decode("ascii") for row in quantized]
        else:
            result = rank(request)
        print(json.dumps({"id":request["id"],"scores":result},allow_nan=False),flush=True)
    except Exception:
        print("{}",flush=True)
