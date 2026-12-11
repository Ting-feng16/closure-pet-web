# -*- coding: utf-8 -*-
"""可露希尔本地语音服务

常驻加载 GPT-SoVITS，对外暴露 HTTP 接口，桌宠通过 127.0.0.1 调用。
GPU 端串行处理，请求排队，不做并发。

启动：
    python gsv_server.py --port 9880

接口：
    GET  /health        -> {"ok": true, "ready": bool, "msg": "..."}
    POST /tts           -> body {"text": "...", "speed": 1.0}，返回 audio/wav
"""
import argparse
import io
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
os.chdir(ROOT)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "GPT_SoVITS"))

import numpy as np
import soundfile as sf
import torch
from GPT_SoVITS.TTS_infer_pack.TTS import TTS, TTS_Config

PM = "GPT_SoVITS/pretrained_models"

# 默认：声学侧微调 + 原版 GPT
DEFAULT_S2 = "SoVITS_weights_v2Pro/closure_e20_s700.pth"
DEFAULT_S1 = f"{PM}/s1v3.ckpt"
DEFAULT_REF = "E:/AI/gsv/refs/ref_coffee.wav"
DEFAULT_REF_TEXT = "给，咖啡。看你那黑眼圈，昨晚又熬夜了吧？"

STATE = {"ready": False, "msg": "启动中", "tts": None}
LOCK = threading.Lock()


def build_tts(s2_path, s1_path):
    cfg = TTS_Config({
        "custom": {
            "device": "cuda" if torch.cuda.is_available() else "cpu",
            "is_half": True,
            "version": "v2Pro",
            "t2s_weights_path": s1_path,
            "vits_weights_path": s2_path,
            "cnhuhbert_base_path": f"{PM}/chinese-hubert-base",
            "bert_base_path": f"{PM}/chinese-roberta-wwm-ext-large",
        }
    })
    return TTS(cfg)


def synth(tts, text, speed, ref, ref_text):
    audio = None
    sr = 32000
    for sr_, chunk in tts.run({
        "text": text, "text_lang": "zh",
        "ref_audio_path": ref, "prompt_text": ref_text, "prompt_lang": "zh",
        "top_k": 15, "top_p": 1.0, "temperature": 1.0,
        "text_split_method": "cut5", "batch_size": 1,
        "speed_factor": float(speed), "split_bucket": True,
        "return_fragment": False, "seed": 42,
    }):
        sr = sr_
        audio = chunk if audio is None else np.concatenate([audio, chunk])
    buf = io.BytesIO()
    sf.write(buf, audio, sr, format="WAV")
    return buf.getvalue(), len(audio) / sr


class Handler(BaseHTTPRequestHandler):
    server_version = "ClosureVoice/1.0"

    def log_message(self, fmt, *args):
        sys.stderr.write("[http] " + (fmt % args) + "\n")
        sys.stderr.flush()

    def _json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.startswith("/health"):
            self._json(200, {"ok": True, "ready": STATE["ready"], "msg": STATE["msg"]})
            return
        self._json(404, {"ok": False, "msg": "not found"})

    def do_POST(self):
        if not self.path.startswith("/tts"):
            self._json(404, {"ok": False, "msg": "not found"})
            return
        if not STATE["ready"]:
            self._json(503, {"ok": False, "msg": STATE["msg"]})
            return
        try:
            n = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(n) if n else b"{}"
            req = json.loads(raw.decode("utf-8") or "{}")
        except Exception as e:
            self._json(400, {"ok": False, "msg": f"bad json: {e}"})
            return

        text = str(req.get("text") or "").strip()
        if not text:
            self._json(400, {"ok": False, "msg": "empty text"})
            return
        speed = req.get("speed") or 1.0
        ref = req.get("ref") or DEFAULT_REF
        ref_text = req.get("refText") or DEFAULT_REF_TEXT

        t0 = time.time()
        try:
            with LOCK:
                wav, dur = synth(STATE["tts"], text, speed, ref, ref_text)
            cost = time.time() - t0
            sys.stderr.write(f"[tts] {dur:.2f}s audio in {cost:.2f}s :: {text[:24]}\n")
            sys.stderr.flush()
            self.send_response(200)
            self.send_header("Content-Type", "audio/wav")
            self.send_header("Content-Length", str(len(wav)))
            self.send_header("X-Audio-Duration", f"{dur:.3f}")
            self.send_header("X-Cost", f"{cost:.3f}")
            self.end_headers()
            self.wfile.write(wav)
        except Exception as e:
            sys.stderr.write(f"[tts][error] {e}\n")
            sys.stderr.flush()
            self._json(500, {"ok": False, "msg": str(e)[:300]})


def load_worker(args):
    t0 = time.time()
    try:
        STATE["tts"] = build_tts(args.s2 or DEFAULT_S2, args.s1 or DEFAULT_S1)
        sys.stderr.write(f"[load] model ready in {time.time() - t0:.1f}s\n")
        STATE["msg"] = "预热中"
        # 预热一句，把 CUDA 图编译掉，否则第一句要等好几秒
        synth(STATE["tts"], "博士，可露希尔在线。", 1.0, args.ref, args.ref_text)
        STATE["ready"] = True
        STATE["msg"] = "就绪"
        sys.stderr.write(f"[load] warm done, total {time.time() - t0:.1f}s\n")
    except Exception as e:
        STATE["ready"] = False
        STATE["msg"] = f"加载失败: {e}"
        sys.stderr.write(f"[load][error] {e}\n")
    sys.stderr.flush()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=9880)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--s1", default=None)
    ap.add_argument("--s2", default=None)
    ap.add_argument("--ref", default=DEFAULT_REF)
    ap.add_argument("--ref-text", dest="ref_text", default=DEFAULT_REF_TEXT)
    args = ap.parse_args()

    threading.Thread(target=load_worker, args=(args,), daemon=True).start()

    srv = ThreadingHTTPServer((args.host, args.port), Handler)
    sys.stderr.write(f"[serve] http://{args.host}:{args.port}\n")
    sys.stderr.flush()
    srv.serve_forever()


if __name__ == "__main__":
    main()