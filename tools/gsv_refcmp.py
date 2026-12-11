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

PM = "GPT_SoVITS/pretrained_models"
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

# 先预热
tts.run({
    "text": "预热。", "text_lang": "zh",
    "ref_audio_path": "E:/AI/gsv/refs/ref_coffee.wav",
    "prompt_text": "给，咖啡。看你那黑眼圈，昨晚又熬夜了吧？", "prompt_lang": "zh",
    "text_split_method": "cut5", "batch_size": 1, "split_bucket": True,
    "return_fragment": False, "seed": 42,
})
print("[warm] done", flush=True)

refs = [
    ("A_咖啡", "E:/AI/gsv/refs/ref_coffee.wav", "给，咖啡。看你那黑眼圈，昨晚又熬夜了吧？"),
    ("B_经费", "E:/AI/gsv/refs/ref_budget.wav", "别太担心，博士。现在的资金我还能再坚持一段时间。"),
    ("C_惠顾", "E:/AI/gsv/refs/ref_purchase.wav", "感谢惠顾~采购部随时欢迎下次光临！"),
]
text = "博士，你要的那批配件我到货了，价格给你压到最低，记得签字报销哦。"

for tag, ref, ref_text in refs:
    t1 = time.time()
    audio = None
    sr = 32000
    for sr_, chunk in tts.run({
        "text": text, "text_lang": "zh",
        "ref_audio_path": ref, "prompt_text": ref_text, "prompt_lang": "zh",
        "top_k": 15, "top_p": 1.0, "temperature": 1.0,
        "text_split_method": "cut5", "batch_size": 1, "speed_factor": 1.0,
        "split_bucket": True, "return_fragment": False, "seed": 42,
    }):
        sr = sr_
        audio = chunk if audio is None else np.concatenate([audio, chunk])
    cost = time.time() - t1
    path = f"E:/AI/gsv/out/ref_{tag}.wav"
    sf.write(path, audio, sr)
    print(f"[{tag}] audio={len(audio) / sr:.2f}s cost={cost:.2f}s -> {path}", flush=True)