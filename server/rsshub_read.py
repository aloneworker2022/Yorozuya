"""她在房間上網看文章：從自架 RSSHub 拿「照她興趣」的文章（2026-11-30 使用者：「可以加入」RSSHub）。

順序（room_read.read_one）：有 Hermes 先叫 Hermes → 這裡（RSSHub）→ 日本新聞標題（jp_news）。
RSSHub 裝在 RP5（Docker，見 deploy/rsshub/），沒開或連不到就直接退下一層，不會卡住。

- 網址：環境變數 RSSHUB_URL（預設 http://127.0.0.1:1200）。
- 存取密碼：deploy/rsshub/.env 的 RSSHUB_KEY（RSSHub 容器也讀這份；環境變數 RSSHUB_KEY 有設則優先）。用 RSSHub 的 code=md5(路徑+密碼) 簽，密碼本身不放進網址。
- 興趣對來源：下面 SOURCES，路由名都從 RSSHub 套件（2026.11.30）的路由表核對過，只用不需要設定、沒有反爬標記的。
  興趣對不到（插花、多肉…）或來源沒東西 → RSSHub 的 Bing 搜尋（/bing/search/:keyword）找網頁。
- 一律帶 mode=fulltext（RSSHub 自己抓全文）、format=json（JSON Feed）、limit；簡體來源加 opencc=s2tw 轉繁體。
純函式（挑來源、組網址、解析、清 HTML）可單獨測；抓取用 httpx，測試可塞 transport。
"""
from __future__ import annotations

import hashlib
import html
import os
import random
import re
from pathlib import Path
from urllib.parse import quote, urlencode

import httpx

DEFAULT_URL = "http://127.0.0.1:1200"
FETCH_TIMEOUT_S = 90          # 全文模式要 RSSHub 逐篇抓，慢
LIMIT = 6
TEXT_MAX = 2400               # 給模型看的內文上限（字）
TEXT_MIN = 60                 # 內文太短（只有標題）就換一篇

# 興趣關鍵字 → 來源路由（route, 簡體?）。關鍵字用「包含」比對她的興趣／喜好字串。
SOURCES: list[tuple[tuple[str, ...], list[tuple[str, bool]]]] = [
    (("遊戲", "電玩", "桌遊", "手遊", "動漫", "動畫", "漫畫"), [("/4gamers", False), ("/kadokawa/blog", False)]),
    (("小說", "推理", "書", "手帳", "鋼筆", "寫作", "輕小說"), [("/kadokawa/blog", False)]),
    (("音樂", "唱歌", "吉他", "黑膠", "爵士", "樂團", "街舞"), [("/5music/new-releases", False)]),
    (("星空", "天文", "星星", "宇宙"), [("/nasa/apod-ncku", False)]),
    (("運動", "健康", "夜跑", "跑步", "登山", "羽球", "衝浪", "潛水", "露營", "腳踏車", "夜騎", "瑜珈", "健身"), [("/commonhealth", False)]),
    (("設計", "逛展", "美術", "展覽", "攝影", "拍立得", "底片", "畫畫", "陶藝", "選物", "明信片", "插畫"), [("/shoppingdesign/posts", False), ("/mplus/content/magazine", False), ("/pixivision/zh-tw", False)]),
    (("電影", "追劇", "劇", "影集"), [("/cnbeta/category/movie", True)]),
    (("科技", "科學", "3C", "手機", "AI"), [("/bnext", False), ("/scitechvista", False)]),
]
# 什麼都對不到、搜尋也沒東西：一般新聞／閱讀（她隨便滑）
GENERAL = [("/cw/today", False), ("/pts/dailynews", False), ("/udn/global", False), ("/thenewslens/latest-article", False), ("/nhk/news_web_easy", False)]

_TAG = re.compile(r"<[^>]+>")
_WS = re.compile(r"[ \t\r\f\v]+")
_BLANKS = re.compile(r"\n\s*\n+")
_DROP = re.compile(r"<(script|style|noscript|figure|figcaption)[^>]*>.*?</\1>", re.S | re.I)


def base_url() -> str:
    return (os.environ.get("RSSHUB_URL") or DEFAULT_URL).rstrip("/")


ENV_FILE = Path(__file__).resolve().parent.parent / "deploy" / "rsshub" / ".env"


def _key_from_env_file(path: Path = ENV_FILE) -> str:
    """deploy/rsshub/.env 裡的 RSSHUB_KEY（跟 RSSHub 容器讀同一份，只要改一個地方）。"""
    try:
        for line in path.read_text(encoding="utf-8").splitlines():
            k, sep, v = line.strip().partition("=")
            if sep and k.strip() == "RSSHUB_KEY":
                return v.strip().strip('"').strip("'")
    except OSError:
        pass
    return ""


def access_key() -> str:
    """環境變數 RSSHUB_KEY 優先；沒設就讀 deploy/rsshub/.env。"""
    return (os.environ.get("RSSHUB_KEY") or os.environ.get("RSSHUB_ACCESS_KEY") or _key_from_env_file() or "").strip()


def sources_for(topic: str) -> list[tuple[str, bool]]:
    """這個主題對得到的來源（可能空）。"""
    t = str(topic or "")
    out: list[tuple[str, bool]] = []
    for keys, routes in SOURCES:
        if any(k in t for k in keys):
            out += [r for r in routes if r not in out]
    return out


def search_route(topic: str) -> tuple[str, bool]:
    """Bing 搜尋（cn.bing.com，結果常是簡體 → 轉繁體）。"""
    return ("/bing/search/" + quote(f"{topic} 心得", safe=""), True)


def plan_routes(topic: str, rnd=random.random) -> list[tuple[str, bool]]:
    """依序要試的路由：對到的來源（隨機一個先）→ Bing 搜尋 → 一般新聞（隨機一個）。"""
    own = sources_for(topic)
    if own:
        i = int(float(rnd()) * len(own)) % len(own)
        own = own[i:] + own[:i]
    gen = GENERAL[int(float(rnd()) * len(GENERAL)) % len(GENERAL)]
    return own[:2] + [search_route(topic), gen]


def feed_url(route: str, simplified: bool = False, key: str | None = None, base: str | None = None, limit: int = LIMIT) -> str:
    """組 RSSHub 網址。有密碼就加 code=md5(路徑+密碼)（RSSHub access-control 認這個），不把密碼放進網址。"""
    path = route if route.startswith("/") else "/" + route
    q = {"format": "json", "mode": "fulltext", "limit": str(limit)}
    if simplified:
        q["opencc"] = "s2tw"
    k = access_key() if key is None else key
    if k:
        # RSSHub 用 new URL(req.url).pathname 算（百分比編碼過的）→ 這裡的 path 也是編碼過的（search_route 用 quote）
        q["code"] = hashlib.md5((path + k).encode("utf-8")).hexdigest()
    return f"{base or base_url()}{path}?{urlencode(q)}"


def clean_text(raw: str) -> str:
    """HTML → 純文字（段落留換行）。"""
    s = _DROP.sub(" ", str(raw or ""))
    s = re.sub(r"<\s*(br|/p|/div|/li|/h\d)\s*/?>", "\n", s, flags=re.I)
    s = html.unescape(_TAG.sub(" ", s))
    s = _WS.sub(" ", s)
    s = _BLANKS.sub("\n", s)
    return "\n".join(line.strip() for line in s.split("\n") if line.strip()).strip()


def parse_feed(data: dict) -> list[dict]:
    """JSON Feed（RSSHub format=json）→ [{title, url, text, date}]。"""
    out = []
    for it in (data or {}).get("items") or []:
        if not isinstance(it, dict):
            continue
        title = clean_text(it.get("title") or "")[:200]
        url = str(it.get("url") or it.get("external_url") or "").strip()
        if not title or not re.match(r"https?://", url):
            continue
        text = clean_text(it.get("content_html") or it.get("content_text") or it.get("summary") or "")
        out.append({"title": title, "url": url, "text": text[:TEXT_MAX], "date": str(it.get("date_published") or "")})
    return out


def pick_item(items: list[dict], seen=(), rnd=random.random) -> dict | None:
    """挑一篇：沒看過、內文夠長的優先；都太短就退而求其次（只有標題也算）。"""
    seen = set(seen or ())
    fresh = [x for x in items if x["url"] not in seen]
    if not fresh:
        return None
    good = [x for x in fresh if len(x["text"]) >= TEXT_MIN] or fresh
    return good[int(float(rnd()) * len(good)) % len(good)]


async def fetch_feed(route: str, simplified: bool = False, transport=None) -> list[dict]:
    url = feed_url(route, simplified)
    async with httpx.AsyncClient(timeout=httpx.Timeout(FETCH_TIMEOUT_S, connect=3.0), transport=transport) as c:
        r = await c.get(url, headers={"Accept": "application/feed+json, application/json"})
        r.raise_for_status()
        return parse_feed(r.json())


async def find_article(topic: str, seen=(), rnd=random.random, transport=None) -> dict | None:
    """照主題找一篇（含內文）。RSSHub 連不到 → 直接回 None（不再試別的路由）。"""
    for route, simp in plan_routes(topic, rnd):
        try:
            items = await fetch_feed(route, simp, transport=transport)
        except (httpx.ConnectError, httpx.ConnectTimeout):
            return None                       # 沒開 RSSHub：別浪費時間
        except Exception:
            continue                          # 這個來源壞了／逾時：換下一個
        got = pick_item(items, seen, rnd)
        if got:
            return {**got, "route": route.split("?")[0]}
    return None


def gist_prompt(name: str, topic: str, persona: str, title: str, text: str) -> tuple[str, str]:
    """給模型：讀完這篇，寫重點＋她的一句感想（格式跟 Hermes 的一樣，room_read.parse_read 解）。"""
    who = f"你是「{name or '她'}」" + (f"（{persona}）" if persona else "") + "。"
    system = "\n".join([
        who + "你在家裡用手機看了一篇文章。",
        "只輸出下面這一段（台灣口語的繁體中文），不要別的字：",
        "<<<READ>>>",
        "標題：文章的標題（照原文）",
        "重點：2～3 句，這篇在講什麼（只寫文章裡有的，不要編）",
        "感想：用「我」寫一句你自己的感想（照你的個性）",
        "喜歡：1～5 的數字，你有多喜歡這篇（5＝超喜歡、很想拿給他看）",
        "<<<END>>>",
    ])
    user = f"你本來想看跟「{topic}」有關的東西。\n標題：{title}\n內文：\n{text[:TEXT_MAX]}"
    return system, user


def fallback_gist(text: str) -> str:
    """模型沒回：內文前面一小段當重點。"""
    s = re.sub(r"\s+", " ", str(text or "")).strip()
    if not s:
        return ""
    cut = re.split(r"(?<=[。！？!?])", s[:160])
    return ("".join(cut[:2]) if len(cut) > 1 else s[:90]).strip()
