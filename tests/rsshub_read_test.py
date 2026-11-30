"""python tests/rsshub_read_test.py — 她在房間上網看文章：RSSHub 那一層（server/rsshub_read.py、room_read.read_from_rsshub）"""
import asyncio
import hashlib
import os
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
os.environ.pop("RSSHUB_KEY", None)
os.environ.pop("RSSHUB_ACCESS_KEY", None)
import rsshub_read as R  # noqa: E402
import room_read as rr  # noqa: E402

LONG = "<p>今天介紹一款新的桌遊，規則簡單，四個人玩大約三十分鐘。</p><script>bad()</script><p>美術是手繪風格，很適合新手。卡牌的插畫由三位日本畫家合作，盒子裡還附了中文說明書和計分板，價格大約一千元。</p>"
FEED = {"version": "https://jsonfeed.org/version/1.1", "items": [
    {"title": "新桌遊上市", "url": "https://a.example/1", "content_html": LONG},
    {"title": "只有標題", "url": "https://a.example/2", "content_html": ""},
    {"title": "", "url": "https://a.example/3"},
    {"title": "壞網址", "url": "javascript:x"},
]}


def main():
    # 興趣 → 來源
    assert ("/4gamers", False) in R.sources_for("玩桌遊")
    assert R.sources_for("插花") == []
    assert ("/nasa/apod-ncku", False) in R.sources_for("星空")
    plan = R.plan_routes("插花", rnd=lambda: 0.0)
    assert plan[0][0].startswith("/bing/search/") and plan[0][1] is True and plan[-1] in R.GENERAL
    plan = R.plan_routes("玩桌遊", rnd=lambda: 0.0)
    assert plan[0] == ("/4gamers", False) and plan[2][0].startswith("/bing/search/")

    # 網址：全文、JSON、有密碼用 code 簽，密碼不出現在網址
    u = R.feed_url("/4gamers", key="sekret", base="http://rp5:1200")
    q = parse_qs(urlparse(u).query)
    assert q["mode"] == ["fulltext"] and q["format"] == ["json"] and "sekret" not in u
    assert q["code"] == [hashlib.md5(b"/4gamers" + b"sekret").hexdigest()]
    u2 = R.feed_url(R.search_route("插花")[0], simplified=True, key="", base="http://rp5:1200")
    assert "opencc=s2tw" in u2 and "code=" not in u2 and "%E6%8F%92%E8%8A%B1" in u2

    # 密碼：沒設環境變數就讀 deploy/rsshub/.env
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / ".env"
        f.write_text("# 註解\nRSSHUB_KEY='abc123'\n", encoding="utf-8")
        assert R._key_from_env_file(f) == "abc123"
        assert R._key_from_env_file(Path(d) / "沒有") == ""

    # 解析／清 HTML
    items = R.parse_feed(FEED)
    assert [x["url"] for x in items] == ["https://a.example/1", "https://a.example/2"]
    assert "bad()" not in items[0]["text"] and "三十分鐘" in items[0]["text"]
    assert R.pick_item(items, rnd=lambda: 0.0)["url"] == "https://a.example/1"
    assert R.pick_item(items, seen={"https://a.example/1"})["url"] == "https://a.example/2"   # 只剩短的也行
    assert R.pick_item(items, seen={"https://a.example/1", "https://a.example/2"}) is None

    # 抓：第一個來源壞了（500）換下一個
    calls = []

    def handler(req):
        calls.append(req.url.path)
        if req.url.path == "/4gamers":
            return httpx.Response(500)
        return httpx.Response(200, json=FEED)

    art = asyncio.run(R.find_article("玩桌遊", rnd=lambda: 0.0, transport=httpx.MockTransport(handler)))
    assert art and art["title"] == "新桌遊上市" and calls[0] == "/4gamers" and len(calls) == 2

    # RSSHub 沒開：連線失敗直接放棄（不逐個試）
    n = []

    def refused(req):
        n.append(1)
        raise httpx.ConnectError("refused", request=req)

    assert asyncio.run(R.find_article("插花", transport=httpx.MockTransport(refused))) is None and len(n) == 1

    # 模型寫重點和感想
    async def say(system, user):
        assert "<<<READ>>>" in system and "新桌遊上市" in user and "三十分鐘" in user
        return "<<<READ>>>\n標題：新桌遊上市\n重點：一款規則簡單的新桌遊。四個人半小時。\n感想：我想跟他玩！\n喜歡：5\n<<<END>>>"

    ok = httpx.MockTransport(lambda req: httpx.Response(200, json=FEED))
    got = asyncio.run(rr.read_from_rsshub("小夜", "玩桌遊", "活潑", say=say, transport=ok))
    assert got["via"] == "rsshub" and got["gist"].startswith("一款") and got["feel"].startswith("我") and got["url"] == "https://a.example/1" and got["like"] == 5

    # 模型沒回：內文前段當重點
    async def mute(system, user):
        return ""

    got = asyncio.run(rr.read_from_rsshub("小夜", "玩桌遊", "", say=mute, transport=ok))
    assert got["gist"].startswith("今天介紹") and got["feel"] == ""

    # read_one：沒 Hermes → RSSHub；RSSHub 沒東西 → 新聞
    async def fake_rss(name, topic, persona="", seen=(), say=None):
        return {"title": "T", "url": "https://x", "gist": "g", "feel": "", "via": "rsshub"}

    async def no_rss(*a, **k):
        return None

    async def fake_news(topic):
        return {"title": "N", "url": "", "gist": "", "feel": "", "via": "news"}

    orig_rss, orig_news = rr.read_from_rsshub, rr.read_from_news
    try:
        rr.read_from_rsshub, rr.read_from_news = fake_rss, fake_news
        assert asyncio.run(rr.read_one("小夜", "桌遊", use_hermes=False))["via"] == "rsshub"
        rr.read_from_rsshub = no_rss
        assert asyncio.run(rr.read_one("小夜", "桌遊", use_hermes=False))["via"] == "news"
    finally:
        rr.read_from_rsshub, rr.read_from_news = orig_rss, orig_news
    print("ok - rsshub read")


if __name__ == "__main__":
    main()
