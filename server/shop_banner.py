"""Daily shop artwork: persisted text-to-image orders using the shared GPU queue."""
import hashlib
import json
import random
import time
from pathlib import Path

# 2026-12-02 使用者：店員是魅魔、巨乳、比較裸露（露但不全裸：nude／nipples 仍在負向）。
# 第 3 版（同日，使用者：我們是店員，怎麼坐在店舖外面）：「室內、站在櫃檯後面」放最前面加權重
#   （CLIP 前面的字最有力，原本排在一長串後面被吃掉）；店面只寫「她背後的貨架」，拿掉 garden／cherry blossoms
#   這種會把人拉到戶外的字；負向擋 outdoors／街道／店門口／坐著。
# 改 prompt 就把 PROMPT_REV +1：當天已經生好的舊圖會重生一次（新檔名），之前的日子不動。
PROMPT_REV = 3
SETTING = (
    "masterpiece, high quality, solo, adult woman, succubus shopkeeper working in her shop, "
    "(indoors:1.3), (standing behind a wooden shop counter:1.4), counter in the foreground, "
    "hands resting on countertop, waist-up portrait, landscape composition, eye-level view, "
    "looking at viewer, entire head in frame"
)
BODY = (
    "small curved demon horns, small bat wings behind her, "
    "huge breasts, deep cleavage, revealing outfit, bare shoulders, low-cut neckline, exposed midriff"
)
FINISH = (
    "natural anatomy, mature facial features, detailed irises, natural-sized eyes, "
    "playful seductive smile, warm indoor lighting"
)
COMPOSITION = SETTING + ", " + BODY + ", " + FINISH   # 舊名字留著（測試、文件在用）
NEGATIVE = (
    "(outdoors:1.3), street, storefront, shop exterior, building exterior, sky, garden, "
    "sitting, chair, bench, stool, lying, "
    "low quality, blurry, bad anatomy, extra fingers, extra arms, duplicate person, "
    "multiple people, collage, panels, text, watermark, logo, cropped head, "
    "full body, child, teenager, young-looking, nude, naked, topless, nipples, "
    "see-through clothing, small breasts, flat chest, chibi, oversized eyes, "
    "cartoon eyes, googly eyes, simple face, dot eyes"
)
# (key, 店名, 衣服, 她背後的店內)
THEMES = [
    ('rustic','鄰家雜貨店','unbuttoned linen shirt tied under the bust, tiny indigo apron',
     'inside a rustic Japanese grocery store, wooden shelves of ceramic jars and produce behind her'),
    ('elegant','華麗香氛店','plunging plum halter dress, gold body chain jewelry',
     'inside a perfume boutique, glass shelves of amber perfume bottles behind her, velvet curtains'),
    ('tea','庭院茶屋','cream off-shoulder crop top, short sage apron',
     'inside a Japanese tea shop, shelves of tea canisters and bamboo baskets behind her, paper lanterns'),
    ('gothic','暮色古物店','black lace corset with deep neckline, choker',
     'inside a dim antique shop, shelves crowded with old clocks and curios behind her, candlelight'),
    ('wagashi','花見和菓子店','coral kimono slipping off the shoulders, loose collar',
     'inside a Japanese sweet shop, shelves of pastel sweet boxes behind her, cherry blossom decorations on the wall'),
]
FACES = ['angular face, defined cheekbones, narrow eyes','round face, soft cheeks, balanced facial proportions',
         'oval face, straight eyebrows, almond eyes','square face, strong jaw, thick eyebrows',
         'heart-shaped face, freckles, gently arched eyebrows','long face, prominent nose, deep-set eyes']
HAIRS = ['short black pixie haircut','long silver braid over one shoulder','curly auburn bob',
         'dark blue hair in a high ponytail','wavy blonde shoulder-length hair','straight chestnut blunt bob',
         'long black hair in a low bun','short wavy copper hair','dark brown braided updo','long ash-brown loose curls']
SKINS = ['fair skin','warm olive skin','deep brown skin','medium tan skin','light brown skin']
BUILDS = ['curvy hourglass figure','athletic curvy build','soft voluptuous figure','slim waist, wide hips','tall voluptuous build']
NAMES = ['凜','晴子','真琴','紗月','美咲','椿','玲奈','千尋','香澄','沙羅','葵','澪','文香','詩織','杏奈']

def usable_models(models, bad=()):
    # animij v10 uses Anima rather than this project's SDXL checkpoint workflow.
    return sorted({m for m in models if m and m not in bad and 'animij_v10' not in m.lower()})

def build_order(day, models, previous='', theme_idx=None, seed=None):
    if not models:
        raise ValueError('沒有可用的 ComfyUI checkpoint')
    seed = seed or int.from_bytes(hashlib.sha256(f'shop-banner-v1:{day}'.encode()).digest()[:4], 'big') % 2147483646 + 1
    rng = random.Random(seed)
    choices = [m for m in sorted(set(models)) if m != previous] or sorted(set(models))
    theme, place, outfit, interior = THEMES[(day if theme_idx is None else theme_idx) % len(THEMES)]
    # Separate strides prevent the same five women simply wearing new clothes.
    identity = ', '.join([f'adult woman age {rng.randint(26, 44)}',FACES[day % len(FACES)],
                          HAIRS[day % len(HAIRS)],SKINS[(day // 2) % len(SKINS)],rng.choice(BUILDS)])
    ckpt = rng.choice(choices)
    quality = 'score_9, score_8_up, score_7_up, ' if 'pony' in ckpt.lower() else ''
    return dict(kind='girl_image',scene_kind='shop_banner',shop_day=day,rev=PROMPT_REV,raw_prompt=True,
                prompt=', '.join([quality+SETTING,identity,BODY,outfit,interior,FINISH]),negative=NEGATIVE,
                ckpt=ckpt,seed=seed,width=1216,height=832,cutout=False,flat_bg=False,
                ref='',pose_ref='',lock_identity=False,vary=False,rating='sfw',
                theme=theme,place=place,name=NAMES[day % len(NAMES)])

def init(conn):
    conn.execute('CREATE TABLE IF NOT EXISTS shop_banners (day INTEGER PRIMARY KEY, options TEXT NOT NULL)')

def rev_of(opts):
    return int((opts or {}).get('rev') or 1)

def key_for(day, rev=PROMPT_REV):
    return f'shop-banner:v{int(rev)}:{int(day)}'

def image_path(assets, day, rev=PROMPT_REV):
    # 第 1 版沒有 -r；之後每版一個檔名，換 prompt 當天重生時網址會變，手機不會拿到舊圖快取
    suffix = '' if int(rev) <= 1 else f'-r{int(rev)}'
    return Path(assets)/'shop'/f'day-{int(day)}{suffix}.png'

def _url(path):
    return f'/assets/shop/{path.name}'

def last_ready(conn, assets, before):
    init(conn)
    for day, raw in conn.execute('SELECT day, options FROM shop_banners WHERE day < ? ORDER BY day DESC LIMIT 90',(before,)):
        opts=json.loads(raw)
        p=image_path(assets,day,rev_of(opts))
        if p.is_file():
            return dict(day=day,url=_url(p),name=opts['name'],place=opts['place'],theme=opts['theme'])
    return None

def status(conn, assets, day):
    init(conn)
    row=conn.execute('SELECT options FROM shop_banners WHERE day=?',(day,)).fetchone()
    fallback=last_ready(conn,assets,day)
    if not row:
        return dict(day=day,status='idle',fallback=fallback)
    opts=json.loads(row[0])
    rev=rev_of(opts)
    if rev < PROMPT_REV:
        # 舊 prompt 的那天：當作還沒下單（POST 會換新 prompt 重生），舊圖先墊著
        old=image_path(assets,day,rev)
        if old.is_file():
            fallback=dict(day=day,url=_url(old),name=opts['name'],place=opts['place'],theme=opts['theme'])
        return dict(day=day,status='idle',fallback=fallback)
    result=dict(day=day,key=key_for(day,rev),name=opts['name'],place=opts['place'],theme=opts['theme'],
                checkpoint=opts['ckpt'],prompt=opts['prompt'],negative=opts['negative'],seed=opts['seed'],fallback=fallback)
    p=image_path(assets,day,rev)
    if p.is_file():
        return dict(result,status='done',url=_url(p))
    task=conn.execute('SELECT status,error FROM gen_tasks WHERE key=?',(key_for(day,rev),)).fetchone()
    # A deleted image or a pruned queue record can be rebuilt from saved options.
    state=task[0] if task and task[0] != 'done' else 'idle'
    return dict(result,status=state,error=task[1] if task else None)

def enqueue(conn, assets, day, models, base='', retry=False):
    init(conn)
    prior=conn.execute('SELECT options FROM shop_banners WHERE day < ? ORDER BY day DESC LIMIT 1',(day,)).fetchone()
    previous=json.loads(prior[0]).get('ckpt','') if prior else ''
    row=conn.execute('SELECT options FROM shop_banners WHERE day=?',(day,)).fetchone()
    if not row or rev_of(json.loads(row[0])) < PROMPT_REV:
        if not models:
            raise ValueError('沒有可用的 ComfyUI checkpoint')
        opts=build_order(day,models,previous)
        opts['comfy_url']=base
        conn.execute('INSERT INTO shop_banners(day,options) VALUES (?,?) '
                     'ON CONFLICT(day) DO UPDATE SET options=excluded.options',(day,json.dumps(opts,ensure_ascii=False)))
    opts=json.loads(conn.execute('SELECT options FROM shop_banners WHERE day=?',(day,)).fetchone()[0])
    current=status(conn,assets,day)
    if current['status'] in ('done','pending','running') or (current['status']=='error' and not retry):
        return current
    if retry:
        opts['comfy_url']=base
        if models and opts['ckpt'] not in models:
            opts['ckpt']=build_order(day,models,previous)['ckpt']
        conn.execute('UPDATE shop_banners SET options=? WHERE day=?',(json.dumps(opts,ensure_ascii=False),day))
    now=time.time()
    conn.execute("INSERT INTO gen_tasks(key,endpoint,model,messages,options,status,prio,created,updated) "
                 "VALUES (?,'comfy-img','','[]',?,'pending',0,?,?) "
                 "ON CONFLICT(key) DO UPDATE SET status='pending',result=NULL,error=NULL,options=excluded.options,updated=excluded.updated",
                 (key_for(day,rev_of(opts)),json.dumps(opts,ensure_ascii=False),now,now))
    return status(conn,assets,day)


# ---------- testword 試生（2026-12-02 使用者：在 testword 做一個試看看） ----------
# 不寫 shop_banners、不動當天店員圖；圖落在 assets/testword/。
def try_themes():
    return [dict(idx=i, theme=t, place=p, outfit=o, interior=x) for i, (t, p, o, x) in enumerate(THEMES)]

def build_try(models, theme_idx=None, seed=None, ckpt=''):
    """組一份跟每日店員同規格的 prompt；店面、seed、模型可指定，沒指定就隨機。"""
    seed = int(seed or 0) or random.randint(1, 2147483646)
    day = random.Random(seed).randint(0, 99999)   # 臉／髮／膚色跟著 seed 走
    if theme_idx is None or theme_idx == '' or int(theme_idx) < 0:
        theme_idx = None
    pool = [ckpt] if ckpt else list(models)
    opts = build_order(day, pool, '', None if theme_idx is None else int(theme_idx), seed)
    return dict(prompt=opts['prompt'], negative=opts['negative'], ckpt=opts['ckpt'], seed=seed,
                theme=opts['theme'], place=opts['place'], name=opts['name'], width=opts['width'], height=opts['height'])

def try_key():
    return 'shop-try:' + hashlib.sha256(f'{time.time()}:{random.random()}'.encode()).hexdigest()[:16]

def enqueue_try(conn, prompt, negative, ckpt, seed, base=''):
    key = try_key()
    opts = dict(kind='girl_image', scene_kind='shop_try', raw_prompt=True, prompt=prompt, negative=negative,
                ckpt=ckpt, seed=int(seed), width=1216, height=832, cutout=False, flat_bg=False,
                ref='', pose_ref='', lock_identity=False, vary=False, rating='sfw', comfy_url=base)
    now = time.time()
    conn.execute("INSERT INTO gen_tasks(key,endpoint,model,messages,options,status,prio,created,updated) "
                 "VALUES (?,'comfy-img','','[]',?,'pending',0,?,?)",
                 (key, json.dumps(opts, ensure_ascii=False), now, now))
    return key

def try_status(conn, key):
    if not str(key).startswith('shop-try:'):
        return None
    row = conn.execute('SELECT status,result,error FROM gen_tasks WHERE key=?', (key,)).fetchone()
    if not row:
        return None
    ahead = 0
    if row[0] == 'pending':
        ahead = conn.execute("SELECT count(*) FROM gen_tasks WHERE endpoint='comfy-img' AND status IN ('pending','running') "
                             "AND key<>? AND created <= (SELECT created FROM gen_tasks WHERE key=?)", (key, key)).fetchone()[0]
    return dict(key=key, status=row[0], url=row[1] if row[0] == 'done' else None, error=row[2], ahead=ahead)
