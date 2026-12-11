import gc
import os
import sys
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
os.chdir(ROOT)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "GPT_SoVITS"))

import numpy as np
import soundfile as sf
import torch
from GPT_SoVITS.TTS_infer_pack.TTS import TTS, TTS_Config

PM = "GPT_SoVITS/pretrained_models"
S1_FT = "GPT_weights_v2Pro/closure-e20.ckpt"
S2_FT = "SoVITS_weights_v2Pro/closure_e20_s700.pth"

cfg = TTS_Config({
    "custom": {
        "device": "cuda",
        "is_half": True,
        "version": "v2Pro",
        "t2s_weights_path": f"{PM}/s1v3.ckpt",
        "vits_weights_path": f"{PM}/v2Pro/s2Gv2Pro.pth",
        "cnhuhbert_base_path": f"{PM}/chinese-hubert-base",
        "bert_base_path": f"{PM}/chinese-roberta-wwm-ext-large",
    }
})
t0 = time.time()
tts = TTS(cfg)
print(f"[load] {time.time() - t0:.1f}s", flush=True)

REF = "E:/AI/gsv/refs/ref_coffee.wav"
REF_TEXT = "给，咖啡。看你那黑眼圈，昨晚又熬夜了吧？"

LINES = [
    ("L1", "博士，你要的那批配件我到货了，价格给你压到最低，记得签字报销哦。"),
    ("L2", "欢迎回来，博士。今天想喝点什么？咖啡还是茶？"),
    ("L3", "别担心，资金的事我来想办法。采购部还没有穷到那个份上。"),
    ("L4", "这条走廊的灯又坏了。工程部那帮人，明天得去催他们一次。"),
]


def synth(text):
    audio = None
    sr = 32000
    for sr_, chunk in tts.run({
        "text": text, "text_lang": "zh",
        "ref_audio_path": REF, "prompt_text": REF_TEXT, "prompt_lang": "zh",
        "top_k": 15, "top_p": 1.0, "temperature": 1.0,
        "text_split_method": "cut5", "batch_size": 1, "speed_factor": 1.0,
        "split_bucket": True, "return_fragment": False, "seed": 42,
    }):
        sr = sr_
        audio = chunk if audio is None else np.concatenate([audio, chunk])
    return audio, sr


synth("预热。")
print("[warm] done", flush=True)

for ltag, text in LINES:
    t1 = time.time()
    audio, sr = synth(text)
    path = f"E:/AI/gsv/out/{ltag}_base.wav"
    sf.write(path, audio, sr)
    print(f"[{ltag}/base] {len(audio) / sr:.2f}s cost={time.time() - t1:.2f}s", flush=True)

tts.init_t2s_weights(S1_FT)
tts.init_vits_weights(S2_FT)
gc.collect()
torch.cuda.empty_cache()
print("[switch] finetuned loaded", flush=True)

for ltag, text in LINES:
    t1 = time.time()
    audio, sr = synth(text)
    path = f"E:/AI/gsv/out/{ltag}_ft.wav"
    sf.write(path, audio, sr)
    print(f"[{ltag}/ft] {len(audio) / sr:.2f}s cost={time.time() - t1:.2f}s", flush=True)

print("ALL DONE", flush=True)