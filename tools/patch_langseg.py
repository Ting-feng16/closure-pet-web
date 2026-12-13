from pathlib import Path

p = Path(r"E:\AI\gsv\GPT-SoVITS\GPT_SoVITS\text\LangSegmenter\langsegmenter.py")
s = p.read_text(encoding="utf-8")
old = 'fast_langdetect.infer._default_detector = fast_langdetect.infer.LangDetector(fast_langdetect.infer.LangDetectConfig(cache_dir=Path(__file__).parent.parent.parent / "pretrained_models" / "fast_langdetect"))'
new = ('# 本机无法访问外网下载 lid.176.bin，改用 fast_langdetect 自带的轻量模型 lid.176.ftz\n'
       '_LITE_MODEL = Path(fast_langdetect.__file__).parent / "resources" / "lid.176.ftz"\n'
       'fast_langdetect.infer._default_detector = fast_langdetect.infer.LangDetector(fast_langdetect.infer.LangDetectConfig('
       'cache_dir=Path(__file__).parent.parent.parent / "pretrained_models" / "fast_langdetect", '
       'custom_model_path=str(_LITE_MODEL)))')
if old not in s:
    print("未找到目标行，未修改")
else:
    p.write_text(s.replace(old, new), encoding="utf-8")
    print("已替换")
print(p.read_text(encoding="utf-8")[:600])