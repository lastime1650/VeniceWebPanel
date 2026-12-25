"""Offline visual memory v2. Protocol is newline JSON, no URLs or model downloads."""
import base64
import io
import json
import os
from pathlib import Path
import sys
import warnings

os.environ["TOKENIZERS_PARALLELISM"] = "false"
os.environ["OPENBLAS_NUM_THREADS"] = "1"
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps
from tokenizers import Tokenizer

root = Path(__file__).resolve().parent.parent / "models" / "visual-clip"
Image.MAX_IMAGE_PIXELS = 720 * 720
warnings.simplefilter("error", Image.DecompressionBombWarning)
mean = np.array([.48145466, .4578275, .40821073], dtype=np.float32)
std = np.array([.26862954, .26130258, .27577711], dtype=np.float32)
vision = language = tokenizer = weight = native = english = None

def model(name):
    opts = ort.SessionOptions()
    opts.log_severity_level = 3
    opts.intra_op_num_threads = 3
    opts.inter_op_num_threads = 1
    opts.enable_cpu_mem_arena = False
    opts.add_session_config_entry("session.intra_op.allow_spinning", "0")
    return ort.InferenceSession(str(root / name), sess_options=opts, providers=["CPUExecutionProvider"])

def encode(vector, signature=b""):
    if vector.shape != (512,) or not np.isfinite(vector).all():
        raise ValueError("embedding shape")
    scale = np.max(np.abs(vector))
    if scale <= 1e-8:
        raise ValueError("empty embedding")
    packed = np.rint(vector * (127 / scale)).astype(np.int8)
    return base64.b64encode(packed.tobytes() + signature).decode("ascii")

def images(batch):
    global vision
    if vision is None:
        vision = model("vision_model_int8.onnx")
    tensors, signatures, positions = [], [], []
    result = [None] * len(batch)
    for i, value in enumerate(batch):
        try:
            if len(value) > 65536:
                continue
            with Image.open(io.BytesIO(base64.b64decode(value, validate=True)), formats=["JPEG"]) as source:
                if max(source.size) > 720 or min(source.size) < 24:
                    continue
                rgb = source.convert("RGB")
            # A centre crop for CLIP and a full-frame low-frequency signature
            # for near duplicates, including the edges omitted by the crop.
            crop = ImageOps.fit(rgb, (224, 224), method=Image.Resampling.BICUBIC)
            pixels = np.asarray(crop, dtype=np.float32) / 255.
            signature = rgb.resize((8, 8), Image.Resampling.BILINEAR).tobytes()
            tensors.append(((pixels - mean) / std).transpose((2, 0, 1)))
            signatures.append(signature)
            positions.append(i)
        except Exception:
            continue
    if tensors:
        out = vision.run(["image_embeds"], {"pixel_values": np.ascontiguousarray(tensors)})[0]
        for pos, vector, signature in zip(positions, out, signatures):
            result[pos] = encode(vector, signature)
    return result

ko_encoder = ko_decoder = ko_tokenizer = None

def translate(text):
    global ko_encoder, ko_decoder, ko_tokenizer
    if not any("가" <= c <= "힣" for c in text) or not (root / "ko_tokenizer.json").is_file():
        return ""
    if ko_encoder is None:
        # This Marian export omits the compiled SentencePiece map. Use the
        # Unicode normalizer explicitly and align the unknown token to its ID.
        raw = json.loads((root / "ko_tokenizer.json").read_text(encoding="utf-8"))
        raw["normalizer"] = {"type":"NFKC"}
        raw["model"]["unk_id"] = 1
        ko_tokenizer = Tokenizer.from_str(json.dumps(raw))
        ko_tokenizer.enable_truncation(max_length=72)
        ko_decoder = model("ko_decoder_model_quantized.onnx")
        ko_encoder = model("ko_encoder_model_quantized.onnx")
    ids = np.array([ko_tokenizer.encode(text).ids], dtype=np.int64)
    if (ids == 1).sum() > ids.size / 5:
        return ""
    mask = np.ones_like(ids)
    memory = ko_encoder.run(None, {"input_ids":ids, "attention_mask":mask})[0]
    words = [65000]
    for _ in range(min(40, ids.size * 2 + 8)):
        data = {"input_ids":np.asarray([words], dtype=np.int64),
                "encoder_attention_mask":mask, "encoder_hidden_states":memory}
        logits = ko_decoder.run(["logits"], data)[0]
        choice = int(np.argmax(logits[0, -1, :65000]))
        if choice == 0:
            break
        if choice == 1 or words[-3:] == [choice] * 3:
            return ""
        words.append(choice)
    return ko_tokenizer.decode(words[1:]).strip(" .")

def texts(batch):
    global language, tokenizer, weight, native, english
    if language is None:
        language = model("model_quint8_avx2.onnx")
        tokenizer = Tokenizer.from_file(str(root / "tokenizer.json"))
        tokenizer.enable_truncation(max_length=77)
        tokenizer.enable_padding()
        # Read only the fixed 512x768 projection matrix, never a pickle.
        blob = (root / "model.safetensors").read_bytes()
        pos = 8 + int.from_bytes(blob[:8], "little")
        w = json.loads(blob[8:pos])["linear.weight"]
        if w != {"dtype":"F32", "shape":[512,768], "data_offsets":[0,1572864]}:
            raise ValueError("projection shape")
        weight = np.frombuffer(blob[pos:], dtype="<f4").reshape(512, 768)
    tokens = tokenizer.encode_batch([s[:320] for s in batch])
    feed = {"input_ids":np.array([t.ids for t in tokens], dtype=np.int64),
            "attention_mask":np.array([t.attention_mask for t in tokens], dtype=np.int64)}
    hidden = language.run(None, feed)[0]
    mask = feed["attention_mask"][:, :, None].astype(np.float32)
    pooled = (hidden * mask).sum(axis=1) / np.maximum(1., mask.sum(axis=1))
    projected = pooled @ weight.T
    # English CLIP and multilingual distillation share the same visual space.
    # Use both for Latin English queries, preserving multilingual coverage.
    if (root / "text_model_int8.onnx").is_file() and (root / "clip_tokenizer.json").is_file():
        for i, text in enumerate(batch):
            if not text.isascii() or not any(c.isalpha() for c in text):
                continue
            if native is None:
                native = model("text_model_int8.onnx")
                english = Tokenizer.from_file(str(root / "clip_tokenizer.json"))
                english.enable_truncation(max_length=77)
            ids = np.asarray([english.encode(text).ids], dtype=np.int64)
            vector = native.run(["text_embeds"], {"input_ids":ids})[0][0]
            projected[i] = (.7 * vector / max(np.linalg.norm(vector), 1e-8)
                            + .3 * projected[i] / max(np.linalg.norm(projected[i]), 1e-8))
    return [encode(v) for v in projected]

if __name__ == "__main__":
    for line in sys.stdin.buffer:
        try:
            msg = json.loads(line)
            batch = msg["batch"]
            if not 0 < len(batch) <= 12:
                raise ValueError("batch size")
            secondary = ""
            if msg["kind"] == "recall" and len(batch) == 1 and len(batch[0].split()) >= 3:
                try:
                    secondary = translate(batch[0])
                except Exception:
                    secondary = ""
            if secondary and secondary.isascii() and len(secondary.split()) >= 2:
                original, other = texts([batch[0], secondary])
                def unit(code):
                    v = np.frombuffer(base64.b64decode(code),dtype=np.int8).astype(np.float32)
                    return v / max(np.linalg.norm(v), 1e-8)
                left, right = unit(original), unit(other)
                if left @ right >= .52:
                    data = [encode(.45 * left + .55 * right)]
                else:
                    secondary, data = "", [original]
            else:
                secondary = ""
                data = images(batch) if msg["kind"] == "image" else texts(batch)
            print(json.dumps({"vectors":data, "alternate":secondary}), flush=True)
        except Exception as e:
            print(json.dumps({"error":type(e).__name__}), flush=True)
