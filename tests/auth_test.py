"""python tests/auth_test.py — 密碼登入＋錯三次鎖 IP（server/auth.py）

用一個小 FastAPI 掛 auth.install，不載整個 main.py。
"""
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))

from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import auth  # noqa: E402

HTML = {"accept": "text/html", "sec-fetch-mode": "navigate"}


def make(tmp: Path):
    os.environ["AUTH_DIR"] = str(tmp / "auth")
    app = FastAPI()

    @app.get("/api/ping")
    def ping():
        return {"pong": 1}

    @app.get("/")
    def home():
        from fastapi.responses import HTMLResponse
        return HTMLResponse("<p>GAME</p>")

    @app.get("/sw.js")
    def sw():
        return {"sw": 1}

    a = auth.install(app, tmp)
    return a, app


def client(app, ip):
    return TestClient(app, client=(ip, 5555))


def main():
    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d)
        a, app = make(tmp)
        c = client(app, "10.0.0.2")

        # 1. 還沒設密碼：頁面＝設定密碼，API 401，sw.js 不擋
        r = c.get("/", headers=HTML)
        assert r.status_code == 200 and r.headers["x-yorozuya-auth"] == "setup" and "設定密碼" in r.text, r.text[:200]
        assert "GAME" not in r.text
        r = c.get("/api/ping")
        assert r.status_code == 401 and r.json()["auth"] == "setup"
        assert c.get("/sw.js").status_code == 200
        # 沒設密碼前登入不算錯次
        r = c.post("/auth/login", json={"password": "x"})
        assert r.status_code == 409 and r.json().get("setup")

        # 2. 設密碼：兩次不同／太短被擋；成功就直接登入
        assert c.post("/auth/setup", json={"password": "abcd", "password2": "abce"}).status_code == 400
        assert c.post("/auth/setup", json={"password": "ab", "password2": "ab"}).status_code == 400
        r = c.post("/auth/setup", json={"password": "secret1", "password2": "secret1"})
        assert r.status_code == 200 and r.json()["ok"], r.text
        assert (tmp / "auth" / "password.json").is_file()
        assert "secret1" not in (tmp / "auth" / "password.json").read_text()
        assert c.get("/api/ping").json() == {"pong": 1}
        r = c.get("/", headers=HTML)
        assert "GAME" in r.text and auth.COOKIE in r.headers.get("set-cookie", "")
        # 設過就不能再設
        assert c.post("/auth/setup", json={"password": "zzzz", "password2": "zzzz"}).status_code == 409

        # 3. 另一台：要登入；錯兩次還能試，第三次鎖
        c2 = client(app, "10.0.0.3")
        r = c2.get("/", headers=HTML)
        assert r.headers["x-yorozuya-auth"] == "login" and "GAME" not in r.text
        assert c2.get("/api/ping").status_code == 401
        r = c2.post("/auth/login", json={"password": "bad"})
        assert r.status_code == 401 and r.json()["left"] == 2
        r = c2.post("/auth/login", json={"password": "bad"})
        assert r.json()["left"] == 1
        r = c2.post("/auth/login", json={"password": "bad"})
        assert r.status_code == 403 and r.json()["locked"]
        lock = tmp / "auth" / "locked_ips.txt"
        assert "10.0.0.3" in lock.read_text()
        # 鎖了以後：對的密碼也不行、整站打不開
        r = c2.post("/auth/login", json={"password": "secret1"})
        assert r.status_code == 403
        r = c2.get("/", headers=HTML)
        assert r.headers["x-yorozuya-auth"] == "locked" and "10.0.0.3" in r.text and "vi data/auth/locked_ips.txt" in r.text
        assert c2.get("/sw.js").status_code == 403
        # 別的 IP 不受影響
        assert c.get("/api/ping").status_code == 200

        # 4. 中間登入成功會歸零
        c3 = client(app, "10.0.0.4")
        c3.post("/auth/login", json={"password": "bad"})
        c3.post("/auth/login", json={"password": "bad"})
        assert c3.post("/auth/login", json={"password": "secret1"}).json()["ok"]
        c3.cookies.clear()
        r = c3.post("/auth/login", json={"password": "bad"})
        assert r.json()["left"] == 2

        # 5. 像 vi 一樣刪掉那一行＝解鎖（不用重啟），而且重新有 3 次
        lines = [ln for ln in lock.read_text().splitlines() if not ln.startswith("10.0.0.3")]
        lock.write_text("\n".join(lines) + "\n")
        r = c2.get("/", headers=HTML)
        assert r.headers["x-yorozuya-auth"] == "login", r.headers
        r = c2.post("/auth/login", json={"password": "bad"})
        assert r.json()["left"] == 2
        assert c2.post("/auth/login", json={"password": "secret1"}).json()["ok"]
        assert c2.get("/api/ping").status_code == 200
        # 手寫加一行也會鎖
        with open(lock, "a") as f:
            f.write("10.0.0.4   # 手動\n")
        assert c3.get("/api/ping").status_code == 403

        # 6. 伺服器重開（新的 Auth 物件）登入還在
        a2, app2 = make(tmp)
        cc = TestClient(app2, client=("10.0.0.2", 5555))
        cc.cookies.update(c.cookies)
        assert cc.get("/api/ping").status_code == 200

        # 7. SSH 刪掉 password.json＝重新設定；舊登入失效
        (tmp / "auth" / "password.json").unlink()
        r = c.get("/", headers=HTML)
        assert r.headers["x-yorozuya-auth"] == "setup"
        assert c.get("/api/ping").status_code == 401
        assert c.post("/auth/setup", json={"password": "newpw", "password2": "newpw"}).json()["ok"]
        assert c.get("/api/ping").status_code == 200
        assert c2.get("/api/ping").status_code == 401   # 舊密碼時代的登入作廢

        # 8. 登出
        assert c.post("/auth/logout").json()["ok"]
        assert c.get("/api/ping").status_code == 401

        # 9. 反向代理：預設不信 X-Forwarded-For；AUTH_TRUST_PROXY=1 才用
        c5 = client(app, "10.0.0.9")
        assert c5.get("/auth/status", headers={"x-forwarded-for": "10.0.0.3"}).json()["ip"] == "10.0.0.9"
        os.environ["AUTH_TRUST_PROXY"] = "1"
        a3, app3 = make(tmp)
        del os.environ["AUTH_TRUST_PROXY"]
        c6 = TestClient(app3, client=("127.0.0.1", 5555))
        assert c6.get("/auth/status", headers={"x-forwarded-for": "10.0.0.7, 127.0.0.1"}).json()["ip"] == "10.0.0.7"

    print("auth_test OK")


if __name__ == "__main__":
    main()
