import os
import sys
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
os.chdir(ROOT)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "GPT_SoVITS"))

import soundfile as sf
from GPT_SoVITS.TTS_infer_pack.TTS import TTS, TTS_Config

VERSION = os.environ.get("GSV_VER", "v2Pro")
PM = "GPT_SoVITS/pretrained_models"
MAP = {
    "v2Pro": f"{PM}/v2Pro/s2Gv2Pro.pth",
    "v2ProPlus": f"{PM}/v2Pro/s2Gv2ProPlus.pth",
    "v4": f"{PM}/gsv-v4-pretrained/s2Gv4.pth",
    "v3": f"{PM}/s2Gv3.pth",
    "v2": f"{PM}/gsv-v2final-pretrained/s2G2333k.pth",
}
T2S = {
    "v2": f"{PM}/gsv-v2final-pretrained/s1bert25hz-5kh-longer-epoch=12-step=369668.ckpt",
}
t2s = T2S.get(VERSION, f"{PM}/s1v3.ckpt")

cfg_dict = {
    "custom": {
        "device": "cuda",
        "is_half": True,
        "version": VERSION,
        "t2s_weights_path": t2s,
        "vits_weights_path": MAP[VERSION],
        "cnhuhbert_base_path": f"{PM}/chinese-hubert-base",
        "bert_base_path": f"{PM}/chinese-roberta-wwm-ext-large",
    }
}
print(f"[cfg] version={VERSION}", flush=True)
t0 = time.time()
cfg = TTS_Config(cfg_dict)
tts = TTS(cfg)
print(f"[load] {time.time() - t0:.1f}s", flush=True)

text = sys.argv[1] if len(sys.argv) > 1 else "博士，今天的采购清单我整理好了，你看看还有什么要补的。"
ref = sys.argv[2] if len(sys.argv) > 2 else "E:/AI/gsv/refs/ref_coffee.wav"
ref_text = sys.argv[3] if len(sys.argv) > 3 else "给，咖啡。看你那黑眼圈，昨晚又熬夜了吧？"
out = sys.argv[4] if len(sys.argv) > 4 else "E:/AI/gsv/out/test.wav"

inputs = {
    "text": text,
    "text_lang": "zh",
    "ref_audio_path": ref,
    "prompt_text": ref_text,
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
if VERSION == "v4":
    inputs["sample_steps"] = 32

os.makedirs(os.path.dirname(out), exist_ok=True)
t1 = time.time()
gen = tts.run(inputs)
audio = None
sr = 32000
for sr_, chunk in gen:
    sr = sr_
    audio = chunk if audio is None else __import__("numpy").concatenate([audio, chunk])
print(f"[infer] {time.time() - t1:.2f}s  audio={len(audio) / sr:.2f}s", flush=True)
sf.write(out, audio, sr)
print(f"[out] {out}", flush=True)