import json
import os

import av
import librosa
import numpy as np
import soundfile as sf

VOICE_DIR = r"C:\Users\25892\Doubao\chats\2026-12-04\new-chat\ClosurePetWeb\assets\voice"
OUT_WAV = r"E:\AI\gsv\dataset\closure"
OUT_LIST = r"E:\AI\gsv\dataset\closure.list"
SPK = "closure"
TARGET_SR = 32000

os.makedirs(OUT_WAV, exist_ok=True)

with open(os.path.join(VOICE_DIR, "manifest.json"), encoding="utf-8") as f:
    manifest = json.load(f)

lines = []
stats = []
idx = 0
for text, info in manifest.items():
    src = os.path.join(VOICE_DIR, info["zh"])
    if not os.path.exists(src):
        continue
    try:
        container = av.open(src)
        stream = container.streams.audio[0]
        chunks = [frame.to_ndarray() for frame in container.decode(stream)]
        container.close()
        audio = np.concatenate(chunks, axis=-1).astype(np.float32)
        audio = audio.reshape(-1)
        sr = stream.sample_rate
        if sr != TARGET_SR:
            audio = librosa.resample(audio, orig_sr=sr, target_sr=TARGET_SR)
        peak = float(np.max(np.abs(audio))) or 1.0
        audio = audio / peak * 0.95
        idx += 1
        name = f"{SPK}_{idx:03d}"
        dst = os.path.join(OUT_WAV, name + ".wav")
        sf.write(dst, audio, TARGET_SR, subtype="PCM_16")
        dur = len(audio) / TARGET_SR
        clean = text.replace("|", "，").replace("\n", "").strip()
        lines.append(f"{name}|{SPK}|zh|{clean}")
        stats.append((name, dur, clean[:20]))
    except Exception as e:
        print("跳过", info["zh"], e)

with open(OUT_LIST, "w", encoding="utf-8") as f:
    f.write("\n".join(lines) + "\n")

print(f"共 {len(lines)} 条，总时长 {sum(s[1] for s in stats):.1f}s")
for n, d, t in stats:
    print(f"  {n} {d:5.2f}s {t}")
print("list ->", OUT_LIST)