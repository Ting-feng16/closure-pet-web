import json
import os

CFG = r"E:\AI\gsv\GPT-SoVITS\GPT_SoVITS\configs\s2v2Pro.json"
OUT = r"E:\AI\gsv\GPT-SoVITS\tmp_s2_closure.json"
PM = "GPT_SoVITS/pretrained_models"

with open(CFG, encoding="utf-8") as f:
    data = json.load(f)

epochs = int(os.environ.get("S2_EPOCHS", "20"))
batch = int(os.environ.get("S2_BATCH", "4"))

data["train"]["batch_size"] = batch
data["train"]["epochs"] = epochs
data["train"]["text_low_lr_rate"] = 0.4
data["train"]["pretrained_s2G"] = f"{PM}/v2Pro/s2Gv2Pro.pth"
data["train"]["pretrained_s2D"] = f"{PM}/v2Pro/s2Dv2Pro.pth"
data["train"]["if_save_latest"] = True
data["train"]["if_save_every_weights"] = True
data["train"]["save_every_epoch"] = 5
data["train"]["gpu_numbers"] = "0"
data["train"]["grad_ckpt"] = False
data["train"]["lora_rank"] = "32"
data["train"]["fp16_run"] = True
data["model"]["version"] = "v2Pro"
data["data"]["exp_dir"] = "logs/closure"
data["s2_ckpt_dir"] = "logs/closure/logs_s2_v2Pro"
data["save_weight_dir"] = "SoVITS_weights_v2Pro"
data["name"] = "closure"
data["version"] = "v2Pro"

os.makedirs(os.path.join(os.path.dirname(CFG), "..", "..", "SoVITS_weights_v2Pro"), exist_ok=True)
with open(OUT, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)

print("写入", OUT)
print("epochs", epochs, "batch", batch)
print("exp_dir", data["data"]["exp_dir"], "ckpt", data["s2_ckpt_dir"])