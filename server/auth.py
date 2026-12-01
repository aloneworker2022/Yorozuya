"""密碼登入＋錯三次鎖 IP（2026-12-01）

使用者：加入密碼系統；沒有密碼必須先設定密碼；錯三次就鎖 IP，要從 SSH 用 vi 編輯打開。

檔案都在 data/auth/（環境變數 AUTH_DIR 可改）：
- password.json   密碼雜湊（scrypt）。不存在 = 還沒設密碼：任何人打開網頁都只會看到「設定密碼」。
                  忘記密碼：SSH 上去刪掉這個檔（rm data/auth/password.json），重新整理就能重設；
                  換密碼時舊的登入全部失效。
- locked_ips.txt  被鎖的 IP，一行一個（# 後面是註解）。同一個 IP 連續錯三次就寫進來，
                  那個 IP 整個網站都打不開。解鎖：SSH 上去 `vi data/auth/locked_ips.txt`，
                  刪掉那一行、存檔就好（不用重啟 uvicorn，下一個請求就重新讀）。
- sessions.json   登入過的裝置（只存 token 的雜湊）。

登入後發一個 HttpOnly cookie（400 天，每次打開頁面會續期）。
不用登入就能拿的：/auth/*（登入頁本身）、/sw.js、/manifest.json、/icons/*、
/frames/*（相框網頁：沙盒 iframe 沒有 allow-same-origin，瀏覽器不一定帶 cookie；網址含亂數）。

在 nginx／Tailscale serve 之類的反向代理後面，所有人的 IP 都會是 127.0.0.1——
這時設 AUTH_TRUST_PROXY=1，改用 X-Forwarded-For 的第一個 IP（沒在代理後面不要設，可偽造）。
"""

import hashlib
from html import escape as html_escape
import hmac
import json
import os
import secrets
import threading
import time
from pathlib import Path

from fastapi import Request
from fastapi.responses import HTMLResponse, JSONResponse

MAX_FAILS = 3
MIN_PW_LEN = 4
COOKIE = "yoro_session"
COOKIE_MAX_AGE = 400 * 86400
# scrypt 參數：RP5 上一次約 0.1 秒
_N, _R, _P = 2 ** 14, 8, 1

PUBLIC_EXACT = frozenset({"/sw.js", "/manifest.json", "/favicon.ico"})
PUBLIC_PREFIX = ("/auth/", "/icons/", "/frames/")

_LOCK_HEADER = (
    "# 被鎖的 IP（同一個 IP 連續打錯密碼 3 次就會被加進來）\n"
    "# 解鎖：刪掉那一行、存檔。不用重啟伺服器。\n"
    "# 格式：一行一個 IP，# 後面是註解。\n"
)


class Auth:
    def __init__(self, root: Path):
        self.dir = Path(os.environ.get("AUTH_DIR") or (root / "data" / "auth"))
        self.pw_file = self.dir / "password.json"
        self.lock_file = self.dir / "locked_ips.txt"
        self.sess_file = self.dir / "sessions.json"
        self.trust_proxy = os.environ.get("AUTH_TRUST_PROXY", "") not in ("", "0", "false", "no")
        self._mu = threading.Lock()
        self._fails: dict[str, int] = {}
        self._locked: set[str] = set()
        self._lock_mtime = None
        self._pw = None
        self._pw_mtime = None
        self._sess = None

    # ---------- 檔案 ----------
    def _ensure_dir(self):
        self.dir.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(self.dir, 0o700)
        except OSError:
            pass

    @staticmethod
    def _mtime(p: Path):
        try:
            st = p.stat()
            return (st.st_mtime_ns, st.st_size, st.st_ino)
        except FileNotFoundError:
            return None

    def _write_json(self, p: Path, data):
        self._ensure_dir()
        tmp = p.with_name(p.name + f".{os.getpid()}.tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        os.chmod(tmp, 0o600)
        os.replace(tmp, p)

    def password(self):
        """目前的密碼紀錄（dict）或 None＝還沒設。檔案被 SSH 改／刪會重新讀。"""
        m = self._mtime(self.pw_file)
        if m != self._pw_mtime:
            self._pw_mtime = m
            self._pw = None
            if m is not None:
                try:
                    d = json.loads(self.pw_file.read_text(encoding="utf-8"))
                    if d.get("hash") and d.get("salt"):
                        self._pw = d
                except (OSError, ValueError):
                    self._pw = None
        return self._pw

    def locked(self) -> set[str]:
        m = self._mtime(self.lock_file)
        if m != self._lock_mtime:
            self._lock_mtime = m
            ips = set()
            if m is not None:
                try:
                    for line in self.lock_file.read_text(encoding="utf-8").splitlines():
                        ip = line.split("#", 1)[0].strip()
                        if ip:
                            ips.add(ip)
                except OSError:
                    pass
            # 被 vi 刪掉的那行＝解鎖，失敗次數也歸零
            for ip in self._locked - ips:
                self._fails.pop(ip, None)
            self._locked = ips
        return self._locked

    def _lock_ip(self, ip: str):
        self._ensure_dir()
        new = not self.lock_file.exists()
        with open(self.lock_file, "a", encoding="utf-8") as f:
            if new:
                f.write(_LOCK_HEADER)
            f.write(f"{ip}  # {time.strftime('%Y-%m-%d %H:%M:%S')} 密碼連續錯 {MAX_FAILS} 次\n")
        self._lock_mtime = None
        self._fails.pop(ip, None)

    def _sessions(self) -> dict:
        if self._sess is None:
            try:
                self._sess = json.loads(self.sess_file.read_text(encoding="utf-8"))
                if not isinstance(self._sess, dict):
                    self._sess = {}
            except (OSError, ValueError):
                self._sess = {}
        return self._sess

    # ---------- 密碼 ----------
    @staticmethod
    def _hash(pw: str, salt: bytes) -> bytes:
        return hashlib.scrypt(pw.encode("utf-8"), salt=salt, n=_N, r=_R, p=_P, dklen=32)

    def _check(self, pw: str) -> bool:
        rec = self.password()
        if not rec:
            return False
        try:
            got = self._hash(pw, bytes.fromhex(rec["salt"]))
            return hmac.compare_digest(got.hex(), rec["hash"])
        except (ValueError, TypeError):
            return False

    # ---------- 連線 ----------
    def client_ip(self, request: Request) -> str:
        ip = ""
        if self.trust_proxy:
            xff = request.headers.get("x-forwarded-for", "")
            ip = xff.split(",")[0].strip()
        if not ip:
            ip = request.client.host if request.client else ""
        if ip.startswith("::ffff:") and "." in ip:
            ip = ip[7:]
        return ip or "unknown"

    def _sess_key(self, token: str) -> str:
        return hashlib.sha256(token.encode("utf-8")).hexdigest()

    def session_ok(self, request: Request) -> bool:
        tok = request.cookies.get(COOKIE) or ""
        if not tok:
            return False
        rec = self.password()
        if not rec:
            return False
        with self._mu:
            s = self._sessions().get(self._sess_key(tok))
            if not s or s.get("pw") != rec["salt"]:
                return False
            now = time.time()
            if now - float(s.get("last") or 0) > 3600:
                s["last"] = now
                self._save_sessions()
        return True

    def _save_sessions(self):
        rec = self.password()
        cut = time.time() - COOKIE_MAX_AGE
        cur = rec["salt"] if rec else None
        self._sess = {k: v for k, v in self._sessions().items()
                      if v.get("pw") == cur and float(v.get("last") or 0) > cut}
        self._write_json(self.sess_file, self._sess)

    def _new_session(self, request: Request) -> str:
        tok = secrets.token_urlsafe(32)
        now = time.time()
        self._sessions()[self._sess_key(tok)] = {
            "pw": self.password()["salt"], "created": now, "last": now,
            "ip": self.client_ip(request), "ua": (request.headers.get("user-agent") or "")[:160],
        }
        self._save_sessions()
        return tok

    @staticmethod
    def _set_cookie(resp, tok: str):
        resp.set_cookie(COOKIE, tok, max_age=COOKIE_MAX_AGE, httponly=True, samesite="lax", path="/")

    # ---------- 動作 ----------
    def setup(self, request: Request, pw: str, pw2: str):
        with self._mu:
            if self.password():
                return JSONResponse({"ok": False, "error": "已經設定過密碼了，請重新整理後登入"}, status_code=409)
            if pw != pw2:
                return JSONResponse({"ok": False, "error": "兩次輸入的密碼不一樣"}, status_code=400)
            if len(pw) < MIN_PW_LEN:
                return JSONResponse({"ok": False, "error": f"密碼至少 {MIN_PW_LEN} 個字"}, status_code=400)
            salt = secrets.token_bytes(16)
            rec = {"algo": "scrypt", "n": _N, "r": _R, "p": _P, "salt": salt.hex(),
                   "hash": self._hash(pw, salt).hex(), "set_at": time.strftime("%Y-%m-%d %H:%M:%S"),
                   "set_by": self.client_ip(request)}
            self._ensure_dir()
            # O_EXCL：兩支手機同時設，只有先到的那個算
            try:
                fd = os.open(self.pw_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            except FileExistsError:
                return JSONResponse({"ok": False, "error": "已經設定過密碼了，請重新整理後登入"}, status_code=409)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(rec, f, ensure_ascii=False, indent=1)
            self._pw_mtime = None
            self._sess = {}
            tok = self._new_session(request)
        resp = JSONResponse({"ok": True})
        self._set_cookie(resp, tok)
        return resp

    def login(self, request: Request, pw: str):
        ip = self.client_ip(request)
        if not self.password():
            return JSONResponse({"ok": False, "error": "還沒設定密碼", "setup": True}, status_code=409)
        ok = self._check(pw)   # scrypt 不放在鎖裡
        with self._mu:
            if ip in self.locked():
                return JSONResponse({"ok": False, "error": "這個 IP 已被鎖定", "locked": True}, status_code=403)
            if not ok:
                n = self._fails.get(ip, 0) + 1
                self._fails[ip] = n
                if n >= MAX_FAILS:
                    self._lock_ip(ip)
                    return JSONResponse({"ok": False, "error": "密碼連續錯 3 次，這個 IP 已被鎖定", "locked": True},
                                        status_code=403)
                return JSONResponse({"ok": False, "error": f"密碼錯誤，還可以再試 {MAX_FAILS - n} 次",
                                     "left": MAX_FAILS - n}, status_code=401)
            self._fails.pop(ip, None)
            tok = self._new_session(request)
        resp = JSONResponse({"ok": True})
        self._set_cookie(resp, tok)
        return resp

    def logout(self, request: Request):
        tok = request.cookies.get(COOKIE) or ""
        with self._mu:
            if tok and self._sessions().pop(self._sess_key(tok), None) is not None:
                self._save_sessions()
        resp = JSONResponse({"ok": True})
        resp.delete_cookie(COOKIE, path="/")
        return resp

    # ---------- 閘門 ----------
    @staticmethod
    def _wants_html(request: Request) -> bool:
        if request.method != "GET":
            return False
        if request.headers.get("sec-fetch-mode") == "navigate":
            return True
        if "text/html" in (request.headers.get("accept") or ""):
            return True
        # service worker 用 new Request(url) 重抓頁面，不帶 Accept／navigate → 看路徑：/、*.html、沒副檔名的頁面
        path = request.url.path
        if path.startswith(("/api/", "/assets/")):
            return False
        last = path.rsplit("/", 1)[-1]
        return path.endswith("/") or last.endswith(".html") or "." not in last

    @staticmethod
    def _page(kind: str, ip: str):
        # 200（不是 401/403）：Android 殼的主頁 4xx 會蓋掉成它自己的錯誤頁，看不到說明。
        # X-Yorozuya-Auth：service worker 看到就不快取。
        html = _PAGE.replace("__KIND__", kind).replace("__IP__", html_escape(ip)).replace("__MIN__", str(MIN_PW_LEN))
        return HTMLResponse(html, headers={"Cache-Control": "no-store", "X-Yorozuya-Auth": kind})

    async def gate(self, request: Request, call_next):
        path = request.url.path
        ip = self.client_ip(request)
        if ip in self.locked():
            if self._wants_html(request):
                return self._page("locked", ip)
            return JSONResponse({"detail": "這個 IP 已被鎖定", "auth": "locked"}, status_code=403,
                                headers={"X-Yorozuya-Auth": "locked"})
        if path in PUBLIC_EXACT or path.startswith(PUBLIC_PREFIX):
            return await call_next(request)
        if not self.password():
            if self._wants_html(request):
                return self._page("setup", ip)
            return JSONResponse({"detail": "還沒設定密碼", "auth": "setup"}, status_code=401,
                                headers={"X-Yorozuya-Auth": "setup"})
        if not self.session_ok(request):
            if self._wants_html(request):
                return self._page("login", ip)
            return JSONResponse({"detail": "需要登入", "auth": "login"}, status_code=401,
                                headers={"X-Yorozuya-Auth": "login"})
        resp = await call_next(request)
        if self._wants_html(request):
            # 打開頁面就續期 cookie（400 天沒開才會被登出）
            self._set_cookie(resp, request.cookies.get(COOKIE))
        return resp


def install(app, root: Path) -> Auth:
    a = Auth(root)

    @app.post("/auth/setup")
    async def auth_setup(request: Request):
        b = await _body(request)
        return a.setup(request, str(b.get("password") or ""), str(b.get("password2") or ""))

    @app.post("/auth/login")
    async def auth_login(request: Request):
        b = await _body(request)
        return a.login(request, str(b.get("password") or ""))

    @app.post("/auth/logout")
    async def auth_logout(request: Request):
        return a.logout(request)

    @app.get("/auth/status")
    def auth_status(request: Request):
        ip = a.client_ip(request)
        return {"setup": not a.password(), "locked": ip in a.locked(), "loggedIn": a.session_ok(request), "ip": ip}

    app.middleware("http")(a.gate)
    return a


async def _body(request: Request) -> dict:
    try:
        b = await request.json()
        return b if isinstance(b, dict) else {}
    except Exception:
        return {}


_PAGE = """<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no, viewport-fit=cover">
<meta name="theme-color" content="#1d1230">
<title>魅魔萬事屋</title>
<link rel="icon" href="/icons/icon-192.png">
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; min-height: 100dvh; display: flex; align-items: center; justify-content: center;
         background: radial-gradient(circle at 50% 30%, #3a1f5c 0%, #1d1230 60%, #120a1e 100%);
         color: #f1e8ff; font-family: system-ui, -apple-system, "Noto Sans TC", "PingFang TC", sans-serif; padding: 16px; }
  .card { width: 100%; max-width: 360px; background: rgba(20, 10, 34, .82); border: 1px solid #5d3a8a;
          border-radius: 16px; padding: 24px 20px; box-shadow: 0 10px 40px rgba(0,0,0,.5); }
  h1 { margin: 0 0 4px; font-size: 22px; text-align: center; letter-spacing: 2px; }
  .sub { margin: 0 0 20px; text-align: center; color: #c7b3e6; font-size: 14px; line-height: 1.6; }
  label { display: block; font-size: 13px; color: #c7b3e6; margin: 12px 0 6px; }
  input { width: 100%; font-size: 17px; padding: 12px; border-radius: 10px; border: 1px solid #6b4a99;
          background: #160c26; color: #fff; outline: none; }
  input:focus { border-color: #d48cff; }
  button { width: 100%; margin-top: 20px; font-size: 17px; padding: 12px; border: 0; border-radius: 10px;
           background: linear-gradient(135deg, #b44cff, #ff5fa2); color: #fff; font-weight: 600; }
  button:disabled { opacity: .5; }
  .msg { min-height: 1.4em; margin-top: 14px; text-align: center; font-size: 14px; color: #ff8fb4; }
  .hint { margin-top: 14px; font-size: 12px; color: #9c86bd; line-height: 1.6; }
  code { background: #2a1844; padding: 2px 5px; border-radius: 4px; word-break: break-all; }
  .hidden { display: none; }
</style>
</head>
<body>
<div class="card" id="card" data-kind="__KIND__">
  <h1>魅魔萬事屋</h1>
  <div id="v-setup" class="hidden">
    <p class="sub">第一次使用，請先設定密碼。<br>之後每台裝置都要用這個密碼登入。</p>
    <form id="f-setup" autocomplete="off">
      <label for="p1">新密碼（至少 __MIN__ 個字）</label>
      <input id="p1" type="password" autocomplete="new-password" required>
      <label for="p2">再輸入一次</label>
      <input id="p2" type="password" autocomplete="new-password" required>
      <button type="submit">設定密碼</button>
    </form>
    <p class="hint">忘記密碼：SSH 到伺服器刪掉 <code>data/auth/password.json</code> 再重新整理。</p>
  </div>
  <div id="v-login" class="hidden">
    <p class="sub">請輸入密碼</p>
    <form id="f-login">
      <label for="pw">密碼</label>
      <input id="pw" type="password" autocomplete="current-password" required>
      <button type="submit">登入</button>
    </form>
    <p class="hint">連續錯 3 次，這個 IP 會被鎖住。</p>
  </div>
  <div id="v-locked" class="hidden">
    <p class="sub">這個 IP（<code id="ip">__IP__</code>）因為密碼連續錯 3 次，已被鎖定。</p>
    <p class="hint">解鎖：SSH 到伺服器，<br><code>vi data/auth/locked_ips.txt</code><br>刪掉這個 IP 那一行、存檔，再重新整理這一頁。</p>
  </div>
  <div class="msg" id="msg"></div>
</div>
<script>
(() => {
  const $ = id => document.getElementById(id);
  const show = k => { for (const v of ["setup", "login", "locked"]) $("v-" + v).classList.toggle("hidden", v !== k); };
  const kind = $("card").dataset.kind;
  show(kind);
  const msg = t => { $("msg").textContent = t || ""; };
  async function post(url, body, btn) {
    btn.disabled = true; msg("");
    try {
      const r = await fetch(url, { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (j.ok) { msg("成功，載入中…"); location.reload(); return; }
      if (j.locked) { show("locked"); msg(j.error || ""); return; }
      if (j.setup) { show("setup"); }
      msg(j.error || ("伺服器 " + r.status));
    } catch (e) {
      msg("連不上伺服器");
    }
    btn.disabled = false;
  }
  $("f-setup").addEventListener("submit", e => {
    e.preventDefault();
    if ($("p1").value !== $("p2").value) { msg("兩次輸入的密碼不一樣"); return; }
    post("/auth/setup", { password: $("p1").value, password2: $("p2").value }, e.target.querySelector("button"));
  });
  $("f-login").addEventListener("submit", e => {
    e.preventDefault();
    post("/auth/login", { password: $("pw").value }, e.target.querySelector("button"));
    $("pw").value = "";
  });
  const first = kind === "setup" ? $("p1") : kind === "login" ? $("pw") : null;
  if (first) first.focus();
})();
</script>
</body>
</html>
"""
