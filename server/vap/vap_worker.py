# VAP 맞장구·끄덕임 타이밍 (VRM Full-Duplex) — MaAI(교토대, MIT)의 VAP-nod 모델을 실시간으로
#  입력: 16kHz 2채널 (ch1 = 사용자 마이크, ch2 = 캐릭터 목소리), 0.1초 단위
#  출력: p_bc(지금 맞장구 칠 때인가), 짧은/긴 끄덕임 확률 — 듣는 사람의 타이밍을 사람 대화 데이터로 배운 모델
#  일본어 상담 대화(ERICA)로 학습됨. 한국어 녹음으로 재 보니 말 중간 멈춤·말끝에서 확률이 올라가고 단어 중간엔 낮음.
#
#  통신: stdin 한 줄 JSON {"req":n,"op":"push","id":"...","pcm":"<base64 Int16 interleaved u,s,u,s>"}
#        stdout 한 줄 JSON {"req":n,"p_bc":..,"nod_s":..,"nod_l":..,"ms":..}
#  (라이브러리가 찍는 로그는 stderr로 보냄 — stdout은 통신 전용)
import sys, types, os, json, time, base64

# 통신은 원래 stdout(파일 1번)으로만. 라이브러리가 C 수준에서 1번에 직접 쓰는 출력까지 stderr로 돌림
_proto_fd = os.dup(1)
os.dup2(2, 1)
PROTO = os.fdopen(_proto_fd, "w", encoding="utf-8", buffering=1)
sys.stdout = sys.stderr
for m in ("pyaudio", "pyaudiowpatch", "pygame"):
    sys.modules.setdefault(m, types.ModuleType(m))

import torch  # noqa: E402
torch.set_num_threads(int(os.environ.get("VFD_VAP_THREADS", "2")))
import numpy as np  # noqa: E402
from maai import Maai  # noqa: E402
from maai.input import Zero  # noqa: E402

ROOT = os.environ.get("VFD_VAP_DIR") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "models", "vap")
STEP = 1600  # 0.1초 (frame_rate 10)


def send(obj):
    PROTO.write(json.dumps(obj) + "\n")
    PROTO.flush()


def last(v):
    a = np.asarray(v, dtype=float).ravel()
    return float(a[-1]) if a.size else 0.0


t0 = time.time()
try:
    maai = Maai(mode="nod", lang="jp", frame_rate=10, context_len_sec=20, audio_ch1=Zero(), audio_ch2=Zero(), device="cpu",
                cpc_model=os.path.join(ROOT, "cpc", "60k_epoch4-d0f474de.pt"), cache_dir=os.path.join(ROOT, "hf"))
    maai.reset_runtime_state()
except Exception as e:  # noqa: BLE001
    send({"type": "error", "error": str(e)})
    sys.exit(1)
send({"type": "ready", "loadMs": int((time.time() - t0) * 1000), "model": "vap_nod_jp"})

current = None
current_at = 0.0
carry = np.zeros((0, 2), dtype=np.float32)
latest = {"p_bc": 0.0, "nod_s": 0.0, "nod_l": 0.0}

for line in sys.stdin:
    try:
        m = json.loads(line)
    except Exception:  # noqa: BLE001
        continue
    req = m.get("req")
    try:
        # 한 번에 한 통화: 다른 기기가 최근(5초 안)에 쓰고 있으면 끼어들지 않고 거절 (번갈아 초기화돼 둘 다 망가지지 않게)
        if m.get("op") == "push" and m.get("id") != current and current is not None and time.time() - current_at < 5:
            send({"req": req, "error": "busy"})
            continue
        if m.get("op") == "push":
            current_at = time.time()
        if m.get("op") == "reset" or (m.get("op") == "push" and m.get("id") != current):
            # 새 통화(또는 다른 화면): 문맥을 비우고 새로 시작 (한 번에 한 통화만)
            current = m.get("id")
            maai.reset_runtime_state()
            while not maai.result_dict_queue.empty():
                maai.result_dict_queue.get()
            carry = np.zeros((0, 2), dtype=np.float32)
            latest = {"p_bc": 0.0, "nod_s": 0.0, "nod_l": 0.0}
            if m.get("op") == "reset":
                send({"req": req, "ok": True})
                continue
        if m.get("op") == "push":
            s = time.time()
            if m.get("silence"):
                x = np.zeros((int(m["silence"]), 2), dtype=np.float32)
            else:
                raw = np.frombuffer(base64.b64decode(m.get("pcm", "")), dtype=np.int16)
                x = (raw[: raw.size - raw.size % 2].reshape(-1, 2).astype(np.float32)) / 32768.0
            buf = np.concatenate([carry, x]) if carry.size else x
            n = (len(buf) // STEP) * STEP
            for i in range(0, n, STEP):
                maai.process(buf[i:i + STEP, 0].copy(), buf[i:i + STEP, 1].copy())
            carry = buf[n:]
            while not maai.result_dict_queue.empty():
                r = maai.result_dict_queue.get()
                latest = {"p_bc": round(last(r.get("p_bc", 0)), 3), "nod_s": round(last(r.get("p_nod_short", 0)), 3), "nod_l": round(last(r.get("p_nod_long", 0)), 3)}
            send({"req": req, **latest, "ms": int((time.time() - s) * 1000)})
            continue
        send({"req": req, "error": "unknown op"})
    except Exception as e:  # noqa: BLE001
        send({"req": req, "error": str(e)})
