import os
import sys
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
os.chdir(ROOT)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "GPT_SoVITS"))

import numpy as np
import soundfile as sf
from GPT_SoVITS.TTS_infer_pack.TTS import TTS, TTS_Config

VERSION = os.environ.get("GSV_VER", "v2Pro")
PM = "GPT_SoVITS/pretrained_models"
MAP = {
    "v2Pro": f"{PM}/v2Pro/s2Gv2Pro.pth",
    "v4": f"{PM}/gsv-v4-pretrained/s2Gv4.pth",
}
T2S = {
    "v2": f"{PM}/gsv-v2final-pretrained/s1bert25hz-5kh-longer-epoch=12-step=369668.ckpt",
}
t2s = T2S.get(VERSION, f"{PM}/s1v3.ckpt")

cfg = TTS_Config({
    "custom": {
        "device": "cuda",
        "is_half": True,
        "version": VERSION,
        "t2s_weights_path": t2s,
        "vits_weights_path": MAP[VERSION],
        "cnhuhbert_base_path": f"{PM}/chinese-hubert-base",
        "bert_base_path": f"{PM}/chinese-roberta-wwm-ext-large",
    }
})
t0 = time.time()
tts = TTS(cfg)
print(f"[load] {time.time() - t0:.1f}s", flush=True)

REF = "E:/AI/gsv/refs/ref_coffee.wav"
REF_TEXT = "给，咖啡。看你那黑眼圈，昨晚又熬夜了吧？"

sentences = [
    "博士，今天的采购清单我整理好了。",
    "这批配件一共三千二百块，你看要不要批。",
    "别皱眉嘛，我又没多收你的。",
]

os.makedirs("E:/AI/gsv/out", exist_ok=True)
for i, text in enumerate(sentences, 1):
    inputs = {
        "text": text,
        "text_lang": "zh",
        "ref_audio_path": REF,
        "prompt_text": REF_TEXT,
        "prompt_lang": "zh",
        "top_k": 15,
        "top_p": 1.0,
        "temperature": 1.0,
        "text_split_method": "cut5",
        "batch_size": 1,
        "speed_factor": 1.0,
        "split_bucket": True,
        "return_fragment": False,
        "fragment_interval": 0.3,
        "seed": 42,
    }
    t1 = time.time()
    audio = None
    sr = 32000
    for sr_, chunk in tts.run(inputs):
        sr = sr_
        audio = chunk if audio is None else np.concatenate([audio, chunk])
    dur = len(audio) / sr
    cost = time.time() - t1
    path = f"E:/AI/gsv/out/s{i}.wav"
    sf.write(path, audio, sr)
    print(f"[{i}] {text}  audio={dur:.2f}s  cost={cost:.2f}s  RTF={cost / dur:.2f}  -> {path}", flush=True)