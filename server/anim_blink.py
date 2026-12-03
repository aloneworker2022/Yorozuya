"""半身立繪眨眼動畫試生（2026-12-03，使用者：照產圖一樣，RP5 組 workflow JSON 送到顯卡機算，成品回 RP5 驗證）。

流程：
    RP5 拿半身立繪（去背 PNG）→ 墊底色、縮到 Wan 的尺寸 → /upload/image 傳上 ComfyUI
    → 組 Wan 2.2 I2V A14B（GGUF high／low ＋ LightX2V 4 步）workflow → /prompt
    → 輪詢 /history → /view 把每一幀抓回 RP5：assets/anim_test/<job>/f000.png…
    → /test_blink/ 讀回來挑 5 格、播放驗證。

**還沒接進遊戲**：只寫 assets/anim_test，不動立繪、不動存檔。

顯卡機要有（2026-12-02 PLAN 部署步驟）：
    custom_nodes/ComfyUI-GGUF（UnetLoaderGGUF）
    models/diffusion_models/Wan2.2-I2V-A14B-HighNoise-Q4_K_M.gguf、…LowNoise-Q4_K_M.gguf
    models/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors
    models/vae/wan_2.1_vae.safetensors（14B 用 2.1 的 VAE；wan2.2_vae 是 5B 的）
    models/loras/wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise／_low_noise.safetensors
檔名不寫死：問 ComfyUI 有哪些檔，照關鍵字挑（pick_models）；要指定就設環境變數 WAN_HIGH／WAN_LOW／WAN_TE／WAN_VAE／WAN_LORA_HIGH／WAN_LORA_LOW。

兩種模式：
    both ＝ high 算前半步、low 算後半步（官方做法）
    low  ＝ 只用 low 從頭算（省 RAM、少換一次模型；眨眼動作小，可能就夠）
閉環（loop，預設開；2026-12-03 使用者：全身動、沒辦法成為閉環）：
    WanFirstLastFrameToVideo，首幀、尾幀都是原立繪 → 最後一定回到原樣，接得回第一幀。
    關掉＝WanImageToVideo（只給首幀，尾巴停在哪算哪）。
尾幀另選一張（end="image"；2026-12-03 使用者：可以生成脫衣服的嗎）：
    首幀＝穿衣服的立繪、尾幀＝同一個人脫光的立繪（遊戲本來就有 undress_* 那一族），中間的動作交給 Wan 補；
    裸體是 Illustrious 原本畫好的，畫風一致、不用 NSFW LoRA。尾幀照首幀一樣墊底色、裁成同尺寸。
    end：same＝首尾同一張（閉環，＝舊的 loop=True）／none＝不指定（＝loop=False）／image＝另選一張。
綠幕去背（key，預設開；2026-12-03 使用者選「直接用動畫＋綠幕去背」）：
    立繪墊 #00ff00 送去算 → 幀抓回來逐幀 cutout.chroma_key → kNNN.png（透明）
    → 再包一個 anim.webp（透明、循環；閉環時去掉跟第一幀一樣的最後一幀）。原始幀 fNNN.png 照留。
"""

from __future__ import annotations

import asyncio
import io
import json
import os
import re
import secrets
import shutil
import time
from pathlib import Path

import httpx

import comfy
import cutout

WAN_TIMEOUT = float(os.environ.get("WAN_TIMEOUT", "1200"))   # 一段影片從送出到收完的上限（含換模型）
KEEP_JOBS = int(os.environ.get("WAN_KEEP_JOBS", "30"))        # anim_test 只留最近幾段

DEFAULT_PROMPT = (
    "the woman blinks once slowly: her eyelids close fully, then open again. "
    "Otherwise she stays completely still, same pose, same expression, "
    "static camera, no head movement, no body movement, hair does not move."
)
# LightX2V 4 步是 cfg 1，負向其實沒作用；留著是給之後不用加速 LoRA 時用。
# 官方預設負向拿掉「静态／静止」：眨眼正是要她其他地方不動。
DEFAULT_NEGATIVE = (
    "色调艳丽，过曝，细节模糊不清，字幕，风格，作品，画作，整体发灰，最差质量，低质量，"
    "JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，"
    "形态畸形的肢体，手指融合，杂乱的背景，三条腿，背景人很多，倒着走"
)

SIZES = {"480x704": (480, 704), "544x800": (544, 800), "416x608": (416, 608)}
MODES = ("both", "low")

# 要用到的節點 → 用來確認顯卡機裝好了沒（probe）
LOOP_NODE = "WanFirstLastFrameToVideo"   # 閉環才需要；ComfyUI 內建
NEEDED_NODES = (
    "UnetLoaderGGUF", "CLIPLoader", "VAELoader", "LoraLoaderModelOnly",
    "ModelSamplingSD3", "WanImageToVideo", "KSamplerAdvanced", "VAEDecode", "LoadImage", "SaveImage",
)
# (節點, 欄位) → 檔案清單
_LISTS = {
    "unets": ("UnetLoaderGGUF", "unet_name"),
    "text_encoders": ("CLIPLoader", "clip_name"),
    "vaes": ("VAELoader", "vae_name"),
    "loras": ("LoraLoaderModelOnly", "lora_name"),
}


# ------------------------------------------------------------------ 挑檔

def _combo(spec) -> list[str]:
    """object_info 的下拉選單：舊格式 [[a,b,…], {…}]；新格式 ["COMBO", {"options": […]}]。"""
    try:
        if isinstance(spec[0], list):
            return [str(x) for x in spec[0]]
        if spec[0] == "COMBO" and isinstance(spec[1], dict):
            return [str(x) for x in spec[1].get("options") or []]
    except (IndexError, TypeError, KeyError):
        pass
    return []


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower())


_QUANT_PREF = ("q4km", "q5km", "q6k", "q8", "fp8", "")   # 32GB RAM：小的先


def _pick(options: list[str], must: tuple[str, ...], avoid: tuple[str, ...] = (), env: str = "") -> str:
    want = os.environ.get(env, "").strip() if env else ""
    if want:
        return want if want in options else ""
    hits = [o for o in options if all(m in _norm(o) for m in must) and not any(a in _norm(o) for a in avoid)]
    for q in _QUANT_PREF:
        for o in hits:
            if q in _norm(o):
                return o
    return hits[0] if hits else ""


def pick_models(lists: dict[str, list[str]]) -> tuple[dict[str, str], list[str]]:
    """照關鍵字挑檔。回 (挑到的, 缺哪些的中文說明)。"""
    u, te, va, lo = (lists.get(k) or [] for k in ("unets", "text_encoders", "vaes", "loras"))
    m = {
        "high": _pick(u, ("i2v", "high"), env="WAN_HIGH"),
        "low": _pick(u, ("i2v", "low"), env="WAN_LOW"),
        "te": _pick(te, ("umt5",), env="WAN_TE"),
        # 14B 用 2.1 的 VAE；檔名 wan_2.1_vae → 正規化成 wan21vae
        "vae": _pick(va, ("wan21",), env="WAN_VAE"),
        "lora_high": _pick(lo, ("i2v", "lightx2v", "high"), env="WAN_LORA_HIGH"),
        "lora_low": _pick(lo, ("i2v", "lightx2v", "low"), env="WAN_LORA_LOW"),
    }
    label = {
        "high": "diffusion_models 的 I2V HighNoise .gguf",
        "low": "diffusion_models 的 I2V LowNoise .gguf",
        "te": "text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors",
        "vae": "vae/wan_2.1_vae.safetensors",
        "lora_high": "loras/wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors",
        "lora_low": "loras/wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors",
    }
    return m, [label[k] for k, v in m.items() if not v]


def needed(mode: str) -> tuple[str, ...]:
    """只用 low 不需要 high 那兩個。"""
    return ("low", "te", "vae", "lora_low") if mode == "low" else ("high", "low", "te", "vae", "lora_high", "lora_low")


async def probe(base: str = "") -> dict:
    """問顯卡機：節點裝了沒、模型檔在不在、挑到哪些、VRAM／版本。不佔 GPU。"""
    base = (base or comfy.comfy_url()).rstrip("/")
    out: dict = {"comfy_url": base, "reachable": False, "nodes": {}, "lists": {}, "picked": {}, "missing": [], "loop_ok": False}
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(15, connect=5)) as c:
            st = (await c.get(f"{base}/system_stats")).json()
            out["reachable"] = True
            sysinfo = st.get("system") or {}
            out["version"] = sysinfo.get("comfyui_version") or ""
            out["ram_total_gb"] = round((sysinfo.get("ram_total") or 0) / 2**30, 1)
            devs = st.get("devices") or []
            if devs:
                d = devs[0]
                out["gpu"] = d.get("name") or ""
                out["vram_total_gb"] = round((d.get("vram_total") or 0) / 2**30, 1)
                out["vram_free_gb"] = round((d.get("vram_free") or 0) / 2**30, 1)
            infos = await asyncio.gather(*(c.get(f"{base}/object_info/{n}") for n in NEEDED_NODES), return_exceptions=True)
            try:
                lr = await c.get(f"{base}/object_info/{LOOP_NODE}")
                out["loop_ok"] = lr.status_code < 400 and LOOP_NODE in (lr.json() or {})
            except Exception:  # noqa: BLE001
                out["loop_ok"] = False
    except Exception as e:  # noqa: BLE001
        out["error"] = f"連不上 ComfyUI（{type(e).__name__}）：{base}"
        return out
    info_by: dict = {}
    for n, r in zip(NEEDED_NODES, infos):
        ok = False
        if not isinstance(r, Exception) and r.status_code < 400:
            try:
                j = r.json()
                ok = n in j
                if ok:
                    info_by[n] = j[n]
            except ValueError:
                pass
        out["nodes"][n] = ok
    for key, (node, field) in _LISTS.items():
        spec = ((info_by.get(node) or {}).get("input") or {}).get("required", {}).get(field)
        out["lists"][key] = _combo(spec) if spec else []
    picked, missing = pick_models(out["lists"])
    out["picked"] = picked
    out["missing"] = missing
    out["missing_nodes"] = [n for n, ok in out["nodes"].items() if not ok]
    if not out["nodes"].get("UnetLoaderGGUF"):
        out["missing"].insert(0, "custom_nodes/ComfyUI-GGUF（沒有 UnetLoaderGGUF 節點；裝完要重開 ComfyUI）")
    if not out["nodes"].get("WanImageToVideo"):
        out["missing"].insert(0, "ComfyUI 太舊（沒有 WanImageToVideo；跑 update\\update_comfyui.bat）")
    out["ready_low"] = bool(
        not out["missing_nodes"] and all(picked.get(k) for k in needed("low"))
    )
    out["ready_both"] = bool(not out["missing_nodes"] and all(picked.get(k) for k in needed("both")))
    return out


# ------------------------------------------------------------------ workflow

def clamp_opts(o: dict) -> dict:
    """前端來的參數整理成 Wan 吃得下的值：寬高 16 的倍數、幀數 4n+1。"""
    size = str(o.get("size") or "480x704")
    w, h = SIZES.get(size, SIZES["480x704"])
    length = int(o.get("length") or 33)
    length = max(9, min(81, length))
    length = (length - 1) // 4 * 4 + 1
    mode = o.get("mode") if o.get("mode") in MODES else "both"
    steps = max(2, min(12, int(o.get("steps") or (4 if mode == "both" else 6))))
    seed = int(o.get("seed") or 0)
    if seed <= 0:
        seed = secrets.randbelow(2**31 - 2) + 1
    shift = float(o.get("shift") or 5.0)
    shift = max(1.0, min(12.0, shift))
    end = o.get("end") if o.get("end") in ("same", "none", "image") else ("same" if o.get("loop", True) else "none")
    return {
        "mode": mode, "width": w, "height": h, "size": f"{w}x{h}", "length": length, "steps": steps,
        "seed": seed, "shift": shift, "fps": 16,
        "prompt": (o.get("prompt") or "").strip() or DEFAULT_PROMPT,
        "negative": (o.get("negative") or "").strip() or DEFAULT_NEGATIVE,
        "label": str(o.get("label") or "").strip()[:24],   # 測試器的表情預設名（眨眼／微笑／生氣…），只給紀錄看
        "end": end,
        "loop": end == "same",
        "key": bool(o.get("key", True)),
        "bg": "#00ff00" if o.get("key", True) else (
            o.get("bg") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(o.get("bg") or "")) else "#808080"),
    }


def build_workflow(m: dict[str, str], image_name: str, opt: dict, prefix: str, end_name: str = "") -> dict:
    """ComfyUI API 格式（/prompt 吃的那種）。opt 用 clamp_opts 整理過。"""
    steps, mode = opt["steps"], opt["mode"]
    wf: dict = {
        "2": {"class_type": "UnetLoaderGGUF", "inputs": {"unet_name": m["low"]}},
        "3": {"class_type": "CLIPLoader", "inputs": {"clip_name": m["te"], "type": "wan", "device": "default"}},
        "4": {"class_type": "VAELoader", "inputs": {"vae_name": m["vae"]}},
        "6": {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["2", 0], "lora_name": m["lora_low"], "strength_model": 1.0}},
        "8": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["6", 0], "shift": opt["shift"]}},
        "9": {"class_type": "CLIPTextEncode", "inputs": {"text": opt["prompt"], "clip": ["3", 0]}},
        "10": {"class_type": "CLIPTextEncode", "inputs": {"text": opt["negative"], "clip": ["3", 0]}},
        "11": {"class_type": "LoadImage", "inputs": {"image": image_name}},
        "12": {"class_type": "WanImageToVideo", "inputs": {
            "positive": ["9", 0], "negative": ["10", 0], "vae": ["4", 0],
            "width": opt["width"], "height": opt["height"], "length": opt["length"], "batch_size": 1,
            "start_image": ["11", 0]}},
        "15": {"class_type": "VAEDecode", "inputs": {"samples": ["14", 0], "vae": ["4", 0]}},
        "16": {"class_type": "SaveImage", "inputs": {"images": ["15", 0], "filename_prefix": prefix}},
    }
    if opt.get("end") == "image" and end_name:   # 尾幀另選一張（例：脫光的立繪）
        wf["17"] = {"class_type": "LoadImage", "inputs": {"image": end_name}}
        wf["12"]["class_type"] = LOOP_NODE
        wf["12"]["inputs"]["end_image"] = ["17", 0]
    elif opt.get("loop"):   # 首尾同一張 → 閉環
        wf["12"]["class_type"] = LOOP_NODE
        wf["12"]["inputs"]["end_image"] = ["11", 0]
    common = {"cfg": 1.0, "sampler_name": "euler", "scheduler": "simple", "noise_seed": opt["seed"], "steps": steps,
              "positive": ["12", 0], "negative": ["12", 1]}
    if mode == "both":
        split = max(1, steps // 2)
        wf["1"] = {"class_type": "UnetLoaderGGUF", "inputs": {"unet_name": m["high"]}}
        wf["5"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": m["lora_high"], "strength_model": 1.0}}
        wf["7"] = {"class_type": "ModelSamplingSD3", "inputs": {"model": ["5", 0], "shift": opt["shift"]}}
        wf["13"] = {"class_type": "KSamplerAdvanced", "inputs": {
            **common, "model": ["7", 0], "latent_image": ["12", 2], "add_noise": "enable",
            "start_at_step": 0, "end_at_step": split, "return_with_leftover_noise": "enable"}}
        wf["14"] = {"class_type": "KSamplerAdvanced", "inputs": {
            **common, "model": ["8", 0], "latent_image": ["13", 0], "add_noise": "disable",
            "start_at_step": split, "end_at_step": 10000, "return_with_leftover_noise": "disable"}}
    else:
        wf["14"] = {"class_type": "KSamplerAdvanced", "inputs": {
            **common, "model": ["8", 0], "latent_image": ["12", 2], "add_noise": "enable",
            "start_at_step": 0, "end_at_step": 10000, "return_with_leftover_noise": "disable"}}
    return wf


def prepare_image(src: bytes, width: int, height: int, bg: str) -> bytes:
    """去背 PNG 墊底色（Wan 不吃透明），等比裁切縮到 width×height。"""
    from PIL import Image, ImageOps

    im = Image.open(io.BytesIO(src))
    im.load()
    im = im.convert("RGBA")
    base = Image.new("RGBA", im.size, bg)
    base.alpha_composite(im)
    out = ImageOps.fit(base.convert("RGB"), (width, height), method=Image.LANCZOS, centering=(0.5, 0.0))
    buf = io.BytesIO()
    out.save(buf, "PNG")
    return buf.getvalue()


# ------------------------------------------------------------------ 工作

JOBS: dict[str, dict] = {}
_SEM = asyncio.Semaphore(1)   # 一次一段；GPU 本來就只有一張


def _job_dir(out_root: Path, jid: str) -> Path:
    return out_root / jid


def _write_meta(out_root: Path, job: dict) -> None:
    d = _job_dir(out_root, job["id"])
    d.mkdir(parents=True, exist_ok=True)
    (d / "meta.json").write_text(json.dumps(job, ensure_ascii=False, indent=1), encoding="utf-8")


def public(job: dict) -> dict:
    j = dict(job)
    if j.get("status") in ("queued", "running", "uploading", "generating", "downloading", "keying") and j.get("started"):
        j["elapsed"] = round(time.time() - j["started"], 1)
    return j


def list_jobs(out_root: Path, limit: int = 30) -> list[dict]:
    seen = {}
    if out_root.is_dir():
        for p in out_root.glob("*/meta.json"):
            try:
                j = json.loads(p.read_text(encoding="utf-8"))
                seen[j["id"]] = j
            except (OSError, ValueError, KeyError):
                continue
    for jid, j in JOBS.items():   # 記憶體裡的比較新（進行中）
        seen[jid] = j
    jobs = sorted(seen.values(), key=lambda j: j.get("created") or 0, reverse=True)
    return [public(j) for j in jobs[:limit]]


def get_job(out_root: Path, jid: str) -> dict | None:
    if not re.fullmatch(r"[A-Za-z0-9_-]{4,40}", jid or ""):
        return None
    if jid in JOBS:
        return public(JOBS[jid])
    p = _job_dir(out_root, jid) / "meta.json"
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def prune(out_root: Path, keep: int = KEEP_JOBS) -> int:
    if not out_root.is_dir():
        return 0
    dirs = sorted((d for d in out_root.iterdir() if d.is_dir()), key=lambda d: d.stat().st_mtime, reverse=True)
    n = 0
    for d in dirs[keep:]:
        if d.name in JOBS and JOBS[d.name].get("status") not in ("done", "error"):
            continue
        shutil.rmtree(d, ignore_errors=True)
        n += 1
    return n


def new_job(out_root: Path, opt: dict, src_label: str, src_bytes: bytes, base: str,
            end_label: str = "", end_bytes: bytes = b"") -> dict:
    jid = time.strftime("%m%d-%H%M%S") + "-" + secrets.token_hex(2)
    job = {
        "id": jid, "status": "queued", "created": time.time(), "started": 0, "finished": 0,
        "opt": opt, "src": src_label, "comfy_url": base, "frames": [], "error": "", "models": {},
        "url": f"/assets/anim_test/{jid}/",
    }
    d = _job_dir(out_root, jid)
    d.mkdir(parents=True, exist_ok=True)
    (d / "src_original.png").write_bytes(src_bytes)
    if end_bytes:
        (d / "end_original.png").write_bytes(end_bytes)
        job["end_src"] = end_label
    JOBS[jid] = job
    _write_meta(out_root, job)
    return job


async def _upload(c: httpx.AsyncClient, base: str, name: str, data: bytes) -> str:
    r = await c.post(f"{base}/upload/image", files={"image": (name, data, "image/png")},
                     data={"overwrite": "true", "type": "input"})
    if r.status_code >= 400:
        raise RuntimeError(f"ComfyUI 拒收立繪（HTTP {r.status_code}）：{r.text[:300]}")
    info = r.json() if r.content else {}
    sub = str(info.get("subfolder") or "").strip()
    nm = str(info.get("name") or name)
    return f"{sub}/{nm}" if sub else nm


async def _wait(c: httpx.AsyncClient, base: str, pid: str, job: dict, deadline: float) -> dict:
    while time.time() < deadline:
        r = await c.get(f"{base}/history/{pid}")
        if r.status_code < 400:
            h = r.json().get(pid)
            if h:
                st = h.get("status") or {}
                if st.get("status_str") == "error":
                    raise RuntimeError(comfy._explain_error(st).replace(comfy.MISSING_ENCODER_TAG, ""))
                if h.get("outputs"):
                    return h
        try:   # 排第幾（顯卡機上可能還有別人的單）
            q = (await c.get(f"{base}/queue")).json()
            running = [x[1] for x in q.get("queue_running") or []]
            pending = [x[1] for x in q.get("queue_pending") or []]
            job["queue"] = "算圖中" if pid in running else (f"排隊第 {pending.index(pid) + 1}" if pid in pending else "")
        except Exception:  # noqa: BLE001
            pass
        await asyncio.sleep(2)
    raise RuntimeError(f"ComfyUI 逾時（{WAN_TIMEOUT:.0f} 秒沒算完；可設 WAN_TIMEOUT）")


def _key_one(src: Path, dst: Path) -> tuple[bool, str]:
    shutil.copyfile(src, dst)
    ok, why, _ = cutout.chroma_key(dst)
    return ok, why


async def _key_frames(d: Path, job: dict) -> None:
    """逐幀綠幕去背（放 thread，不卡伺服器）。全部成功才換成透明版；有一幀摳不到就留原始幀並記原因。"""
    job["status"] = "keying"
    n = len(job["frames"])
    out, bad = [], []
    for i in range(n):
        job["keyed"] = i
        ok, why = await asyncio.to_thread(_key_one, d / f"f{i:03d}.png", d / f"k{i:03d}.png")
        if i == 0:
            job["key_info"] = why
        if not ok:
            bad.append(i)
        out.append(f"/assets/anim_test/{job['id']}/k{i:03d}.png")
    job.pop("keyed", None)
    if bad:
        job["key_error"] = f"{len(bad)} 幀摳不到綠幕（例：第 {bad[0]} 幀）；照用原始幀"
    else:
        job["alpha_frames"] = out


def _make_webp(d: Path, job: dict) -> None:
    """包一個循環的 anim.webp（遊戲／瀏覽器 <img> 直接播）。閉環時最後一幀＝第一幀，去掉免得接縫停一下。"""
    try:
        from PIL import Image

        names = [u.rsplit("/", 1)[-1] for u in (job.get("alpha_frames") or job.get("frames") or [])]
        if job["opt"].get("loop") and len(names) > 2:
            names = names[:-1]
        ims = [Image.open(d / nm).convert("RGBA") for nm in names]
        if not ims:
            return
        ims[0].save(d / "anim.webp", save_all=True, append_images=ims[1:], duration=round(1000 / job["opt"].get("fps", 16)),
                    loop=0, quality=85, method=4)
        job["webp"] = f"/assets/anim_test/{job['id']}/anim.webp"
    except Exception as e:  # noqa: BLE001 — 包不起來不影響幀
        job["webp_error"] = f"{type(e).__name__}: {str(e)[:200]}"


async def run_job(out_root: Path, jid: str) -> None:
    job = JOBS[jid]
    base = job["comfy_url"]
    d = _job_dir(out_root, jid)
    try:
        async with _SEM:
            job["status"] = "running"
            job["started"] = time.time()
            _write_meta(out_root, job)
            pr = await probe(base)
            if not pr.get("reachable"):
                raise RuntimeError(pr.get("error") or "ComfyUI 連不上")
            mode = job["opt"]["mode"]
            need = needed(mode)
            lack = [k for k in need if not pr["picked"].get(k)]
            if pr.get("missing_nodes") or lack:
                raise RuntimeError("顯卡機還缺：" + "；".join(pr["missing"] or lack))
            if (job["opt"].get("loop") or job["opt"].get("end") == "image") and not pr.get("loop_ok"):
                raise RuntimeError(f"ComfyUI 沒有 {LOOP_NODE}（閉環／尾幀要用）：更新 ComfyUI，或把尾幀改成「不指定」")
            job["models"] = {k: pr["picked"][k] for k in need}
            job["gpu"] = pr.get("gpu", "")
            opt = job["opt"]
            img = prepare_image((d / "src_original.png").read_bytes(), opt["width"], opt["height"], opt["bg"])
            (d / "src.png").write_bytes(img)
            end_img = b""
            if opt.get("end") == "image":
                if not (d / "end_original.png").is_file():
                    raise RuntimeError("選了「尾幀另選一張」但沒有尾幀圖")
                end_img = prepare_image((d / "end_original.png").read_bytes(), opt["width"], opt["height"], opt["bg"])
                (d / "end.png").write_bytes(end_img)
            async with comfy.lease("comfy"):
                async with httpx.AsyncClient(timeout=httpx.Timeout(120, connect=5)) as c:
                    job["status"] = "uploading"
                    name = await _upload(c, base, f"yorozuya_blink_{jid}.png", img)
                    end_name = await _upload(c, base, f"yorozuya_blink_{jid}_end.png", end_img) if end_img else ""
                    wf = build_workflow(job["models"], name, opt, f"yorozuya_anim/{jid}", end_name)
                    (d / "workflow.json").write_text(json.dumps(wf, ensure_ascii=False, indent=1), encoding="utf-8")
                    job["status"] = "generating"
                    t_gen = time.time()
                    pid, err = await comfy._submit(c, base, wf, f"yorozuya-anim-{jid}")
                    if err:
                        raise RuntimeError(err)
                    hist = await _wait(c, base, pid, job, t_gen + WAN_TIMEOUT)
                    job["gen_sec"] = round(time.time() - t_gen, 1)
                    imgs = comfy._images_of(hist)
                    if not imgs:
                        raise RuntimeError("ComfyUI 跑完了但沒有輸出幀")
                    job["status"] = "downloading"
                    frames = []
                    for i, im in enumerate(imgs):
                        r = await c.get(f"{base}/view", params={
                            "filename": im["filename"], "subfolder": im.get("subfolder", ""), "type": "output"})
                        r.raise_for_status()
                        fn = f"f{i:03d}.png"
                        (d / fn).write_bytes(r.content)
                        frames.append(f"/assets/anim_test/{jid}/{fn}")
                    job["frames"] = frames
            if opt.get("key"):
                await _key_frames(d, job)
            await asyncio.to_thread(_make_webp, d, job)
            job["status"] = "done"
    except Exception as e:  # noqa: BLE001
        job["status"] = "error"
        job["error"] = str(e)[:800] if isinstance(e, RuntimeError) else f"{type(e).__name__}: {str(e)[:600]}"
    finally:
        job["finished"] = time.time()
        if job.get("started"):
            job["elapsed"] = round(job["finished"] - job["started"], 1)
        job.pop("queue", None)
        _write_meta(out_root, job)
        JOBS.pop(jid, None)
        prune(out_root)
