"""server/anim_blink.py：挑檔、參數整理、workflow 連線、立繪墊底色。python tests/anim_blink_test.py"""
import io
import os
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import anim_blink as A  # noqa: E402

LISTS = {
    "unets": ["Wan2.2-I2V-A14B-HighNoise-Q8_0.gguf", "Wan2.2-I2V-A14B-HighNoise-Q4_K_M.gguf",
              "Wan2.2-I2V-A14B-LowNoise-Q4_K_M.gguf", "Wan2.2-T2V-A14B-HighNoise-Q4_K_M.gguf"],
    "text_encoders": ["clip_l.safetensors", "umt5_xxl_fp8_e4m3fn_scaled.safetensors"],
    "vaes": ["wan2.2_vae.safetensors", "wan_2.1_vae.safetensors"],
    "loras": ["wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors",
              "wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors",
              "wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors"],
}


class Pick(unittest.TestCase):
    def test_picks_i2v_q4_and_21_vae(self):
        m, missing = A.pick_models(LISTS)
        self.assertEqual(missing, [])
        self.assertEqual(m["high"], "Wan2.2-I2V-A14B-HighNoise-Q4_K_M.gguf")   # Q4 先於 Q8、不挑 T2V
        self.assertEqual(m["vae"], "wan_2.1_vae.safetensors")                  # 不挑 5B 的 wan2.2_vae
        self.assertIn("i2v", m["lora_high"])

    def test_missing_reported(self):
        m, missing = A.pick_models({**LISTS, "vaes": ["wan2.2_vae.safetensors"], "loras": []})
        self.assertEqual(m["vae"], "")
        self.assertEqual(len(missing), 3)

    def test_env_override(self):
        os.environ["WAN_HIGH"] = "Wan2.2-I2V-A14B-HighNoise-Q8_0.gguf"
        try:
            self.assertEqual(A.pick_models(LISTS)[0]["high"], "Wan2.2-I2V-A14B-HighNoise-Q8_0.gguf")
        finally:
            del os.environ["WAN_HIGH"]

    def test_combo_formats(self):
        self.assertEqual(A._combo([["a", "b"], {}]), ["a", "b"])
        self.assertEqual(A._combo(["COMBO", {"options": ["x"]}]), ["x"])
        self.assertEqual(A._combo(["STRING", {}]), [])


class Opts(unittest.TestCase):
    def test_clamp(self):
        o = A.clamp_opts({"length": 30, "size": "nope", "mode": "weird", "seed": 0, "bg": "red", "key": False})
        self.assertEqual(o["length"], 29)
        self.assertEqual((o["width"], o["height"]), (480, 704))
        self.assertEqual(o["mode"], "both")
        self.assertEqual(o["steps"], 4)
        self.assertGreater(o["seed"], 0)
        self.assertEqual(o["bg"], "#808080")
        self.assertEqual(A.clamp_opts({"mode": "low"})["steps"], 6)
        self.assertEqual(A.clamp_opts({"length": 500})["length"], 81)
        self.assertEqual(A.clamp_opts({"label": "  微笑  "})["label"], "微笑")
        self.assertEqual(len(A.clamp_opts({"label": "x" * 99})["label"]), 24)
        for w, h in A.SIZES.values():
            self.assertEqual((w % 16, h % 16), (0, 0))


class Workflow(unittest.TestCase):
    def _links_ok(self, wf):
        for nid, n in wf.items():
            for v in n["inputs"].values():
                if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str):
                    self.assertIn(v[0], wf, f"{nid} 連到不存在的節點 {v}")

    def test_both(self):
        m, _ = A.pick_models(LISTS)
        wf = A.build_workflow(m, "x.png", A.clamp_opts({"mode": "both", "seed": 7}), "p")
        self._links_ok(wf)
        hi, lo = wf["13"]["inputs"], wf["14"]["inputs"]
        self.assertEqual((hi["start_at_step"], hi["end_at_step"]), (0, 2))
        self.assertEqual(hi["return_with_leftover_noise"], "enable")
        self.assertEqual((lo["start_at_step"], lo["add_noise"]), (2, "disable"))
        self.assertEqual(lo["latent_image"], ["13", 0])
        self.assertEqual(wf["3"]["inputs"]["type"], "wan")

    def test_low_only(self):
        m, _ = A.pick_models(LISTS)
        wf = A.build_workflow(m, "x.png", A.clamp_opts({"mode": "low"}), "p")
        self._links_ok(wf)
        self.assertNotIn("1", wf)
        self.assertNotIn("13", wf)
        lo = wf["14"]["inputs"]
        self.assertEqual((lo["start_at_step"], lo["add_noise"], lo["steps"]), (0, "enable", 6))


class Loop(unittest.TestCase):
    def test_loop_default_on_uses_first_last(self):
        m, _ = A.pick_models(LISTS)
        wf = A.build_workflow(m, "x.png", A.clamp_opts({}), "p")
        n = wf["12"]
        self.assertEqual(n["class_type"], "WanFirstLastFrameToVideo")
        self.assertEqual(n["inputs"]["start_image"], ["11", 0])
        self.assertEqual(n["inputs"]["end_image"], ["11", 0])

    def test_loop_off_plain_i2v(self):
        m, _ = A.pick_models(LISTS)
        wf = A.build_workflow(m, "x.png", A.clamp_opts({"loop": False}), "p")
        self.assertEqual(wf["12"]["class_type"], "WanImageToVideo")
        self.assertNotIn("end_image", wf["12"]["inputs"])


class EndFrame(unittest.TestCase):
    def test_end_modes(self):
        self.assertEqual(A.clamp_opts({})["end"], "same")
        self.assertEqual(A.clamp_opts({"loop": False})["end"], "none")
        o = A.clamp_opts({"end": "image", "loop": True})
        self.assertEqual((o["end"], o["loop"]), ("image", False))
        self.assertEqual(A.clamp_opts({"end": "weird", "loop": False})["end"], "none")

    def test_end_image_workflow(self):
        m, _ = A.pick_models(LISTS)
        wf = A.build_workflow(m, "start.png", A.clamp_opts({"end": "image"}), "p", "end.png")
        self.assertEqual(wf["12"]["class_type"], "WanFirstLastFrameToVideo")
        self.assertEqual(wf["12"]["inputs"]["start_image"], ["11", 0])
        self.assertEqual(wf["12"]["inputs"]["end_image"], ["17", 0])
        self.assertEqual(wf["17"]["inputs"]["image"], "end.png")

    def test_none_has_no_end(self):
        m, _ = A.pick_models(LISTS)
        wf = A.build_workflow(m, "s.png", A.clamp_opts({"end": "none"}), "p")
        self.assertEqual(wf["12"]["class_type"], "WanImageToVideo")
        self.assertNotIn("17", wf)


class Key(unittest.TestCase):
    def test_key_forces_green(self):
        self.assertEqual(A.clamp_opts({})["bg"], "#00ff00")
        self.assertEqual(A.clamp_opts({"key": False})["bg"], "#808080")

    def test_key_and_webp_on_green_frames(self):
        import tempfile
        from PIL import Image as I, ImageDraw
        with tempfile.TemporaryDirectory() as t:
            d = Path(t)
            job = {"id": "x", "opt": A.clamp_opts({}), "frames": []}
            for i in range(5):
                im = I.new("RGB", (96, 140), (0, 255, 0))
                ImageDraw.Draw(im).ellipse([20 + i * 3, 20, 76 + i * 3, 120], fill=(240, 210, 200))   # 每幀不同（相同的幀 WebP 會併成一幀）
                im.save(d / f"f{i:03d}.png")
                job["frames"].append(f"/assets/anim_test/x/f{i:03d}.png")
            import asyncio
            asyncio.run(A._key_frames(d, job))
            self.assertEqual(len(job["alpha_frames"]), 5)
            k = I.open(d / "k002.png")
            self.assertEqual(k.getpixel((2, 2))[3], 0)        # 背景摳掉
            self.assertEqual(k.getpixel((48, 70))[3], 255)    # 人留著
            A._make_webp(d, job)
            w = I.open(d / "anim.webp")
            self.assertEqual(getattr(w, "n_frames", 1), 4)    # 閉環：去掉最後一幀


class Image(unittest.TestCase):
    def test_prepare_flattens_and_resizes(self):
        from PIL import Image as I
        src = I.new("RGBA", (832, 1216), (0, 0, 0, 0))
        buf = io.BytesIO()
        src.save(buf, "PNG")
        out = I.open(io.BytesIO(A.prepare_image(buf.getvalue(), 480, 704, "#808080")))
        self.assertEqual(out.size, (480, 704))
        self.assertEqual(out.mode, "RGB")
        self.assertEqual(out.getpixel((10, 10)), (128, 128, 128))


if __name__ == "__main__":
    unittest.main()
