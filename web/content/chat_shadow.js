/* 聊天時放大的她（2026-11-19，使用者：按房間裡的黑影聊天時，把黑影放大、視角改成水平）。
   v3（使用者：乳型不對，套 droom 的）：人偶改用 droom 人偶，正面平視、黑影配色。
   v4（使用者：用 droom-chest-model 分支的新乳房，只換聊天）：載 droom/room_doll_chest.js（分支的 room_doll_full.js），
   胸型照 look.breast_shape（使用者確認的表，見 SHAPE_OF）、乳暈照 look.areola（small／medium／large／huge）。
   動作是 3D 人偶逐格算出來的：droom render 的 opts.deform 在畫之前照部位動零件——
     breathe：吸氣吐氣（胸廓由下往上抬、胸部往前往外、肩膀／手／頭跟著上去）、頭微歪；
     talk：短氣、頭歪＋點頭、空著的手從肩膀和手肘抬起來比劃。
   一組 16 格在 Web Worker 算（droom 一格要 0.1～0.4 秒），第一格到了就先顯示。
   顯示：聊天先出現黑影（立繪藏起來）；長按黑影的頭 → 換成半身立繪；長按立繪 → 回到黑影（v8）。做愛對話（主圖是做愛步驟圖）、脫衣對話、房間場面不畫，立繪照原本的位置。 */
(function () {
  'use strict';
  const DROOM_URL = new URL('../droom/room_doll_chest.js?v=40', (document.currentScript && document.currentScript.src) || location.href).href;
  const N = 16, NA_OF = { shirt: 26, outfit: 46, bra: 36, panties: 32, peak: 24, r_breast: 8, r_groin: 8, r_waist: 8, ang_akimbo: 20, ang_cross: 13, laugh_bend: 23, laugh_back: 23, fg_r0: 12, fg_r1: 12, fg_r2: 12, fg_w0: 12, fg_w1: 12, fg_w2: 12, fg_rx: 8, fg_wx: 8, col_d: 10, col_s: 12, col_q: 8, col_cb: 8, col_cg: 8, col_yb: 8, col_yg: 8, col_f: 8, col_x: 8 }, FPS = { breathe: 4, talk: 7 };
  const REACTS = ['r_breast', 'r_groin', 'r_waist'];   // 被摸的反應（2026-11-20 使用者：摸她時她會反抗、遮擋）
  // 2026-11-25 使用者（調戲不帶感）：反應改跟「態度」走（tease_attitude.js）——拒絕＝stranger（推開、遮住、掙扎）、無奈拒絕＝friend（輕推遮住）、
  //   無奈順從＝girlfriend（一手遮、嘆氣）、迎合＝wife（不遮、仰頭一顫）。動作名 r_breast_friend…；沒帶後綴的 r_breast 照人偶的關係帶（testword 用）
  const REACT_T = ['stranger', 'friend', 'girlfriend', 'wife'];
  for (const r of REACTS) for (const t of REACT_T) NA_OF[r + '_' + t] = NA_OF[r];
  /** r_breast／r_breast_friend → {zone, tier}（tier 空＝照人偶）；不是反應回 null。 */
  function reactOf(pose) { const m = /^r_(breast|groin|waist)(?:_(stranger|friend|girlfriend|wife))?$/.exec(String(pose || '')); return m ? { zone: m[1], tier: m[2] || '' } : null; }
  /** 這次要用的反應動作（RoomLookProvider 給 react；沒有就照關係帶）。 */
  function reactKey(zone, s) { const t = s && REACT_T.includes(s.react) ? s.react : (s && REACT_T.includes(s.tier) ? s.tier : 'stranger'); return 'r_' + zone + '_' + t; }
  /** 要先算的反應：現在的態度那三個先，再來這個關係階會用到的其他態度。 */
  function reactPoses(s) {
    const now = reactKey('x', s).slice(4), list = [now, ...((s && s.reacts) || []).filter((t) => t !== now && REACT_T.includes(t))];
    return { now: REACTS.map((r) => r + '_' + now), more: list.slice(1).flatMap((t) => REACTS.map((r) => r + '_' + t)) };
  }
  /** 脫衣動畫的節奏（使用者：太快、要有節奏）：每一格停多久（毫秒）——伸手慢、解扣子頓一拍、抽出來快、丟下去頓一拍。 */
  const BEAT = {
    shirt: (u) => (u < .12 ? 160 : u < .45 ? 130 : u < .62 ? 120 : u < .8 ? 95 : 150) + (Math.abs(u - .57) < .025 ? 380 : 0) + (Math.abs(u - .84) < .02 ? 300 : 0) + (Math.abs(u - .96) < .02 ? 600 : 0),   // 套過頭時卡一下；拿在手上、落地各頓一拍
    // 2026-11-29 上衣＋褲子／裙子（站著）：前 57% 脫上衣（照 shirt 的節奏），後面解褲頭、拉拉鍊、往下推、掉到腳邊（拉鍊拉完、落地各頓一拍）
    outfit: (u) => { if (u < .57) return BEAT.shirt(u / .57); const v = (u - .57) / .43; return (v < .3 ? 150 : v < .55 ? 135 : 115) + (Math.abs(v - .45) < .03 ? 320 : 0) + (Math.abs(v - .87) < .03 ? 550 : 0); },
    bra: (u) => (u < .28 ? 175 : u < .42 ? 160 : u < .6 ? 125 : u < .78 ? 70 : u < .86 ? 85 : 140) + (Math.abs(u - .37) < .015 ? 520 : 0) + (Math.abs(u - .8) < .015 ? 300 : 0) + (Math.abs(u - .93) < .015 ? 750 : 0),
    // 妻子摸陰唇時高潮（使用者）：揉快 4 格 → 3 格頭往後仰到底 → 抽搐（抽動 1 格快、停頓不規則，越來越弱）→ 慢慢放鬆
    peak: (u) => { const i = Math.round(u * 23); return i < 4 ? 110 : i < 7 ? 75 : i < 17 ? ((i - 7) % 2 === 0 ? 55 : [140, 200, 120, 180, 220][((i - 7) >> 1) % 5]) : 170; },
    panties: (u) => (u < .2 ? 165 : u < .32 ? 160 : u < .46 ? 125 : u < .7 ? 75 : u < .84 ? 85 : 140) + (Math.abs(u - .27) < .017 ? 480 : 0) + (Math.abs(u - .8) < .017 ? 300 : 0) + (Math.abs(u - .95) < .017 ? 700 : 0),
  };
  // 被摸的反應（2026-11-21 使用者：摸她沒動作——反應要算很久）：只算 8 格（縮手遮住 3 格、遮著掙扎 5 格），放下時把縮手那幾格倒著播
  const REACT_SEQ = [0, 1, 2, 3, 4, 5, 6, 7, 1, 0], REACT_MS = [60, 70, 90, 120, 120, 120, 120, 140, 110, 110];
  // 生氣說話（2026-11-21 使用者：生氣時說話會叉腰或雙手抱胸；叉腰身體抖一下、胸部晃一下；抱胸胸部在手臂上面）：
  //   進場那幾格播一次（叉腰：手到腰 4 格＋「哼」抖一下、乳房慢半拍晃 8 格；抱胸：手交叉到乳房下面 5 格），
  //   接著循環講話那 8 格；講完 1.2 秒手放下（進場的手部那幾格倒著播）
  // 開心笑（2026-11-21 使用者）：笑彎腰（抱胸、彎腰低頭，笑得一抖一抖）、摀嘴仰頭笑（一手遮嘴、頭往後仰）：進場 4 格 → 笑的循環 6 格 → 放下
  const ANGS = ['ang_akimbo', 'ang_cross', 'laugh_bend', 'laugh_back'];
  const EMO_OF = { angry: ['ang_akimbo', 'ang_akimbo'], happy: ['laugh_bend', 'laugh_back'] };   // 2026-11-24 使用者：生氣＝兩手用力插腰、身體頓一下（不再抽到抱胸）
  const ANGS_PLAY = ['ang_akimbo', 'laugh_bend', 'laugh_back'];   // 遊戲裡會播的（抱胸 ang_cross 留給 testword）
  const ANG = {
    ang_akimbo: { enter: 12, loop: [12, 19], exit: [3, 2, 1, 0], ms: (i) => (i < 4 ? 75 : i === 4 ? 60 : i < 12 ? 75 : 150) },
    ang_cross: { enter: 5, loop: [5, 12], exit: [4, 3, 2, 1, 0], ms: (i) => (i < 5 ? 85 : 155) },
    // 2026-11-22 使用者：笑用更多格（胸部的動作不順）——進場 5 格、循環 18 格（一圈笑三下，每格 55 毫秒）
    laugh_bend: { enter: 5, loop: [5, 22], exit: [4, 3, 2, 1, 0], ms: (i) => (i < 5 ? 70 : 55) },
    laugh_back: { enter: 5, loop: [5, 22], exit: [4, 3, 2, 1, 0], ms: (i) => (i < 5 ? 70 : 55) },
  };
  const beatCum = {};
  /** 播了 ms 毫秒，該是第幾格（超過最後一格回 n）。 */
  function beatFrame(kind, ms) {
    const n = NA_OF[kind];
    if (!beatCum[kind]) { let t = 0; beatCum[kind] = Array.from({ length: n }, (_, i) => (t += BEAT[kind](i / (n - 1)))); }
    const c = beatCum[kind]; for (let i = 0; i < n; i++) if (ms < c[i]) return i; return n;
  }
  // 脫衣動畫認哪幾片：胸罩＝內衣那層的布 1／2，或比基尼上面；內褲＝內衣那層的其他，或比基尼下面（worker 裡也用）
  // 手指插入：玩家手臂走的路（人偶座標 x, z）：A0 畫面右下外面 → M 褲頭右上方 → E 褲頭（伸進去的地方）→ L 最深。
  //   at(u)：M→A0 那段（露在外面的前臂）上的點，她抓前臂就抓這裡。worker 裡也用（deform 照零件找褲頭，畫手那層照衣著算）。
  function fgArmPts(cx, band, gz) {
    const Ez = band == null ? gz + 4.2 : band, E = [cx + .7, Ez], M = [cx + 5.5, Ez + 2.2], A0 = [cx + 30, gz - 20], L = [cx + .25, gz - .9];
    return { cx, gz, band, E, M, A0, L, at: (u) => [M[0] + (A0[0] - M[0]) * u, M[1] + (A0[1] - M[1]) * u], wr: (v) => [M[0] + (E[0] - M[0]) * v, M[1] + (E[1] - M[1]) * v] };   // wr(v)：手腕那一節（褲頭上面，M→E）
  }
  function fgArm(sh, C) {
    const L = sh._legs || [], hip = (e) => e[4] ? e[0][0] + e[4][0] : e[0][0];
    const cx = L.length >= 2 ? (hip(L[0]) + hip(L[1])) / 2 : .9;
    const top = (f) => { let z = null; for (const p of sh.prims) if (f(p)) { const x = p.bc[0] + p.off[0], q = p.bc[2] + p.off[2]; if (Math.abs(x - cx) < 3.5 && (z == null || q > z)) z = q; } return z; };
    let band = top((p) => p.cloth && (p.garm === 'bot' || p.bik === 'bot'));
    if (band == null) band = top((p) => p.cloth && p.under && p.pk);
    return fgArmPts(cx, band, C + 1.4);
  }
  function braPiece(p) { return !!p.cloth && ((p.under && (p.cloth === 1 || p.cloth === 2)) || p.bik === 'top'); }
  function pantyPiece(p) { return !!p.cloth && ((p.under && p.cloth !== 1 && p.cloth !== 2) || p.bik === 'bot'); }
  const ANIMS = ['shirt', 'bra', 'panties'];   // 脫衣動畫：undress.stage 0→1 脫 T 恤、1→2 脫胸罩、2→3 脫內褲
  const nOf = (pose) => NA_OF[pose] || N;
  const SCALE = 3, CV = {   // 2026-11-29 使用者看過 2×／3×／4× 對照選 3×：真正算 3 倍像素（站姿 252×402），畫面上顯示大小不變（CSS 照高度縮放）
    w: 84, h: 134, ax: 42, ay: 131, tMax: 40, tMin: -45 };   // 手抬起來也在框內；腳底固定在 ay
  // 坐著（美人魚坐姿，脫衣時）：腿往右收比較寬、人比較矮 → 自己的畫布（顯示時一樣撐滿高度＝坐著的她看起來比較大）
  const CV_SIT = { w: 116, h: 100, ax: 56, ay: 94, tMax: 70, tMin: -70 };   // 上面留空間給脫 T 恤時舉到頭上的手
  const CV_SIT_LOW = { w: 116, h: 76, ax: 56, ay: 72, tMax: 70, tMin: -70 };   // 一般聊天坐著（妻子摸自己）：手不會舉過頭 → 上面不留空，人顯示得比較大
  const cvOf = (doll) => (doll && doll._body === 'mermaid' ? (doll._mode ? CV_SIT_LOW : CV_SIT) : CV);

  // look.breast_shape → 模型乳型（照 droom-chest-model 備忘錄 MEMO-2026-11-18、使用者確認的表）；外擴（2026-11-21 使用者：另一個維度 look.breast_splay，見 dollOf；舊存檔的乳型「外擴型」也照這樣）＝自然圓潤＋從根部慢慢往外彎（room_doll_chest.js splay:'wide'：越往前、越下面越往外，乳暈、下乳明顯往外），不用模型裡取消的八字 shape wide
  const SHAPE_OF = [[/母乳|沉重/, { shape: 'heavy' }], [/木瓜/, { shape: 'pendulous' }], [/鐘/, { shape: 'bell' }], [/水滴/, { shape: 'teardrop' }],
    [/深溝|極密/, { shape: 'round', gap: 'close' }], [/外擴/, { shape: 'round', splay: 'wide' }], [/半球/, { shape: 'round', braSupport: true }], [/挺俏|上挺/, { shape: 'perky' }],
    [/饅頭/, { shape: 'dome' }], [/平坦|微隆/, { shape: 'flat' }]];
  function shapeOf(t) { t = String(t || ''); for (const [re, v] of SHAPE_OF) if (re.test(t)) return v; return { shape: 'round' }; }
  function areolaOf(t) {
    t = String(t || '');
    if (/佔滿|誇張/.test(t)) return 'huge';
    if (/偏大|寬廣|大乳暈|偏腫|深咖啡/.test(t)) return 'large';
    if (/小巧|偏小/.test(t)) return 'small';
    return 'medium';
  }

  // 2026-11-21 使用者：畫她衣櫃裡的衣服——身上那套的文字 → 衣服零件（room_doll_chest.js 的 doll.wear）。
  //   top：tee T 恤／crop 短版／over 寬鬆 oversize／cami 細肩帶／long 長袖／shirt 襯衫；bottom：short 短裙／long 長裙／pencil 窄裙／pleat 百褶裙／pants 長褲／shorts 短褲；dress：洋裝（上衣到腰接裙子）。
  //   情趣裝、睡衣的特殊件（絲襪、吊襪帶、馬甲、睡袍、圍裙、旗袍、薄紗）還沒做，先用最接近的。認不出來＝白 T。
  const T = (top, bottom, dress) => ({ top, bottom: bottom || null, dress: !!dress });
  const X = (o) => ({ bottom: null, dress: false, ...o, dress: !!o.dress, noBra: o.noBra instanceof RegExp ? 'test' : !!o.noBra, noPants: o.noPants instanceof RegExp ? 'test' : !!o.noPants, _re: o });
  const WEAR_OF = [
    [/白色 ?T ?恤配胸罩/, { ...T('tee'), white: 1 }],   // 2026-11-26 一開始那套（BASE_OUTFIT）：白色圓領 T（tee2＋白色）
    [/簡約日系/, T('tee', 'long')], [/甜美洋裝/, T('tee', 'short', 1)], [/街頭 ?oversize/i, T('over', 'shorts')], [/知性 ?OL|成熟知性套裝/i, T('shirt', 'pencil')],
    [/清新文青|古著復古/, T('shirt', 'long')], [/性感俐落|小露性感/, T('cami', 'short')], [/森林系/, T('tee', 'long', 1)], [/甜辣風|Y2K/i, T('crop', 'short')],
    [/JK|制服/i, T('shirt', 'pleat')], [/運動辣妹/, T('crop', 'shorts')], [/優雅名媛/, T('cami', 'long', 1)], [/暗黑哥德/, T('long', 'long', 1)],
    [/清純鄰家/, T('tee', 'short')], [/韓系慵懶/, T('over', 'pants')], [/洛麗塔|可愛甜美/, T('tee', 'pleat', 1)], [/極簡冷淡/, T('tee', 'pants')],
    [/健康陽光/, T('cami', 'shorts')], [/輕熟女/, T('shirt', 'short')],
    // 睡衣
    [/睡衣套裝|格紋睡衣/, T('long', 'pants')], [/男友襯衫/, T('shirt')], [/吊帶短褲睡衣/, T('cami', 'shorts')], [/睡裙/, T('long', 'long', 1)], [/背心配睡褲/, T('crop', 'pants')],
    // 情趣裝（特殊件還沒做）
    // 情趣裝（第二階段：絲襪、吊襪帶、馬甲、睡袍、圍裙、旗袍、薄紗）；noBra／noPants＝真空（不穿胸罩／內褲）
    [/胸罩配吊襪帶/, X({ top: null, extras: ['garter', 'stockings'] })], [/情趣連身衣/, X({ top: 'teddy', noBra: 1 })], [/半透明白襯衫|不扣鈕/, X({ top: 'openShirt', fab: 7, noBra: 1 })],
    [/束腰/, X({ top: 'corset', noBra: 1 })], [/睡袍/, X({ top: 'robe', noBra: /真空/, noPants: /真空/ })], [/圍裙/, X({ top: null, extras: ['apron', 'collar', 'ears'], noBra: 1 })],
    [/濕身白 ?T/, X({ top: 'tee', fab: 7, noBra: 1 })], [/馬甲/, X({ top: 'corsetFull', extras: ['stockings', 'garter'], noBra: 1 })], [/旗袍/, X({ top: 'qipao', bottom: 'qipao', dress: 1 })],
    [/薄紗|只遮重點/, X({ top: 'cami', bottom: 'long', dress: 1, fab: 7, botFab: 7 })],
    [/三角比基尼|比基尼/, X({ top: 'bikini', bottom: 'bikini', noBra: 1, noPants: 1 })],   // 2026-11-22 使用者：情趣內衣——小三角比基尼擋住乳頭＋綁帶三角褲（黑色）
    // 自己取的名字：關鍵字
    [/白色 ?T ?恤|白 ?T ?恤|白T/, { ...T('tee'), white: 1 }],
    [/洋裝|連身裙/, T('tee', 'short', 1)], [/長裙/, T('tee', 'long')], [/百褶/, T('shirt', 'pleat')], [/窄裙|鉛筆裙|套裝/, T('shirt', 'pencil')], [/短裙|裙/, T('tee', 'short')],
    [/短褲|熱褲/, T('tee', 'shorts')], [/褲/, T('tee', 'pants')], [/襯衫/, T('shirt')], [/細肩帶|吊帶|背心/, T('cami')], [/外套|夾克|開襟|風衣/, { ...T('over'), zip: 1 }], [/帽 ?T|衛衣|oversize/i, T('over')], [/長袖/, T('long')],
  ];
  /** 身上那套的文字 → doll.wear（null＝沒有外衣，只剩內衣）；認不出來回 undefined（照舊白 T）。 */
  function wearOf(text) {
    const t = String(text || '');
    if (!t) return undefined;
    for (const [re, w] of WEAR_OF) if (re.test(t)) {
      if (!w) return null;
      const o = { top: w.top, bottom: w.bottom, dress: w.dress };
      for (const k of ['fab', 'botFab', 'extras', 'white', 'zip']) if (w[k] != null) o[k] = w[k];
      for (const k of ['noBra', 'noPants']) if (w[k]) o[k] = w[k] === 'test' ? w._re[k].test(t) : true;   // 正規式：文字裡有才算（例：睡袍「真空」）
      // 2026-11-29 外套（拉鍊、往後脫）：名字裡有外套／夾克的，上衣一律當外套（「外套配長褲」先被「褲」那條比對到也一樣）
      if (/外套|夾克|開襟|風衣/.test(t) && o.top && !['shirt', 'openShirt', 'robe', 'bikini', 'teddy', 'corset', 'corsetFull', 'qipao'].includes(o.top) && !o.dress) { o.top = 'over'; o.zip = 1; }
      return o;
    }
    return undefined;
  }

  /** 第 f 格的動作量（worker 裡也用，不能用外面的變數）。pose：breathe／talk／脫衣動畫 shirt／bra／panties；sit＝坐著（不比劃）。 */
  function motion(pose, f, n, sit, mode, tier) {
    const ph = 2 * Math.PI * f / n;
    // 2026-11-22 使用者：手伸進褲子時她的反應（循環）。r＝抗拒、w＝迎合；0 普通、1 有感、2 高潮。
    //   bend＋往前彎、nod＋低頭／－仰頭、turn 搖頭；drop 腿軟（整個上半身往下、膝蓋彎）、open 大腿打開、squirt 噴水（畫在手那一層）
    // 2026-11-22 使用者：被摸到噴水以後，手收回去她不會站著——腿軟、雙腿打開成 M 字，癱坐在地上。
    //   col_d 坐下去（一次，最後屁股著地彈一下）、col_s 癱坐著（循環：喘、一抖一抖）。dropFrac＝往下沉到屁股著地的比例（deform 照身形換算）
    // 2026-11-22 使用者（第二版）：忽然沒力、狠狠地坐下去——「碰！」屁股撞地（彈一下），撞地那一下噴水；
    //   一邊噴身體一邊抖（col_q），之後癱坐（col_s）；頭一直往上仰。
    // 2026-11-25 使用者（§13.0 第 6 項）：癱坐在地上繼續被玩弄——
    //   col_cb／col_cg：被摸胸／下面，一隻手遮過去、低頭別過臉（下面那個膝蓋往內收一點）（拒絕、無奈拒絕）
    //   col_yb／col_yg：不遮，往後仰、身體一顫（無奈順從、迎合）
    //   col_f：坐著被手指插入（循環：腰一頂一頂、頭往後仰、腿張開）；col_x：失神抽動（循環：一抽一抽、頭往後甩）
    //   都是癱坐（fg.kind 'cs'：手撐地、腿 M 字）；遮的那隻手用 fg.cover／fg.cw
    if (pose === 'col_cb' || pose === 'col_cg' || pose === 'col_yb' || pose === 'col_yg') {
      const u = f / (n - 1), sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
      const w = sm(u / .45), shake = u > .45 ? Math.sin((u - .45) * 30) : 0, groin = pose.endsWith('g');
      if (pose[4] === 'c') {
        return { ph, br: .3, tilt: 6 - 4 * w, nod: -28 + (groin ? 26 : 22) * w, turn: -4 - 22 * w + 4 * shake * w, gest: 0, bend: -28 + (groin ? 14 : 10) * w, jolt: 0,
          fg: { kind: 'cs', ph, drop: 0, dropFrac: 1, open: 2.6 - (groin ? .9 : .2) * w, squirt: false, cover: groin ? 'groin' : 'breast', cw: w } };
      }
      const J = [0, .9, -.4, .5, -.2, .25, -.1, 0][f] || 0;
      return { ph, br: .3 + .2 * w, tilt: 6 + 2 * J, nod: -28 - 10 * w - 6 * J, turn: -4, gest: 0, bend: -28 - 5 * w - 2 * J, jolt: 0,
        fg: { kind: 'cs', ph, drop: 0, dropFrac: 1, open: 2.6 + (groin ? .1 : 0) * w, squirt: false } };
    }
    if (pose === 'col_f' || pose === 'col_x') {
      if (pose === 'col_f') {
        const q = Math.sin(ph), q2 = Math.sin(2 * ph);
        return { ph, br: .3 + .2 * q2, tilt: 6 + 3 * q, nod: -30 - 11 * Math.max(0, q2), turn: -4 + 5 * q, gest: 0, bend: -28 - 4 * Math.max(0, q2), jolt: 0,
          fg: { kind: 'cs', ph, drop: 0, dropFrac: 1, open: 2.5 + .12 * q2, squirt: false } };
      }
      const J = [1, -.6, .8, -.3, .6, -.7, .4, -.2][f % 8];
      return { ph, br: .25, tilt: 7 + 5 * J, nod: -36 - 10 * J, turn: -4 + 6 * J, gest: 0, bend: -29 - 2 * J, jolt: 0,
        fg: { kind: 'cs', ph, drop: 0, dropFrac: 1, open: 2.5 + .1 * J, squirt: false } };
    }
    if (pose === 'col_d' || pose === 'col_s' || pose === 'col_q') {
      if (pose === 'col_d') {
        const E = [0, .04, .3, .78, 1.1, .94, 1.03, .99, 1, 1][Math.min(9, f)], J = [0, 0, 0, 0, .45, -.25, .15, -.06, 0, 0][Math.min(9, f)];   // 第 4 格屁股撞地
        return { ph, br: .25, tilt: 6 * E, nod: -8 - 24 * Math.min(1, E) - 10 * Math.max(0, J), turn: -4 * E, gest: 0, bend: -28 * Math.min(1, E), jolt: 0,   // 2026-11-24 使用者：身體往後靠、頭往上仰
          fg: { kind: 'cd', ph, drop: 0, dropFrac: E, open: .5 + 2.1 * Math.min(1, E), squirt: false } };
      }
      if (pose === 'col_q') {   // 一邊噴一邊抖：身體一抽一抽、腿跟著顫、頭往上仰
        const J = [.55, -.45, .5, -.4, .55, -.35, .45, -.5][f % 8];   // 抖的幅度放在頭、背、腿（身體往上抽太大，上衣和褲頭中間會裂開）
        return { ph, br: .25, tilt: 6 + 4 * J, nod: -32 - 8 * J, turn: -4 + 5 * J, gest: 0, bend: -28 - 2 * J, jolt: 0,   // 抖在頭、肩、腿（不用 jolt、不加 bend、不另外沉：上半身一動，腿張開時褲頭和褲管會分開）
          fg: { kind: 'cq', ph, drop: 0, dropFrac: 1, open: 2.45 + .15 * J, squirt: false } };   // 腿不要比癱坐張更開（褲子胯下那條縫會裂開）
      }
      const s3 = Math.sin(3 * ph);   // 癱坐：喘、偶爾抖一下，頭還是往上仰
      return { ph, br: .25 + .1 * Math.sin(2 * ph), tilt: 6 + 1.5 * s3,   // 呼吸起伏放小（腿張開時上半身抬太多，褲頭和褲管會分開）
        nod: -28 + 3 * Math.sin(ph), turn: -4, gest: 0, bend: -28, jolt: 0,
        fg: { kind: 'cs', ph, drop: 0, dropFrac: 1, open: 2.6 + .05 * Math.sin(2 * ph), squirt: false } };
    }
    if (pose.slice(0, 3) === 'fg_') {
      const k = pose.slice(3), s2 = Math.sin(2 * ph), s4 = Math.sin(4 * ph);
      const Q = {
        r0: { bend: 9, nod: 6, turn: 22 * s2, tilt: 0, drop: 0, open: 0, jolt: 0 },                                     // 抗拒：微微前傾、搖頭
        r1: { bend: 20, nod: 24, turn: 14 * s2, tilt: 3, drop: 0, open: 0, jolt: 0 },                                   // 有感：低頭搖頭、往前彎
        r2: { bend: 12, nod: 16, turn: -16 + 4 * s2, tilt: 7, drop: 2.8 + .35 * s2, open: 1, jolt: .14 * s4, squirt: 1 }, // 非常有感：腿軟彎、大腿打開、噴水
        w0: { bend: 0, nod: -5, turn: 9, tilt: -4, drop: 0, open: .45, jolt: 0 },                                       // 迎合：腿微微打開
        w1: { bend: -6, nod: -22, turn: 6, tilt: -5, drop: 0, open: .55, jolt: .16 * Math.sin(3 * ph) },                // 有感：仰頭、身體抖
        w2: { bend: -8, nod: -26, turn: 4 * Math.sin(ph), tilt: -6, drop: 1.9 + .3 * s2, open: 1.25, jolt: .2 * s4, squirt: 1 },   // 高潮：腿軟、揉奶、大腿打開、噴水
        // 噴水時的痙攣（2026-11-22 使用者：噴水要搭配身體痙攣）：一抽一抽（越來越小）——腰往前頂、頭往後甩、腿一軟一挺
        rx: (() => { const J = [0, 1, -.5, .85, -.35, .6, -.2, .25][f % 8] || 0; return { bend: 12 + 10 * J, nod: 16 - 16 * J, turn: -16, tilt: 7, drop: 2.8 - 1.3 * J, open: 1.1, jolt: J }; })(),
        wx: (() => { const J = [0, 1, -.5, .85, -.35, .6, -.2, .25][f % 8] || 0; return { bend: -8 - 9 * J, nod: -26 - 10 * J, turn: 4, tilt: -6, drop: 1.9 - 1.1 * J, open: 1.35, jolt: J }; })(),
      }[k] || { bend: 0, nod: 0, turn: 0, tilt: 0, drop: 0, open: 0, jolt: 0 };
      return { ph, br: .5 + .2 * s2, tilt: Q.tilt, nod: Q.nod, turn: Q.turn, gest: 0, bend: Q.bend, jolt: Q.jolt, fg: { kind: k, ph, drop: Q.drop, open: Q.open, squirt: !!Q.squirt } };
    }
    if (pose === 'laugh_bend' || pose === 'laugh_back') {
      // 笑：bend＝上半身從腰往前彎（度，負＝往後仰）；jolt 一抖一抖（笑的時候肩膀一上一下）
      // 2026-11-22 使用者：用更多格、胸部要順——進場 5 格（wa 慢慢到位）＋循環 18 格（一圈笑三下）：
      //   身體一上一下是平滑的波（hop），乳房像軟彈簧慢半拍跟著晃（bounce，相位落後），一圈剛好接回開頭，不會一格一格跳
      const sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }, E = 5, LOOP = 18;
      const wa = sm(f / (E - 1)), inL = f >= E, ph3 = inL ? 2 * Math.PI * 3 * (f - E) / LOOP : 0;
      const hop = inL ? .32 * Math.sin(ph3) : 0;
      const bounce = inL ? -.85 * Math.sin(ph3 - 1.15) : 0, wave = inL ? -.85 * Math.sin(ph3 - 2.2) : 0;   // wave：上胸波浪（再慢一點）
      const sh2 = inL ? Math.sin(ph3 + .6) : 0;   // 肩膀、頭跟著一下一下（比身體早一點）
      if (pose === 'laugh_bend') return { ph: 0, br: .5 + .2 * sh2, tilt: 3 * wa + 2 * Math.sin(ph3 / 3), nod: 14 * wa + 3 * sh2, turn: 0, gest: 0,
        ang: { kind: 'cross', w: wa, bounce, wave, laugh: true }, bend: 24 * wa + 2.5 * sh2, jolt: hop };
      return { ph: 0, br: .5 + .2 * sh2, tilt: 5 * wa + 2 * Math.sin(ph3 / 3), nod: -18 * wa - 3 * sh2, turn: 6 * wa, gest: 0,
        ang: { kind: 'mouth', w: wa, bounce, wave, back: true }, bend: -10 * wa - 1.5 * sh2 * wa, jolt: hop };   // 2026-11-23 仰頭笑多往後仰一點
    }
    if (pose === 'ang_akimbo' || pose === 'ang_cross') {
      // 生氣說話：叉腰（f0–3 左手也叉到腰上、f4「哼」身體往上一抖、f5 落下，乳房慢半拍上下晃、越晃越小；f12–19 叉腰講話循環）
      //   抱胸（f0–4 兩手交叉到乳房下面、把乳房托起來壓在手臂上；f5–12 抱胸講話循環，頭轉開、下巴微抬）
      const sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }, ak = pose === 'ang_akimbo';
      let wa, jolt = 0, bounce = 0, wave = 0, tilt, nod, turn, br;
      if (ak) {
        wa = sm(f / 2.5);   // 用力：兩手 2.5 格內插到腰上
        jolt = f === 3 ? 1.15 : f === 4 ? -.4 : 0;   // 插到位的那一下身體往上頓一下、落下
        const BT = [0, 0, 0, -1.1, 1, -.65, .42, -.26, .15, -.08, 0, 0]; bounce = BT[f] || 0; wave = BT[f - 1] || 0;   // 乳房相對身體的上下（身體往上它晚到＝往下）
        if (f < 12) { tilt = -2 * wa; nod = 4 * wa - (f === 3 ? 4 : 0); turn = -10 * wa; br = f >= 4 && f < 8 ? .8 : .3; }
        else { const q = 2 * Math.PI * (f - 12) / 8; tilt = -2 + 2.5 * Math.sin(q); nod = 4 + 3 * Math.max(0, Math.sin(2 * q)); turn = -10 + 3 * Math.sin(q); br = .45 + .25 * Math.sin(2 * q); }
      } else {
        wa = sm(f / 4);
        if (f < 5) { tilt = 3 * wa; nod = -5 * wa; turn = -16 * wa; br = .3; }
        else { const q = 2 * Math.PI * (f - 5) / 8; tilt = 3 + 2 * Math.sin(q); nod = -5 + 3 * Math.max(0, Math.sin(2 * q)); turn = -16 + 4 * Math.sin(q); br = .35 + .2 * Math.sin(2 * q); }
      }
      return { ph: 0, br, tilt, nod, turn, gest: 0, ang: { kind: ak ? 'akimbo' : 'cross', w: wa, bounce, wave }, jolt };
    }
    const RI = reactOf(pose);
    if (RI) {
      // 被摸的反應（使用者：陌生生氣、朋友生氣、女友無奈嫌煩、妻子喜歡調情；摸的時候會反抗、遮擋）：
      //   陌生／朋友：轉頭、低頭，手先推開再遮住被摸的地方，遮著的時候掙扎（頭小幅甩）；陌生多一下驚跳
      //   女友：一隻手遮、頭轉一點點、低頭嘆一口氣；妻子：不遮，頭往後仰、身體一顫、手摀嘴
      const u = f / (n - 1) * .72, sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };   // 只算到遮著掙扎完（放下＝倒著播）
      const w = u < .22 ? sm(u / .22) : u < .72 ? 1 : 1 - sm((u - .72) / .28);
      const base = mode ? motion('breathe', 0, 16, sit, mode) : { ph: 0, br: .2, tilt: 0, nod: 0, turn: 0, gest: 0 };
      const T = RI.tier || tier || 'stranger', shake = u > .22 && u < .72 ? Math.sin((u - .22) * 38) : 0;
      const D = { stranger: [-38, 6, -5, .35, 4], friend: [-30, 9, -4, .3, 2.5], girlfriend: [-14, 11, 4, .8, 0], wife: [12, -15, 7, .6, 0] }[T] || [-30, 8, -4, .3, 2];
      const bump = (c, r) => Math.max(0, 1 - Math.abs(u - c) / r);
      const jolt = T === 'wife' ? .45 * bump(.3, .09) : T === 'stranger' ? .3 * bump(.1, .1) : 0;
      return { ph: base.ph, br: base.br + D[3] * w, tilt: base.tilt + D[2] * w, nod: base.nod + D[1] * w,
        turn: Math.max(-62, Math.min(62, (base.turn || 0) + (D[0] + D[4] * shake) * w)), gest: 0, mode: mode || null,
        react: { zone: RI.zone, u, w, tier: T }, jolt };
    }
    if (mode && (pose === 'breathe' || pose === 'talk' || pose === 'peak')) {   // 脫光後的動作：手照 mode 擺（deform），這裡只給頭和呼吸
      const talk = pose === 'talk', b = talk ? .65 * (.5 - .5 * Math.cos(2 * ph)) : .5 - .5 * Math.cos(ph);
      const tn = talk ? 3 * Math.max(0, Math.sin(2 * ph)) : 0;
      if (mode === 'cover') return { ph, br: b, tilt: -3 + 1.5 * Math.sin(ph), nod: 9 + tn, turn: -52, gest: 0, mode };   // 側臉看旁邊、微低頭（害羞）
      if (pose === 'peak') {   // 高潮：揉快 → 3 格仰頭 → 抽搐（身體、頭各抽一下＝一格）→ 慢慢回來
        const i = Math.round(f * 23 / (n - 1)), smo = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
        const k = i < 4 ? 0 : i < 7 ? (i - 3) / 3 : i < 17 ? 1 : 1 - smo((i - 16) / 7);
        const tw = i >= 7 && i < 17 && (i - 7) % 2 === 0 ? 1 - (i - 7) / 14 : 0;   // 抽動的那一格（越抽越弱）
        const sgn = ((i - 7) >> 1) % 2 ? -1 : 1;
        return { ph: ph * 2, br: .3 + .7 * k, tilt: 3 * Math.sin(ph) + 4 * k + 7 * tw * sgn, nod: -15 - 30 * k - 9 * tw, turn: 4 * tw * sgn, gest: 0, mode, peak: k, jolt: tw };
      }
      if (mode === 'fondle') return { ph, br: b, tilt: 5 * Math.sin(ph), nod: -7 - tn, turn: 0, gest: 0, mode };   // 頭微微往後仰
      return { ph, br: b, tilt: 3 * Math.sin(ph), nod: -15 - tn, turn: 0, gest: 0, mode };   // touch：抬頭
    }
    const breath = (q) => { q = ((q % 1) + 1) % 1; return q < .4 ? .5 - .5 * Math.cos(Math.PI * q / .4) : .5 + .5 * Math.cos(Math.PI * (q - .4) / .6); };
    if (pose === 'outfit') {   // 上衣＋下身：前段脫上衣（u .57 以前）、後段脫褲子（anim.pants 0～1；害羞地轉開臉）
      const u = f / (n - 1), sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }, up = Math.max(0, (u - .57) / .43), shy = up > 0 ? sm(up / .2) * (1 - sm((up - .9) / .1)) : 0;
      return { ph, br: .4 * breath(f / n), tilt: -3 * shy, nod: 8 * shy, turn: -22 * shy, gest: 0, anim: { kind: 'shirt', u: Math.min(1, u / .57), pants: up } };
    }
    if (pose === 'shirt' || pose === 'bra' || pose === 'panties') {
      // 脫胸罩／內褲：害羞，頭轉向一邊、微微低下（伸手時慢慢轉過去，脫完才慢慢轉回來）
      const u = f / (n - 1), sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }, shy = pose === 'shirt' ? 0 : sm((u - .04) / .24) * (1 - sm((u - .9) / .1));
      return { ph, br: .4 * breath(f / n), tilt: -4 * shy, nod: 9 * shy, turn: -32 * shy, gest: 0, anim: { kind: pose, u } };
    }
    if (pose === 'talk') return { ph, br: .65 * breath(2 * f / n),
      tilt: 3.2 * Math.sin(ph) + 1.2 * Math.sin(3 * ph + .5),
      nod: 4.5 * Math.max(0, Math.sin(2 * ph)) ** 1.5 - 1.2 * Math.sin(3 * ph + 1),
      gest: sit ? 0 : .5 - .5 * Math.cos(ph) };
    return { ph, br: breath(f / n), tilt: 1.6 * Math.sin(ph + .6), nod: 0, gest: 0 };
  }

  /** 照部位動零件（droom render 的 opts.deform）。H：droom 的矩陣小工具＋primDist。
   *  身體零件照部位動；衣服零件跟著離它最近的身體零件一起動；袖子跟上臂／前臂。
   *  m.anim＝脫衣動畫 {kind: shirt|bra|panties, u: 0～1}：兩手擺到位、那件衣服移走（u＞.78 不見）、手再放回來。 */
  function deform(sh, P, H, m) {
    const { br, tilt, nod, gest, ph } = m, anim = m.anim || null, lift = br * (m.legAnim && !m.mode ? .95 : 1.6), hl = lift * .85;
    // 肩線／胯下高度從實際的肩關節推（坐著時整個人往下移了，不能用站著的 P.S／P.C）
    const shA = sh.prims.find(p => p.part === 'armL' && p.a && !p.cloth);
    const S = shA ? shA.a[2] + shA.off[2] + 3.4 : P.S, C = S - P.T, zW = S - .6 * P.T;
    const sm = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
    const nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const app = (X, q) => { const r = H.mulV(X.R, q); return [r[0] + X.t[0], r[1] + X.t[1], r[2] + X.t[2]]; };
    // 2026-11-23 像素手（使用者選草稿）：手臂末端原本的圓頭（hand 1）、插腰拳頭（hand 2）拿掉，最後 drawFrame 照手腕位置、前臂方向貼像素手
    //   handG＝每隻手用哪個手勢（flat 自然併攏／open 張開／grip 抓住／cup 托／fist 握拳）；姿勢裡有指定的照指定，手被拉走（IK）又沒指定的＝flat
    const handG = { armL: 'flat', armR: 'flat' }, handSet = {};
    for (const p of sh.prims) if (p.hand === 2) handG[p.part] = 'fist';
    sh.prims = sh.prims.filter(p => !p.hand);
    /** 把方向 u 轉到 v（只轉 w 那麼多）的旋轉矩陣。 */
    const rotTo = (u, v, w) => {
      u = nrm(u); v = nrm(v);
      let ax = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (Math.hypot(...ax) < 1e-6) ax = [1, 0, 0];
      ax = nrm(ax);
      const ang = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))) * w;
      const c = Math.cos(ang), sn = Math.sin(ang), t = 1 - c, [x, y, z] = ax;
      return [c + t * x * x, t * x * y - sn * z, t * x * z + sn * y, t * x * y + sn * z, c + t * y * y, t * y * z - sn * x, t * x * z - sn * y, t * y * z + sn * x, c + t * z * z];
    };
    const head = sh.prims.find(p => p.part === 'head'), o = head ? head.off : [0, 0, 0];
    const turn = m.turn || 0, rz = turn * Math.PI / 180, RZ = [Math.cos(rz), -Math.sin(rz), 0, Math.sin(rz), Math.cos(rz), 0, 0, 0, 1];   // 頭往旁邊轉（看別處）
    const headX = tilt || nod || turn ? H.about(H.mulR(RZ, H.mulR(H.rotY(tilt), H.rotX(-nod))), [o[0], o[1], S - 1 + o[2] + hl]) : null;
    // 兩隻手：肩、手肘、手腕（零件 a 點，從上往下排）；armX[side]＝{up, fore, upper}
    const LIFT = { armL: .9, armR: .5 };
    // 害羞遮下體：肩膀往前、往下沉一點（縮肩），手才搆得到胯下前面
    const rx = !anim && !m.mode && m.react && m.react.w > .02 ? m.react : null;   // 被摸的反應（脫光後的姿勢手已經在擺，只動頭）
    const kS = rx && rx.zone === 'groin' && rx.tier !== 'wife' ? rx.w : 0;   // 遮下體：縮肩手才搆得到
    const SHRUG = !anim && m.mode === 'cover' ? { armR: [-.4, 1.5, -3] } : kS ? Object.assign({ armR: [-.4 * kS, 1.5 * kS, -3 * kS] }, rx.tier === 'girlfriend' ? {} : { armL: [.4 * kS, 1.5 * kS, -3 * kS] }) : {};
    const armX = {};
    const lerp = (a, c, k) => a.map((v, i) => v + (c[i] - v) * k);
    const armPts = (part) => {
      // 2026-11-27 前臂多了肌肉的小段錐（同樣從手肘開始）：不能照零件順序抓——上臂＝第一段、前臂＝從手肘開始最長的那根、手腕＝前臂末端
      const all = sh.prims.filter(p => p.part === part && p.a && !p.cloth);
      if (all.length < 2) return null;
      const el = all[1].a, same = (q) => Math.abs(q[0] - el[0]) + Math.abs(q[1] - el[1]) + Math.abs(q[2] - el[2]) < 1e-3;
      const f1 = all.filter(p => p.ba && same(p.a)).sort((x, y) => (y.L2 || 0) - (x.L2 || 0))[0] || all[1];
      const arm = [all[0], f1, ...all.filter(p => p !== all[0] && p !== f1)];
      const lz = lift * LIFT[part], e = SHRUG[part] || [0, 0, 0], pt = (p) => [p.a[0] + p.off[0] + e[0], p.a[1] + p.off[1] + e[1], p.a[2] + p.off[2] + lz + e[2]];
      const end = f1.ba ? [f1.a[0] + f1.ba[0] + f1.off[0] + e[0], f1.a[1] + f1.ba[1] + f1.off[1] + e[1], f1.a[2] + f1.ba[2] + f1.off[2] + lz + e[2]] : null;
      const sp = pt(arm[0]), ep = pt(arm[1]), w0 = end || [ep[0], ep[1], ep[2] - 10];   // 手腕＝前臂圓錐的末端（手掌零件已經拿掉、改貼像素手）
      return { arm, sp, ep, w0 };
    };
    /** 兩節手臂 IK：手腕要到 T（到不了就伸直往那邊）；手肘往 pole 那邊彎。回傳 {up, fore, upper}。 */
    const ikArm = (part, T, pole, handDir) => {
      const A = armPts(part); if (!A) return null;
      const { arm, sp, ep, w0 } = A, sub = (a, c) => [a[0] - c[0], a[1] - c[1], a[2] - c[2]], len = (v) => Math.hypot(v[0], v[1], v[2]);
      const l1 = len(sub(ep, sp)), l2 = len(sub(w0, ep));
      const D = sub(T, sp), d = Math.max(Math.abs(l1 - l2) + .1, Math.min(l1 + l2 - .05, len(D))), dir = nrm(D);
      const Tc = [sp[0] + dir[0] * d, sp[1] + dir[1] * d, sp[2] + dir[2] * d];
      const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
      const pd = pole[0] * dir[0] + pole[1] * dir[1] + pole[2] * dir[2], n = nrm([pole[0] - dir[0] * pd, pole[1] - dir[1] * pd, pole[2] - dir[2] * pd]);
      const elbow = [sp[0] + dir[0] * a + n[0] * h, sp[1] + dir[1] * a + n[1] * h, sp[2] + dir[2] * a + n[2] * h];
      const up = H.about(rotTo(sub(ep, sp), sub(elbow, sp), 1), sp), w1 = app(up, w0);
      const fore = H.compose(H.about(rotTo(sub(w1, elbow), sub(Tc, elbow), 1), elbow), up);
      const X = { up, fore, upper: arm[0] };
      if (handDir) {   // 手掌另外轉（手腕以下的零件）：例如遮下體時手掌往下指、蓋住陰唇
        const f2 = sub(w0, ep), L2 = f2[0] * f2[0] + f2[1] * f2[1] + f2[2] * f2[2] || 1;
        const raw = (p) => [p.a ? p.a[0] + p.off[0] : 0, p.a ? p.a[1] + p.off[1] : 0, p.a ? p.a[2] + p.off[2] : 0];
        const e0 = raw(arm[1]);   // 手肘（還沒加呼吸、縮肩的位移）；前臂方向 f2 跟位移無關
        X.hand = new Set(sh.prims.filter(p => p.part === part && !p.cloth && p !== arm[0] && p !== arm[1]
          && ((p.bc[0] + p.off[0] - e0[0]) * f2[0] + (p.bc[1] + p.off[1] - e0[1]) * f2[1] + (p.bc[2] + p.off[2] - e0[2]) * f2[2]) / L2 > .95));
        const fdir = H.mulV(fore.R, f2);
        X.handX = H.compose(H.about(rotTo(fdir, handDir, 1), Tc), fore);
      }
      return X;
    };
    // 脫 T 恤（使用者：拉著衣角往上脫，衣服會被翻折，不是整件像紙板）：
    //   雙手抓住下襬往上拉，翻折線從下襬一路往上捲——翻折線以下的布照翻折線反射到上面、裡面朝外疊在還穿著的那截外面；
    //   翻折線到胸口時下襬已經被拉到頭頂附近（手舉起來），手搆不到的部分在手裡擠成一束；
    //   最後整件連領口一起從頭上拉掉（往上、往中間收），u＞.8 不見，手放回來。
    let shirtPlan = null;
    if (anim && anim.kind === 'shirt') {
      const u = anim.u, O = sh.prims.filter(p => p.cloth && !p.under && !p.sleeve && !p.shoe && p.garm !== 'bot');   // 下身（裙子、褲子）另外往下脫；高跟鞋不是上衣（2026-11-29 修：以前鞋子跟著 T 恤被拉過頭飛走）
      if (O.length) {
        const Q = O.map(p => [p.bc[0] + p.off[0], p.bc[1] + p.off[1], p.bc[2] + p.off[2]]);
        const hemZ = Math.min(...Q.map(q => q[2])), topZ = Math.max(...Q.map(q => q[2]));
        const headTop = Math.max(...sh.prims.filter(p => p.part === 'head' || p.mat === 1).map(p => p.bc[2] + p.off[2] + p.br * .6), topZ + 12);
        const NB = 24, zb = (z) => Math.max(0, Math.min(Math.round(topZ - hemZ), Math.round(z - hemZ)));
        const ring = [], R = [];
        Q.forEach((q) => { const k = zb(q[2]); (ring[k] = ring[k] || [0, 0, 0])[0] += q[0]; ring[k][1] += q[1]; ring[k][2]++; });
        for (let k = 0; k < ring.length; k++) if (ring[k]) ring[k] = [ring[k][0] / ring[k][2], ring[k][1] / ring[k][2]];
        const ctr = (z) => { let k = zb(z); for (let d = 0; d < ring.length; d++) { if (ring[k - d]) return ring[k - d]; if (ring[k + d]) return ring[k + d]; } return [0, 0]; };
        const polar = (q) => { const c = ctr(q[2]), dx = q[0] - c[0], dy = q[1] - c[1]; return [Math.atan2(dy, dx), Math.hypot(dx, dy)]; };
        const tb = (t) => ((Math.round((t + Math.PI) / (2 * Math.PI) * NB) % NB) + NB) % NB;
        Q.forEach((q) => { const [t, r] = polar(q), k = zb(q[2]), j = tb(t); R[k] = R[k] || []; R[k][j] = Math.max(R[k][j] || 0, r); });
        const Rat = (z, t) => { let k = zb(z); const j = tb(t); for (let d = 0; d < R.length; d++) { const a = R[k - d] && R[k - d][j], c = R[k + d] && R[k + d][j]; if (a || c) return Math.max(a || 0, c || 0); } return 8; };
        const frontY = (z) => ctr(z)[1] + Rat(z, Math.PI / 2);
        // 手：抓下襬的兩側前面；超過肩膀以後往頭頂中間收
        const A = { armL: armPts('armL'), armR: armPts('armR') };
        const reach = Math.min(...['armL', 'armR'].filter(k => A[k]).map(k => { const a = A[k]; return a.sp[2] + .92 * (Math.hypot(a.ep[0] - a.sp[0], a.ep[1] - a.sp[1], a.ep[2] - a.sp[2]) + Math.hypot(a.w0[0] - a.ep[0], a.w0[1] - a.ep[1], a.w0[2] - a.ep[2])); }));
        const zCap = Math.max(topZ + 4, Math.min(reach, headTop + 8));
        const grip = (sd, z) => {
          if (z <= topZ) return [sd * 6.5, frontY(z) + 2.2, z];
          const t = sm((z - topZ) / Math.max(1, zCap - topZ));
          return [sd * (6.5 - 3 * t), (frontY(topZ) + 2.2) * (1 - t) + (ctr(topZ)[1] + 1) * t, z];
        };
        // 2026-11-29 第二版（使用者：拉衣角往上對，拉到頭就錯——雙手在頭上交叉拉著；衣服反過來罩住頭和上半部；往上往右拉出、拿在手上、丟到地上）
        //   .12～.5 抓衣角往上翻到腋下 → .5～.66 舉到頭上交叉、反過來的衣服罩住頭 → .66～.78 往上往右拉出 →
        //   .78～.9 左手放下、右手拿著（衣服自然垂下）放到身側 → .9～.96 放手掉到右腳旁的地上攤開
        const add3 = (a, c) => [a[0] + c[0], a[1] + c[1], a[2] + c[2]];
        const CVTOP = m.cvTop;
        const mean3 = (L) => { const c = [0, 0, 0]; for (const q of L) for (let i = 0; i < 3; i++) c[i] += q[i] / L.length; return c; };
        const HP = sh.prims.filter(p => p.part === 'head' && !p.cloth && p.mat === 0), HQ = HP.map(p => [p.bc[0] + p.off[0], p.bc[1] + p.off[1], p.bc[2] + p.off[2]]);
        const hc = HQ.length ? mean3(HQ) : [0, ctr(topZ)[1], topZ + 9];
        const hR = HQ.length ? Math.max(4, Math.min(7.5, Math.max(...HP.map((p, i) => Math.hypot(HQ[i][0] - hc[0], HQ[i][1] - hc[1]) + p.br)))) : 5.5;
        const crownZ = HQ.length ? Math.max(...HP.map((p, i) => HQ[i][2] + p.br)) : topZ + 14;
        let floorZ = 1e9; for (const p of sh.prims) if (!p.cloth && p.mat === 0) floorZ = Math.min(floorZ, p.bc[2] + p.off[2] - p.br);
        const L = Math.max(4, topZ - hemZ), zFold = topZ - 3;
        const kGrab = sm(u / .12), kFold = sm((u - .12) / .38), kHead = sm((u - .5) / .16), kPull = sm((u - .66) / .12);
        const zf = hemZ + kFold * (zFold - hemZ), zh = Math.min(zCap, 2 * zf - hemZ), zh1 = Math.min(zCap, 2 * zFold - hemZ);
        const crossZ = Math.min(crownZ + 3.8, reach - .6, (CVTOP || 131) - 3.5);   // 手臂（聊天人偶縮短過）搆得到的最高處
        const cross = (sd) => [-sd * 3.2, hc[1] + hR * .9 + 1.5, crossZ];   // 頭上交叉：左手到右邊、右手到左邊，在額頭前面（2026-11-29：疊在罩住頭的衣服外面，手、前臂看得到）
        const pullT = (sd) => [sd < 0 ? 5.5 : 9.5, hc[1] + 2, crownZ + (sd < 0 ? 6 : 7.5)];   // 往上往右拉出
        const holdT = [10.5, hc[1] + 3.5, topZ - 14];                                    // 右手拿著衣服放到腰旁邊
        const hands = {};
        for (const [part, sd] of [['armL', -1], ['armR', 1]]) if (A[part]) {
          const w0 = A[part].w0;
          let h;
          if (u < .12) h = lerp(w0, grip(sd, hemZ), kGrab);
          else if (u < .5) h = grip(sd, zh);
          else if (u < .66) h = lerp(grip(sd, zh1), cross(sd), kHead);
          else if (u < .78) h = lerp(cross(sd), pullT(sd), kPull);
          else if (part === 'armL') h = lerp(pullT(sd), w0, sm((u - .78) / .14));
          else h = u < .9 ? lerp(pullT(sd), holdT, sm((u - .78) / .12)) : lerp(holdT, w0, sm((u - .92) / .08));
          hands[part] = h;
        }
        const handR = hands.armR || holdT, relR = A.armR ? holdT : holdT;
        // 一片布：v＝原本的高度（0 下襬～1 領口），t＝繞身體的角度
        const vOf = (q) => Math.max(0, Math.min(1, (q[2] - hemZ) / L));
        const fold = (q) => {   // 往上翻：翻折線以下反射到上面（裡面朝外）
          let [x, y, z] = q;
          if (z < zf) {
            const [t] = polar(q);
            let z2 = 2 * zf - z;
            if (z2 > zCap) z2 = zCap + (z2 - zCap) * .25;
            if (z2 <= topZ) { const c = ctr(z2), rr = Math.max(polar(q)[1], Rat(z2, t)) + 1.2; [x, y] = [c[0] + rr * Math.cos(t), c[1] + rr * Math.sin(t)]; }
            else { const c = ctr(topZ), rr = Rat(topZ, t) + 1.2; [x, y] = [c[0] + rr * Math.cos(t), c[1] + rr * Math.sin(t)]; }
            z = z2;
          }
          return [x, y, z];
        };
        const tube = (q) => {   // 反過來罩住頭：下襬在頭頂上（交叉的手那裡）、領口在脖子；前面那片蓋住臉
          const zt0 = Math.min(crownZ + .6, crossZ - 1.6);   // 下襬收在交叉的手下面一點（手抓著）
          const [t] = polar(q), v = vOf(q), pv = Math.pow(v, .85), zt = zt0 + (topZ - 1 - zt0) * pv;
          const r = (hR + 1.5) * (.55 + .45 * sm(v / .35));
          return [hc[0] + r * Math.cos(t), hc[1] + r * .95 * Math.sin(t), zt];
        };
        const drape = (q, h) => {   // 拿在右手：抓著下襬，其他自然往下垂
          const [t] = polar(q), v = vOf(q);
          return [h[0] + .6 + 1.9 * Math.cos(t), h[1] + 1.4 + .9 * Math.sin(t), h[2] - .6 - v * L * .78];
        };
        const pile = (q) => {   // 地上攤開
          const [t] = polar(q), v = vOf(q), gz = Math.max(.4, floorZ), fp = [holdT[0] + 3, holdT[1] + 3, gz];   // 地板＝畫布腳底那條線（z 0）；身體零件最低點可能在地板下
          return [fp[0] + Math.cos(t) * (1.4 + v * 3.4), fp[1] + Math.sin(t) * (1 + v * 2), gz + .6 + (1 - v) * .7];
        };
        /** 一片 T 恤布這一格在哪（中心點）。 */
        const place = (q) => {
          if (u < .5) return fold(q);
          if (u < .66) return lerp(fold(q), tube(q), kHead);
          if (u < .78) return lerp(tube(q), drape(q, handR), kPull);
          if (u < .9) return drape(q, handR);
          const rel = drape(q, holdT), pl = pile(q), k = Math.min(1, ((u - .9) / .06) ** 2);
          return [rel[0] + (pl[0] - rel[0]) * Math.min(1, (u - .9) / .06), rel[1] + (pl[1] - rel[1]) * Math.min(1, (u - .9) / .06), rel[2] + (pl[2] - rel[2]) * k];
        };
        shirtPlan = { place, hands, onArm: u < .66, kPull, sleeveQ: (sd, z) => { const c = ctr(Math.min(topZ, z)); return [c[0] + sd * 6, c[1], Math.min(topZ, z)]; } };   // sleeveQ：袖子當成領口兩側那一片
        // 2026-11-29 使用者：有些是襯衫——解開鈕扣、往兩邊打開、從肩膀往後脫（不是從頭上拉）。襯衫／敞開襯衫／睡袍走這套：
        //   0～.1 手到領口 → .1～.42 從上往下一顆一顆解扣子（敞開的、睡袍跳過）→ .42～.55 抓前襟往兩邊打開 →
        //   .55～.72 從肩膀往後往下滑掉（雙手往後下方、袖子滑出手臂）→ .72～.8 右手抓著拿到前面 → .8～.88 拿著垂在腰旁邊 → .88～.94 丟到地上
        if (m.top === 'shirt' || m.top === 'openShirt' || m.top === 'robe' || m.zip) {
          const buttons = m.top === 'shirt', zip = !!m.zip && !buttons, NB = 5, front = Math.PI / 2;   // zip：外套——右手從領口一路把拉鍊拉到下襬（不是一顆一顆）
          const kOpen = sm((u - .42) / .13), kOff = sm((u - .55) / .17), kGet = sm((u - .72) / .08);
          const topB = topZ - 2.5, botB = hemZ + 3.5, chestZ = topZ - 7;
          const placket = (z) => [0, frontY(z) + 1.4, z];
          const stepZ = (uu) => { const p = Math.max(0, Math.min(1, (uu - .1) / .32)) * NB, i = Math.min(NB - 1, Math.floor(p)), f = p - i; return topB + (botB - topB) * (i + sm(Math.min(1, f * 1.8))) / NB; };   // 每顆扣子頓一下
          const behind = (sd) => { const z = hemZ + 4, c = ctr(z); return [sd * 6.5, c[1] - Rat(z, -front) - 1.6, z]; };
          const bHold = [10.5, frontY(chestZ) + 3, topZ - 14];
          const handsB = {};
          for (const [part, sd] of [['armL', -1], ['armR', 1]]) if (A[part]) {
            const w0 = A[part].w0, col = add3(placket(topB), [sd * 1.3, 0, 0]), edge = [sd * 5.5, frontY(chestZ) + 1.8, chestZ], wide = [sd * 9.5, frontY(chestZ) + 1.2, chestZ - 1];
            let h;
            const zipH = (uu) => sd > 0 ? add3(placket(topB + (botB - topB) * sm((uu - .14) / .26)), [.8, 0, 0]) : add3(placket(botB + 1), [-1.6, 0, 0]);   // 右手拉拉鍊、左手扶著下襬
            if (u < .1) h = lerp(w0, buttons ? col : zip ? zipH(.1) : edge, sm(u / .1));
            else if (u < .42) h = buttons ? add3(placket(stepZ(u)), [sd * 1.3 + .5 * Math.sin(u * 90 + sd), 0, sd * .4]) : zip ? zipH(u) : edge;
            else if (u < .55) h = lerp(buttons ? add3(placket(botB), [sd * 1.3, 0, 0]) : zip ? zipH(.42) : edge, wide, kOpen);
            else if (u < .72) h = lerp(wide, behind(sd), kOff);
            else if (part === 'armL') h = lerp(behind(sd), w0, sm((u - .72) / .12));
            else h = u < .8 ? lerp(behind(sd), bHold, kGet) : u < .88 ? bHold : lerp(bHold, w0, sm((u - .9) / .1));
            handsB[part] = h;
          }
          const angD = (t) => { let d = t - front; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
          const vOf = (q) => Math.max(0, Math.min(1, (q[2] - hemZ) / L));
          const opened = (q) => {   // 前襟往兩邊打開：越靠門襟轉開越多、離身體遠一點
            if (!kOpen) return q;
            const [t, r] = polar(q), d = angD(t), span = 1.3; if (Math.abs(d) > span) return q;
            const c = ctr(q[2]), sg = Math.sign(d) || (q[0] < 0 ? 1 : -1), t2 = t + sg * kOpen * (span - Math.abs(d)) * .95, r2 = r + kOpen * 1.3;
            return [c[0] + r2 * Math.cos(t2), c[1] + r2 * Math.sin(t2), q[2]];
          };
          const slid = (q) => { const o = opened(q); return [o[0] * (1 - .15 * kOff), o[1] - kOff * 6.5, o[2] - kOff * 9]; };   // 從肩膀往後往下滑掉
          const drapeB = (q, h) => { const [t] = polar(q), v = vOf(q); return [h[0] + .6 + 1.9 * Math.cos(t), h[1] + 1.4 + .9 * Math.sin(t), h[2] - .6 - (1 - v) * L * .78]; };   // 抓著領口、下襬往下垂
          const pileB = (q) => { const [t] = polar(q), v = vOf(q), gz = Math.max(.4, floorZ), fp = [bHold[0] + 3, bHold[1] + 3, gz]; return [fp[0] + Math.cos(t) * (1.4 + (1 - v) * 3.4), fp[1] + Math.sin(t) * (1 + (1 - v) * 2), gz + .6 + v * .7]; };
          const placeB = (q) => {
            if (u < .55) return opened(q);
            if (u < .72) return slid(q);
            const hR = handsB.armR || bHold;
            if (u < .88) return lerp(slid(q), drapeB(q, hR), u < .8 ? kGet : 1);
            const rel = drapeB(q, bHold), pl = pileB(q), t1 = Math.min(1, (u - .88) / .06);
            return [rel[0] + (pl[0] - rel[0]) * t1, rel[1] + (pl[1] - rel[1]) * t1, rel[2] + (pl[2] - rel[2]) * t1 * t1];
          };
          shirtPlan = { place: placeB, hands: handsB, onArm: u < .6, kPull: sm((u - .6) / .14), sleeveQ: shirtPlan.sleeveQ };
        }
      }
    }
    // 2026-11-29 使用者：褲子要另外脫——先解開褲頭、拉開拉鍊，再往下推、掉到腳邊（不是跟上衣一起直接掉下來）
    //   anim.pants 0～1：0～.15 手到褲頭（右手扣子、左手扶褲頭）→ .15～.28 解扣子 → .28～.45 右手把拉鍊往下拉、前面開一個 V →
    //   .45～.55 兩手到兩側胯上 → .55～.78 往下推到膝蓋（布在腳踝那裡堆起來）→ .78～.87 放手、掉到腳邊堆在地上 → 手放回來
    let pantsPlan = null;
    if (anim && anim.kind === 'shirt' && anim.pants != null) {
      const B = sh.prims.filter(p => p.garm === 'bot' && p.cloth);
      if (B.length) {
        const uP = anim.pants, Wq = (p) => [p.bc[0] + p.off[0], p.bc[1] + p.off[1], p.bc[2] + p.off[2]], BQ = B.map(Wq);
        const topBZ = Math.max(...BQ.map(q => q[2])), fr = BQ.filter(q => Math.abs(q[0]) < 2.5 && q[2] > topBZ - 2.5);
        const yF = fr.length ? Math.max(...fr.map(q => q[1])) : 6, hw = Math.max(4, ...BQ.filter(q => q[2] > topBZ - 3).map(q => Math.abs(q[0])));
        let floor = 1e9, loZ = 1e9; for (const p of sh.prims) if (!p.cloth && p.mat === 0) floor = Math.min(floor, p.bc[2] + p.off[2] - p.br); for (const q of BQ) loZ = Math.min(loZ, q[2]);
        floor = Math.max(.4, floor);
        const kneeZ = Math.max(floor + 6, (P.knee || C * .6) + (C - P.C));
        const L3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
        const btn = [.4, yF + 1.3, topBZ - .9], hold = [-2.2, yF + 1.1, topBZ - .7], zipBot = [.3, yF + .6, C + 2];
        const hip = (sd) => [sd * (hw + .6), yF - 1.2, topBZ - 1.5], knee = (sd) => [sd * (hw * .75 + .8), yF + .5, kneeZ + 1];
        const kZip = sm((uP - .28) / .17), kOpen = sm((uP - .32) / .23), kDown = sm((uP - .55) / .23), kFall = sm((uP - .78) / .09);
        // 坐著（美人魚坐，腿收在一邊）：不能往下推——順著腿往腳那邊拉出來，堆在腳旁邊
        const seated = !m.relaxedStand;
        const hipC = (() => { const T = BQ.filter(q => q[2] > topBZ - 3); const c = [0, 0, 0]; for (const q of T) for (let i = 0; i < 3; i++) c[i] += q[i] / T.length; return T.length ? c : [0, yF - 2, topBZ - 2]; })();
        const foot = (() => { const Lg = sh.prims.filter(p => p.part === 'legs' && !p.cloth && !p.shoe).map(Wq); if (!Lg.length) return [hipC[0] + 14, hipC[1] + 6, floor + 1]; const dist = (q) => Math.hypot(q[0] - hipC[0], q[1] - hipC[1]); Lg.sort((a, b) => dist(b) - dist(a)); const T = Lg.slice(0, Math.max(1, Math.round(Lg.length * .1))); const c = [0, 0, 0]; for (const q of T) for (let i = 0; i < 3; i++) c[i] += q[i] / T.length; return c; })();
        const legDir = (() => { const d = [foot[0] - hipC[0], foot[1] - hipC[1], 0], l = Math.hypot(d[0], d[1]) || 1; return [d[0] / l, d[1] / l, 0]; })(), legLen = Math.hypot(foot[0] - hipC[0], foot[1] - hipC[1]);
        const thighT = (sd) => [hipC[0] + legDir[0] * legLen * .35 + sd * 2.5, hipC[1] + legDir[1] * legLen * .35 + 2, Math.max(floor + 3, hipC[2] - 6)];
        const footT = (sd) => [foot[0] + legDir[0] * 3 + sd * 1.2, foot[1] + legDir[1] * 3 + 1.5, floor + 3];
        const hands = {};
        if (uP > 0) for (const [part, sd] of [['armL', -1], ['armR', 1]]) {
          const Ap = armPts(part); if (!Ap) continue;
          const w0 = Ap.w0, first = sd < 0 ? hold : btn;
          let h;
          if (seated && uP >= .45) {   // 坐著：兩側胯 → 推到大腿 → 順著腿拉到腳 → 放手
            if (uP < .55) h = L3(sd < 0 ? hold : zipBot, hip(sd), sm((uP - .45) / .1));
            else if (uP < .66) h = L3(hip(sd), thighT(sd), sm((uP - .55) / .11));
            else if (uP < .8) h = L3(thighT(sd), footT(sd), sm((uP - .66) / .14));
            else h = L3(footT(sd), w0, sm((uP - .82) / .18));
            hands[part] = h; continue;
          }
          if (uP < .15) h = L3(w0, first, sm(uP / .15));
          else if (uP < .28) h = sd < 0 ? hold : [btn[0] + .4 * Math.sin(uP * 120), btn[1], btn[2] + .3 * Math.sin(uP * 90)];   // 解扣子
          else if (uP < .45) h = sd < 0 ? hold : L3(btn, zipBot, kZip);                                                        // 拉拉鍊
          else if (uP < .55) h = L3(sd < 0 ? hold : zipBot, hip(sd), sm((uP - .45) / .1));
          else if (uP < .78) h = L3(hip(sd), knee(sd), kDown);                                                                   // 往下推
          else h = L3(knee(sd), w0, sm((uP - .8) / .2));
          hands[part] = h;
        }
        const zipZ = topBZ + (C + 2 - topBZ) * kZip;
        pantsPlan = { hands, place: (q) => {
          let [x, y, z] = q;
          if (seated) {   // 坐著：拉鍊照舊開；推到大腿（.55～.66）、順著腿拉到腳外面（.66～.8），之後堆在腳旁邊
            if (kOpen && Math.abs(x) < 3 && y > yF - 3.5 && z > zipZ - .5) { const f = (1 - Math.abs(x) / 3) * Math.min(1, (z - zipZ + .5) / 3); x += (Math.sign(x) || 1) * 1.7 * kOpen * f; y += .3 * kOpen * f; }
            const kT = sm((uP - .55) / .11), kF = sm((uP - .66) / .14);
            if (!kT) return [x, y, z];
            const along = (x - hipC[0]) * legDir[0] + (y - hipC[1]) * legDir[1];   // 這片布在腿上走到哪
            const pull = legLen * (.35 * kT + .85 * kF);
            const gather = Math.max(0, along + pull - legLen * .95);   // 超過腳的部分收成一團
            const nx = x + legDir[0] * pull, ny = y + legDir[1] * pull, nz = Math.max(floor + .6, z - (z - floor - 1.2) * (.5 * kT + .5 * kF));
            const pileC = [foot[0] + legDir[0] * 6, foot[1] + legDir[1] * 6, floor + .8];
            const g = Math.min(1, gather / 6 + kF * .35) * kF;
            return [nx + (pileC[0] + (x - hipC[0]) * .15 - nx) * g, ny + (pileC[1] + (y - hipC[1]) * .15 - ny) * g, nz + (pileC[2] + (z - loZ) * .05 - nz) * g];
          }
          // 拉鍊打開：前面正中間、拉鍊拉到的地方以上往兩邊分開（越上面開越多）
          if (kOpen && Math.abs(x) < 3 && y > yF - 3.5 && z > zipZ - .5) { const f = (1 - Math.abs(x) / 3) * Math.min(1, (z - zipZ + .5) / 3); x += (Math.sign(x) || 1) * 1.7 * kOpen * f; y += .3 * kOpen * f; }
          // 往下推：整件往下，碰到腳踝那裡堆起來（越堆越扁、往外鼓）；放手以後掉到地上
          const D = (topBZ - kneeZ) * kDown;
          let z2 = z - D;
          const pileZ = floor + .5 + (z - loZ) * .05;   // 掉到地上：壓扁成一圈（不要像穿著靴子）
          if (z2 < pileZ + (z - loZ) * .25) z2 = Math.max(pileZ, z2 * .3 + (pileZ + (z - loZ) * .25) * .7);
          z2 = z2 + (pileZ - z2) * kFall;
          const bunch = Math.max(0, 1 - (z2 - floor) / 10) * Math.max(kDown, kFall);
          return [x * (1 + .25 * bunch + .35 * kFall), y + .8 * bunch + 1.2 * kFall, z2];
        } };
      }
    }
    // 脫胸罩／脫內褲（使用者給的步驟）：garPlan＝{hands: {armL, armR}（手腕要到哪；沒給＝不動）, place(q)（那件衣服的一片布在哪）}
    let garPlan = null;
    if (anim && (anim.kind === 'bra' || anim.kind === 'panties')) {
      const u = anim.u, sub = (a, c) => [a[0] - c[0], a[1] - c[1], a[2] - c[2]], add = (a, c, k = 1) => [a[0] + c[0] * k, a[1] + c[1] * k, a[2] + c[2] * k];
      const mean = (L) => { const c = [0, 0, 0]; for (const q of L) for (let i = 0; i < 3; i++) c[i] += q[i] / L.length; return c; };
      const W = (p) => [p.bc[0] + p.off[0], p.bc[1] + p.off[1], p.bc[2] + p.off[2]];
      /** 關鍵格之間平滑內插：keys＝[[u, 位置], …]。 */
      const key = (keys) => { if (u <= keys[0][0]) return keys[0][1]; for (let i = 0; i + 1 < keys.length; i++) { const [u0, a] = keys[i], [u1, c] = keys[i + 1]; if (u <= u1) return lerp(a, c, sm((u - u0) / (u1 - u0))); } return keys[keys.length - 1][1]; };
      const A = { armL: armPts('armL'), armR: armPts('armR') };
      const rest = (part) => A[part] && A[part].w0;
      // 大腿上（膝蓋前面）：腿零件裡在前面、靠中間的最高處
      const legsF = sh.prims.filter(p => p.part === 'legs' && !p.cloth && W(p)[1] > 1 && Math.abs(W(p)[0]) < 14);
      const lapZ = legsF.length ? Math.max(...legsF.map(p => W(p)[2] + p.br * .55)) : C;
      const lap = [2.5, legsF.length ? mean(legsF.map(W))[1] : 6, lapZ + .6];
      const toss = [80, 8, S - 4], throwHand = [21, 7, S - 9];   // 往她左邊（畫面右邊）、肩膀高度往外丟出去
      if (anim.kind === 'bra') {
        // 脫胸罩（使用者給的節奏）：兩手慢慢伸到背後（頭轉開、害羞）→ 在背後摸索解扣（頓一拍）→ 扣子開了、胸罩鬆下來 →
        //   左手橫過來按住胸部、右手抓住兩個罩杯中間 → 很快地抽出來，胸罩從抓的地方對折、兩邊自然往下垂成一條 →
        //   放手丟在旁邊地上（落地頓一拍）→ 右手收回，左手繼續遮著。
        const G = sh.prims.filter(braPiece);
        if (G.length) {
          const Q = G.map(W), qc = mean(Q), zBand = Math.min(...Q.map(q => q[2])), yBack = Math.min(...Q.map(q => q[1]));
          const yFront = Math.max(...Q.map(q => q[1])), zCup = mean(Q.filter(q => q[1] > yFront - 3))[2];
          const breastC = (sd) => { const L = sh.prims.filter(p => p.part === 'breast' && !p.cloth && Math.sign(W(p)[0]) === sd).map(W); return L.length ? mean(L) : [sd * 5, yFront - 2, zCup]; };
          const clasp = (sd) => [sd * 2.2, yBack - 1.2, zBand + 1.4];
          const grabF = [qc[0], yFront + .8, zCup + .5];
          const pullOut = [17, yFront + 5, zCup - 1];
          const cover = [breastC(1)[0] - 1.5, yFront + 2.4, zCup + .4];   // 左手（畫面左那隻）橫過胸前、按在另一邊的乳房前面（不能陷進身體裡）
          const holdB = [11.5, yFront + 4, zCup - 13];   // 2026-11-29 使用者：最後拿在手上、自然垂著，再丟到地上——右手拿著放到腰旁邊
          const floorAt = [holdB[0] + 3, yFront - 1, 1.0];
          const hands = {};
          for (const [part, sd] of [['armL', -1], ['armR', 1]]) if (A[part]) {
            const r = rest(part), c = clasp(sd), w1 = add(c, [-sd * 1.1, .2, .5]), w2 = add(c, [sd * .5, -.2, -.4]);
            hands[part] = part === 'armL'
              ? key([[0, r], [.28, c], [.31, w1], [.34, c], [.37, w2], [.42, c], [.56, cover]])
              : key([[0, r], [.28, c], [.31, w1], [.34, c], [.37, w2], [.42, c], [.56, grabF], [.62, grabF], [.72, pullOut], [.82, holdB], [.88, holdB], [1, r]]);
          }
          garPlan = { hands, place: (q) => {
            if (u < .42) return null;   // 還沒解開：照身體動
            const loose = add(q, [0, .6, -1.3], sm((u - .42) / .08));   // 扣子開了：整件鬆下來一點
            if (u < .62) return loose;
            // 被抽出來：從抓的地方對折，兩半自然往下垂成一條（不是揉成一團）
            const hand = hands.armR, dx = q[0] - grabF[0];
            const hang = add(hand, [Math.sign(dx) * .6 + dx * .04, .4 + (q[1] - qc[1]) * .06, -Math.abs(dx) * 1.35 - (q[2] - zBand) * .1 - .8]);   // 細長地垂下來（罩杯也壓扁）
            if (u < .74) return lerp(loose, hang, sm((u - .62) / .12));
            if (u < .87) return hang;   // 拿在手上、垂著，手放到腰旁邊停一下
            // 放手：掉到旁邊地上、攤開（落地後不動）
            const land = add(floorAt, [dx * .55, (q[1] - qc[1]) * .3, (q[2] - zBand) * .06]);
            return lerp(hang, land, Math.min(1, ((u - .87) / .06) ** 2));
          } };
        }
      } else {
        const G = sh.prims.filter(p => pantyPiece(p) && p.pk);
        if (G.length) {
          const by = (pk, sd) => G.filter(p => p.pk === pk && (sd == null || p.pside === sd)).map(W);
          const bow = { [-1]: mean(by('bow', -1).length ? by('bow', -1) : [[-8, 0, C + 8]]), [1]: mean(by('bow', 1).length ? by('bow', 1) : [[8, 0, C + 8]]) };
          const fr = by('front'), ftop = Math.max(...fr.map(q => q[2])), grab0 = [0, Math.max(...fr.filter(q => q[2] > ftop - 1.5).map(q => q[1])) + 1.2, ftop - .4];
          const lift = [8, grab0[1] + 6, grab0[2] + 9], holdP = [11, grab0[1] + 4, grab0[2] + 3];   // holdP：拿在手上垂著、放到腰旁邊
          const hands = {};
          for (const [part, sd] of [['armL', -1], ['armR', 1]]) if (A[part]) {
            const r = rest(part), b = add(bow[sd], [sd * 1.2, 1, .2]), pull = add(bow[sd], [sd * 3.6, 1.4, 2.6]);
            hands[part] = part === 'armL'
              ? key([[0, r], [.2, b], [.3, pull], [.44, r]])
              : key([[0, r], [.2, b], [.3, pull], [.42, grab0], [.46, grab0], [.64, lift], [.76, holdP], [.88, holdP], [1, r]]);
          }
          const Dmax = Math.max(...G.map(p => Math.hypot(...sub(W(p), grab0))));
          garPlan = { hands, place: (q, p) => {
            let out = q;
            // 拉開結：那一邊的蝴蝶結、帶尾跟著手；拉開以後帶子鬆開垂下來
            if (p.pk === 'bow' || (p.pk === 'str' && Math.abs(q[0]) > 5)) {
              const sd = p.pside || Math.sign(q[0]), b = bow[sd];
              const near = Math.max(0, 1 - Math.hypot(...sub(q, b)) / 6);
              const pullOff = sub(add(b, [sd * 3.6, 1.4, 2.6]), add(b, [sd * 1.2, 1, .2]));
              if (u >= .2 && u < .32) out = add(out, pullOff, near * sm((u - .2) / .1));
              else if (u >= .32) out = add(out, [sd * .8 * near, .5 * near, -3.5 * near], sm((u - .32) / .1));
            }
            if (u < .46) return out;
            // 抓住前片往前上方抽出來：離手近的先動，背後的細繩最後從腿間抽出來
            const hand = grab, d = Math.hypot(...sub(q, grab0)), k = sm(((u - .46) / .2) * (Dmax + 6) / 6 - d / 6);
            // 拿在手上：抓的前片在手裡，其他（兩側、背後細繩）自然往下垂
            const dq = sub(q, grab0), held = add(hand, [dq[0] * .28, .5 + dq[1] * .12, -.4 - Math.hypot(dq[0], dq[1], dq[2]) * .55]);
            if (u < .88) return lerp(out, held, k);
            // 放手丟在旁邊地上（落地頓一拍，之後不動）
            const land = add([holdP[0] + 3, grab0[1] - 2, .9], [dq[0] * .3, dq[1] * .2, 0]);
            return lerp(held, land, Math.min(1, ((u - .88) / .07) ** 2));
          } };
          var grab = hands.armR || grab0;
        }
      }
    }
    // 脫光後的動作（m.mode）：cover 一手遮胸、一手遮下體；fondle 兩手托著乳房揉；touch（坐著）右手摸陰唇
    let modePlan = null, SOFT = null, SOFTW = null, crossBand = null;   // SOFT：乳房軟變形（左右各一個位移；根部不動、越往下推越多，連同蓋在上面的衣服）——生氣說話的晃、抱胸托高
    // 2026-11-22 使用者：脫比基尼上面、脫胸罩，帶子（扣子）解開的時候胸部會垂落——托著的布一鬆，乳房往下掉、晃兩下停住（根部不動、下半顆掉最多）
    if (anim && anim.kind === 'bra' && sh.supDrop && anim.u > .42) {
      const t = (anim.u - .42) * 35, D = sh.supDrop, dz = -D * (1 - Math.exp(-t / 2.2) * Math.cos(t * 1.25)), dy = -.25 * D * Math.min(1, t / 3);
      SOFT = { [-1]: [0, dy, dz], [1]: [0, dy, dz] };
    }
    if (!anim && m.mode) {
      const W = (p) => [p.bc[0] + p.off[0], p.bc[1] + p.off[1], p.bc[2] + p.off[2]];
      const mean = (L) => { const c = [0, 0, 0]; for (const q of L) for (let i = 0; i < 3; i++) c[i] += q[i] / L.length; return c; };
      const bodyP = sh.prims.filter(p => p.mat === 0 && !p.cloth && !p.carve && p.part !== 'armL' && p.part !== 'armR');
      /** (x, z) 那一點身體最前面的 y。 */
      const frontY = (x, z) => { for (let y = 22; y > -10; y -= .25) { for (const p of bodyP) if (H.primDist(p, x, y, z) < 0) return y; } return 4; };
      const BR = [-1, 1].map(sd => { const L = sh.prims.filter(p => p.part === 'breast' && !p.cloth && !p.nip && Math.sign(W(p)[0]) === sd); if (!L.length) return null; const c = mean(L.map(W)); const r = Math.max(...L.filter(p => p.r).map(p => Math.max(...p.r)), 2); return { c, r, front: Math.max(...L.map(p => W(p)[1] + p.br * .7)) }; });
      const big = BR[1] ? Math.max(.3, Math.min(1, (BR[1].r - 3.4) / 2.6)) : .5;   // 罩杯越大（D 以上）被壓得越明顯
      const ph2 = ph * 2;
      const hands = {}, poles = {}, modeHand = {}, push = { [-1]: [0, 0, 0], [1]: [0, 0, 0] }, round = { [-1]: 0, [1]: 0 };
      if (m.mode === 'cover' && BR[1]) {
        // 左手（畫面左那隻）橫過胸前壓住另一邊的乳房；右手遮住下體。胸部被手臂往上、往中間擠：更挺、更圓
        hands.armL = [BR[1].c[0] - 1.6, BR[1].front + 1.6, BR[1].c[2] + .4]; poles.armL = [-.4, .7, -.7];
        hands.armR = [.6, frontY(.6, C + 4.4) + 2.4, C + 4.4]; poles.armR = [1, .2, -.1];   // 手腕在恥骨上方、手掌轉成往下指，蓋住陰唇
        modeHand.armR = [-.05, .3, -1];   // 手腕在下體上方、手掌往下蓋住下體（手臂不夠長到胯下）；離身體一點，邊線才畫得出來
        for (const sd of [-1, 1]) { push[sd] = [-sd * .7 * big, .6 * big, 1.6 * big]; round[sd] = big; }
      } else if (m.mode === 'fondle' && BR[0] && BR[1]) {
        // 兩手從下面托著自己的乳房，往上抬、揉（左右錯開）；乳房跟著手上下動
        for (const [part, sd] of [['armL', -1], ['armR', 1]]) {
          const b = BR[sd < 0 ? 0 : 1], k = Math.sin(ph2 + (sd > 0 ? 1.4 : 0));
          hands[part] = [b.c[0] * 1.05 + sd * .4 * k, b.front - b.r * .25, b.c[2] - b.r * .55 + 1.1 * k];
          poles[part] = [sd, .25, -.8];
          push[sd] = [-sd * .45 * (1 + k) * .5, .3, .9 + .9 * k]; round[sd] = .6 * big;
        }
      } else if (m.mode === 'touch') {
        // 坐著：右手伸到下體揉陰唇（小小地上下左右揉），左手照舊撐地
        const pk = m.peak || 0, k = Math.sin(ph2 * 1.5) * (1 - pk), k2 = Math.cos(ph2 * 1.5) * (1 - pk);   // 仰頭那一下手停住、按緊
        hands.armR = [.4 + .6 * k2, frontY(.4, C + 1.2) + 1.2 - .6 * pk, C + 1.2 + .6 * k]; poles.armR = [1, .45, -.3];
      }
      modePlan = { hands, poles, push, round, handDir: modeHand };
    } else if (!anim && m.fg) {
      // 手伸進褲子時的反應（m.fg.kind）：抓住玩家的前臂／隔著褲子抓住手掌／遮臉／摀嘴／手伸進衣服摸奶／兩手揉奶
      const W = (p) => [p.bc[0] + p.off[0], p.bc[1] + p.off[1], p.bc[2] + p.off[2]];
      const mean = (L) => { const c = [0, 0, 0]; for (const q of L) for (let i = 0; i < 3; i++) c[i] += q[i] / L.length; return c; };
      const bodyP = sh.prims.filter(p => p.mat === 0 && !p.cloth && !p.carve && p.part !== 'armL' && p.part !== 'armR' && p.part !== 'head');
      const frontY = (x, z) => { for (let y = 22; y > -10; y -= .25) { for (const p of bodyP) if (H.primDist(p, x, y, z) < 0) return y; } return 4; };
      const BR = [-1, 1].map(sd => { const L = sh.prims.filter(p => p.part === 'breast' && !p.cloth && !p.nip && Math.sign(W(p)[0]) === sd); if (!L.length) return null; const c = mean(L.map(W)); const r = Math.max(...L.filter(p => p.r).map(p => Math.max(...p.r)), 2); return { c, r, front: Math.max(...L.map(p => W(p)[1] + p.br * .7)) }; });
      const big = BR[1] ? Math.max(.3, Math.min(1, (BR[1].r - 3.4) / 2.6)) : .5;
      const HP = sh.prims.filter(p => p.part === 'head' && !p.cloth && p.mat === 0), hc = HP.length ? mean(HP.map(W)) : [0, 2, S + 8];
      const faceY = HP.length ? Math.max(...HP.map(p => W(p)[1] + p.br * .6)) : hc[1] + 4;
      const G = fgArm(sh, C), k = m.fg.kind === 'rx' ? 'r2' : m.fg.kind === 'wx' ? 'w2' : m.fg.kind, ph2 = m.fg.ph * 2;   // 痙攣：手跟高潮那段一樣
      const hands = {}, poles = {}, hd = {}, push = { [-1]: [0, 0, 0], [1]: [0, 0, 0] }, round = { [-1]: 0, [1]: 0 };
      // 最外面（含衣服）的表面：玩家的前臂在衣服外面，她的手要抓在前臂上（不然手會被衣服蓋住）；那個 x 打不到身體就往中線靠
      const outerP = sh.prims.filter(p => p.mat === 0 && !p.carve && p.part !== 'armL' && p.part !== 'armR' && p.part !== 'head' && !(p.cloth && p.under));
      const frontAny = (x, z) => { for (let k = 0; k < 6; k++) { const xx = x + (G.cx - x) * k / 6; for (let y = 22; y > -10; y -= .25) { for (const p of outerP) if (H.primDist(p, xx, y, z) < 0) return y; } } return 6; };
      // 2026-11-22 使用者：抓手臂要抓前面那一節（手腕、褲頭上面那段 M→E），不是後面的前臂
      const grip = (part, v, pole) => { const q = G.wr(v); hands[part] = [q[0], frontAny(q[0], q[1]) + 3.2, q[1] + .3]; poles[part] = pole; };
      const knead = (part, b, sd, amp) => { const kk = Math.sin(ph2 + (sd > 0 ? 1.4 : 0)); hands[part] = [b.c[0] * 1.05 + sd * .4 * kk, b.front - b.r * .25, b.c[2] - b.r * .55 + amp * kk]; poles[part] = [sd, .25, -.8]; push[sd] = [-sd * .45 * (1 + kk) * .5, .3, .9 + amp * .8 * kk]; round[sd] = .6 * big; };
      if ((k === 'cd' || k === 'cs' || k === 'cq') && sh.prims.some(p => p.cloth && p.garm === 'bot')) sh.prims = sh.prims.filter(p => !(p.cloth && p.under && p.pk));   // 癱坐腿張很開：褲子胯下會裂開一點，裡面的黑色丁字褲不要露出來（看到的是皮膚的影子）
      if (k === 'cd' || k === 'cs' || k === 'cq') {   // 癱坐：兩手軟軟地垂到地上（身體往下沉之前的座標：最後的位置＋沉下去的量）
        const A2 = { armL: armPts('armL'), armR: armPts('armR') }, dMax = Math.max(0, (P.hipz - .9) - P.ankle - 7), dN = (m.fg.drop || 0) + (m.fg.dropFrac || 0) * dMax, e = Math.min(1, m.fg.dropFrac || 0);
        // 2026-11-24 使用者：手往後撐在地上、身體往後靠——要落在屁股後面的地上（世界座標），
        //   但之後上半身會往下沉 dN、再繞腰往後轉 bend（手臂整隻跟著轉）→ 目標先倒轉回去、再加回 dN
        const piv = [0, 0, zW - 1 - dN], Tinv = H.about(H.rotX(m.bend || 0), piv);
        for (const [part, sd] of [['armL', -1], ['armR', 1]]) if (A2[part]) {
          const wld = [G.cx + sd * 13, -5, 1.6], pre = app(Tinv, wld), fl = [pre[0], pre[1], pre[2] + dN];
          hands[part] = lerp(A2[part].w0, fl, e); poles[part] = [sd, -.9, .25];   // 手肘往後外
        }
        handG.armL = handG.armR = 'open'; handSet.armL = handSet.armR = 1;   // 手掌撐地（張開）
        // 2026-11-25 癱坐被摸：一隻手（畫面右邊那隻 armL）從地上抬起來遮胸口／遮下面（cw 0～1）
        if (m.fg.cover && A2.armL && hands.armL) {
          const cw = Math.max(0, Math.min(1, m.fg.cw || 0));
          let tgt = null;
          if (m.fg.cover === 'breast' && BR[0] && BR[1]) tgt = [(BR[0].c[0] + BR[1].c[0]) / 2 + .6, Math.max(BR[0].front, BR[1].front) + .8, (BR[0].c[2] + BR[1].c[2]) / 2];
          else if (m.fg.cover === 'groin') tgt = [G.cx - .3, frontY(G.cx - .3, G.gz + 1.6) + 1.4, G.gz + 1.6];
          if (tgt) { hands.armL = lerp(hands.armL, tgt, cw); poles.armL = [-1, cw > .5 ? .35 : -.9, cw > .5 ? -.5 : .25]; if (cw > .5) handG.armL = 'flat'; }
        }
        // 2026-11-24 使用者：身體往後靠，乳房自然往兩邊攤開、往胸口貼平；從正面看像從乳房下緣往上看＝往上的半球
        //   往後仰 tb：乳房（根部不動）往兩側攤、往身體貼回、下緣往上收；本體往前凸的縮小、左右變寬（越大越明顯）
        const tb = Math.max(0, -(m.bend || 0)) * Math.PI / 180;
        if (tb > .02 && BR[0] && BR[1]) {
          const rr = Math.max(BR[0].r, BR[1].r), d = rr * (.5 + .4 * big) * Math.sin(tb) * .95;
          SOFT = { [-1]: [-.8 * d, -.55 * d, .4 * d], [1]: [.8 * d, -.55 * d, .4 * d] };
          const fl = Math.min(1, Math.sin(tb) / .47) * (.5 + .5 * big);   // 28° 時整個用上
          for (const p of sh.prims) if (p.part === 'breast' && !p.cloth && !p.nip && p.k === 0 && p.r) { p.r = [p.r[0] * (1 + .1 * fl), p.r[1] * (1 - .2 * fl), p.r[2] * (1 - .06 * fl)]; p.br = Math.max(p.br, ...p.r); }
        }
      } else
      if (k === 'r0') { grip('armR', .2, [1, .2, -.6]); grip('armL', .8, [-.6, .6, -.6]); }
      else if (k === 'r1') {   // 隔著褲子抓住玩家的手掌
        hands.armL = [G.cx - .9, frontY(G.cx - .9, G.gz + 2.6) + 1.1, G.gz + 2.6]; poles.armL = [-1, .3, -.4]; hd.armL = [.1, .3, -1];
        hands.armR = [G.cx + 1.7, frontY(G.cx + 1.7, G.gz + 3.6) + 1.1, G.gz + 3.6]; poles.armR = [1, .3, -.4]; hd.armR = [-.1, .3, -1];
      } else if (k === 'r2') { hands.armL = [hc[0] - .3, faceY + 1.5, hc[2] - .4]; poles.armL = [-.7, .5, -.6]; grip('armR', .4, [1, .2, -.6]); }   // 右手（畫面左邊那隻）遮臉、左手抓玩家的手腕
      else if (k === 'w0') { hands.armL = [-.6, faceY + 1.6, hc[2] - 2.2]; poles.armL = [-.7, .5, -.6]; grip('armR', .35, [1, .2, -.6]); }   // 摀嘴
      else if (k === 'w1') { grip('armR', .35, [1, .2, -.6]); if (BR[0]) { knead('armL', BR[0], -1, .7); poles.armL = [-.25, .45, -1]; } }   // 一手伸進衣服摸自己的奶（手肘往下，從衣服下襬伸進去）
      else if (k === 'w2' && BR[0] && BR[1]) { knead('armL', BR[0], -1, 1.2); knead('armR', BR[1], 1, 1.2); }   // 兩手揉自己的乳房（上下揉）
      modePlan = { hands, poles, push, round, handDir: hd };
      { const G2 = { r0: ['grip', 'grip'], r1: ['open', 'open'], r2: ['open', 'grip'], w0: ['flat', 'grip'], w1: ['cup', 'grip'], w2: ['cup', 'cup'], cd: ['open', 'open'], cs: ['open', 'open'], cq: ['open', 'open'] }[k];
        if (G2) { handG.armL = G2[0]; handG.armR = G2[1]; handSet.armL = handSet.armR = 1; } }
    } else if (rx) {
      // 被摸的反應：照關係帶擺手（hands＝手腕目標；從原本的位置照 w 過去再回來）
      const W = (p) => [p.bc[0] + p.off[0], p.bc[1] + p.off[1], p.bc[2] + p.off[2]];
      const mean = (L) => { const c = [0, 0, 0]; for (const q of L) for (let i = 0; i < 3; i++) c[i] += q[i] / L.length; return c; };
      const bodyP = sh.prims.filter(p => p.mat === 0 && !p.cloth && !p.carve && p.part !== 'armL' && p.part !== 'armR' && p.part !== 'head');
      const frontY = (x, z) => { for (let y = 22; y > -10; y -= .25) { for (const p of bodyP) if (H.primDist(p, x, y, z) < 0) return y; } return 4; };
      const backY = (x, z) => { for (let y = -22; y < 10; y += .25) { for (const p of bodyP) if (H.primDist(p, x, y, z) < 0) return y; } return -6; };
      const BR = [-1, 1].map(sd => { const L = sh.prims.filter(p => p.part === 'breast' && !p.cloth && !p.nip && Math.sign(W(p)[0]) === sd); if (!L.length) return null; const c = mean(L.map(W)); const r = Math.max(...L.filter(p => p.r).map(p => Math.max(...p.r)), 2); return { c, r, front: Math.max(...L.map(p => W(p)[1] + p.br * .7)) }; });
      const big = BR[1] ? Math.max(.3, Math.min(1, (BR[1].r - 3.4) / 2.6)) : .5;
      const HP = sh.prims.filter(p => p.part === 'head' && !p.cloth && p.mat === 0), hc = HP.length ? mean(HP.map(W)) : [0, 2, S + 8];
      const mouth = [-.6, (HP.length ? Math.max(...HP.map(p => W(p)[1] + p.br * .6)) : hc[1] + 4) + 1.6, hc[2] - 2.2];
      const A = { armL: armPts('armL'), armR: armPts('armR') }, w = rx.w, u = rx.u, T = rx.tier;
      const hands = {}, poles = {}, hd = {}, push = { [-1]: [0, 0, 0], [1]: [0, 0, 0] }, round = { [-1]: 0, [1]: 0 };
      const go = (part, tgt, pole, dir, pushAt) => {   // 手腕：原位 → （陌生先往前推開）→ 遮住；照 w 收回
        if (!A[part]) return;
        let t = tgt;
        if (pushAt && T === 'stranger') t = u < .18 ? lerp(A[part].w0, pushAt, sm(u / .14)) : lerp(pushAt, tgt, sm((u - .18) / .16));
        hands[part] = lerp(A[part].w0, t, w); poles[part] = pole; if (dir) hd[part] = dir;
      };
      const angry = T === 'stranger' || T === 'friend';
      if (T === 'wife') go('armL', mouth, [-.7, .5, -.6]);   // 妻子：手摀嘴（舒服、忍住聲音），另一手不動
      else if (rx.zone === 'breast' && BR[0] && BR[1]) {
        go('armL', [BR[1].c[0] - 1.2, BR[1].front + 2.2, BR[1].c[2] + .6], [-.4, .7, -.7], null, [-2, BR[1].front + 10, S - 4]);
        if (angry) go('armR', [BR[0].c[0] + 1.4, BR[0].front + 3.4, BR[0].c[2] - 1.4], [.4, .7, -.7]);
        const k = sh.prims.some(p => p.cloth && !p.pk) ? 0 : (angry ? 1 : .6) * w;   // 穿著 T 恤／胸罩不擠（不然乳房會穿出衣服）
        for (const sd of [-1, 1]) { push[sd] = [-sd * .6 * big * k, .5 * big * k, 1.2 * big * k]; round[sd] = big * k; }   // 手臂夾著：胸部往中間擠
      } else if (rx.zone === 'groin') {
        go('armR', [.6, frontY(.6, C + 4.4) + 2.4, C + 4.4], [1, .2, -.1], [-.05, .3, -1]);
        if (angry) go('armL', [-1.4, frontY(-1.4, C + 5.8) + 3.2, C + 5.8], [-1, .2, -.1], [.05, .3, -1], [-3, frontY(-3, C + 8) + 10, C + 9]);
      } else if (rx.zone === 'waist') {
        go('armR', [7, backY(7, C + 1.5) - 1.6, C + 1.5], [1, -.3, -.4]);   // 手繞到後面護住屁股
        if (angry) go('armL', [-8.5, frontY(-8.5, zW) + 2, zW], [-1, .3, -.5], null, [-10, frontY(-8.5, zW) + 10, zW + 3]);   // 另一手擋在腰側（陌生先往前推）
      }
      modePlan = { hands, poles, push, round, handDir: hd };
    } else if (!anim && !m.mode && m.ang && m.ang.w > .02) {
      // 生氣說話：叉腰＝左手也照右手（原本就插腰）的位置叉到腰上；抱胸＝兩隻前臂交叉橫在乳房下面，乳房被托高、壓在手臂上
      const W = (p) => [p.bc[0] + p.off[0], p.bc[1] + p.off[1], p.bc[2] + p.off[2]];
      const mean = (L) => { const c = [0, 0, 0]; for (const q of L) for (let i = 0; i < 3; i++) c[i] += q[i] / L.length; return c; };
      const bodyP = sh.prims.filter(p => p.mat === 0 && !p.carve && !p.sleeve && p.part !== 'armL' && p.part !== 'armR' && p.part !== 'head');   // 含衣服：手臂要在 T 恤外面
      const frontY = (x, z) => { for (let y = 22; y > -10; y -= .25) { for (const p of bodyP) if (H.primDist(p, x, y, z) < 0) return y; } return 4; };
      const BR = [-1, 1].map(sd => { const L = sh.prims.filter(p => p.part === 'breast' && !p.cloth && !p.nip && Math.sign(W(p)[0]) === sd); if (!L.length) return null;
        const c = mean(L.map(W)), r = Math.max(...L.filter(p => p.r).map(p => Math.max(...p.r)), 2), bot = Math.min(...L.map(p => W(p)[2] - (p.r ? p.r[2] : p.br * .5)));
        return { c, r, bot, front: Math.max(...L.map(p => W(p)[1] + p.br * .7)) }; });
      const big = BR[1] ? Math.max(.3, Math.min(1, (BR[1].r - 3.4) / 2.6)) : .5, w = m.ang.w;
      // 2026-11-22 使用者：穿衣服時不太會晃；胸罩、比基尼微微晃；大奶穿胸罩／比基尼晃的時候上胸會有波浪
      //   jig＝晃的幅度：外衣蓋著胸 0.25、只穿胸罩／比基尼 0.45、全裸 1；cupped＝有罩杯撐著（上胸那段才會另外波浪）
      const outerTop = sh.prims.some(p => p.cloth && !p.under && !p.bik && p.garm !== 'bot' && !p.sleeve && p.part !== 'legs');
      const cupped = sh.prims.some(p => braPiece(p));
      const jig = outerTop ? .25 : cupped ? .45 : 1;
      const A = { armL: armPts('armL'), armR: armPts('armR') };
      const hands = {}, poles = {};
      if (m.ang.kind === 'mouth') {   // 摀嘴笑：左手手背遮在嘴前（跟著頭仰）
        const HP = sh.prims.filter(p => p.part === 'head' && !p.cloth && p.mat === 0), hc = HP.length ? mean(HP.map(W)) : [0, 2, S + 8];
        const Jm = m.jolt || 0, mo = [-.4, (HP.length ? Math.max(...HP.map(p => W(p)[1] + p.br * .6)) : hc[1] + 4) + 1.4, hc[2] - 2.4];
        const mq = headX ? app(headX, [mo[0], mo[1] - .7 * Jm, mo[2] + hl + 1.6 * Jm]) : mo;
        if (A.armL) { hands.armL = lerp(A.armL.w0, mq, w); poles.armL = [-.25, .35, -1]; }   // 手肘往下垂、前臂從胸前斜上來（不要橫過臉）
      } else if (m.ang.kind === 'akimbo') {
        // 2026-11-24 使用者：生氣兩手用力插腰（站姿不一定叉腰了）→ 兩手都從原本的位置插到腰側（軀幹在那個高度的側邊外 1.6）
        const hipZ = zW - .22 * P.T, side = (sd) => { const TP = sh.prims.filter(p => p.mat === 0 && !p.cloth && !p.carve && !['armL', 'armR', 'head', 'breast'].includes(p.part)); for (let x = sd * 16; Math.abs(x) > 1; x -= sd * .25) for (const p of TP) if (H.primDist(p, x, .3, hipZ) < 0) return x; return sd * 6; };
        for (const [part, sd] of [['armL', -1], ['armR', 1]]) if (A[part]) { hands[part] = lerp(A[part].w0, [side(sd) + sd * 1.6, .3, hipZ], w); poles[part] = [sd, -.4, .15]; }
        SOFT = { [-1]: [0, 0, jig * m.ang.bounce * (.5 + 1.3 * big)], [1]: [0, 0, jig * m.ang.bounce * (.5 + 1.3 * big)] };   // 晃：根部不動、下半顆晃得最多（穿衣服晃得少）
      } else if (BR[0] && BR[1]) {
        // 2026-11-21 使用者：大於 C 的抱胸不是把胸壓扁，是手臂把胸撐起來、胸部放在手臂上——
        //   前臂在乳房（托高之後的）下緣下面、貼著身體（不擋在乳房前面），乳房整顆往上托、形狀不壓扁；C 以下只是手交叉在胸下
        const breastP = sh.prims.filter(p => p.part === 'breast' && !p.cloth);
        const bottom = (b) => {   // 這顆乳房真正的最低點（從中心往下掃）
          let zb = b.c[2];
          for (let z = b.c[2]; z > b.c[2] - 3 * b.r; z -= .2) {
            let hit = false;
            for (let y = b.c[1] - b.r; y <= b.c[1] + b.r * 1.6 && !hit; y += .4) for (const p of breastP) if (H.primDist(p, b.c[0], y, z) < 0) { hit = true; break; }
            if (hit) zb = z; else if (z < b.c[2] - b.r * .4) break;
          }
          return zb;
        };
        const rest = BR[1].r > 4.1;   // D 以上：胸部放在手臂上
        // 2026-11-21 使用者：大於 C 抱胸，乳房明顯被托高（在手臂上），手臂大概在胸部下緣的位置 → 托高 1.4～3 格（照罩杯），手臂中心落在原本的下緣附近
        const lift = rest && !m.ang.laugh ? (1.4 + 1.6 * big) * w : 0, ARM = 1.35;   // 笑彎腰：手臂在下面但不托（胸部往前垂，2026-11-22 使用者）
        const zA = Math.min(bottom(BR[0]), bottom(BR[1])) + lift - ARM - .05;   // 前臂上緣剛好頂著托高後的下緣
        const torsoP = bodyP.filter(p => p.part !== 'breast');
        // 2026-11-22 使用者：雙手抱胸怎麼感覺手在後背——大胸穿 T 恤時布從胸口直直垂下來、離肚子很遠，手臂貼著身體就藏在衣服裡面
        //   → 手臂貼在最外面（含外衣）的表面上
        const clothP = sh.prims.filter(p => p.cloth && !p.under && p.mat === 0 && p.part !== 'armL' && p.part !== 'armR' && p.part !== 'head');
        const torsoY = (x, z) => { for (let y = 22; y > -10; y -= .25) { for (const p of torsoP) if (H.primDist(p, x, y, z) < 0) return y; for (const p of clothP) if (H.primDist(p, x, y, z) < 0) return y; } return 4; };
        if (A.armL) { hands.armL = lerp(A.armL.w0, [BR[1].c[0] * .95 + 1.2, torsoY(BR[1].c[0], zA) + ARM + .2, zA], w); poles.armL = [-.75, .65, -.45]; }   // 手肘往前（前臂平平地橫在身體前面，不是從身體側邊斜插進去）
        if (A.armR) { hands.armR = lerp(A.armR.w0, [BR[0].c[0] * .95 - 1.2, torsoY(BR[0].c[0], zA - .6) + ARM + 1.3, zA - .6], w); poles.armR = [.75, .65, -.45]; }   // 另一隻在外面、低一點（看得出交叉）
        if (w > .3) crossBand = { zLo: zA - 3.2, zHi: zA + 1.6, xMax: Math.abs(BR[0].c[0]) + 4.5, y: Math.min(hands.armL ? hands.armL[1] : 99, hands.armR ? hands.armR[1] : 99) - ARM };   // 前臂橫的那條：衣服要被壓到手臂後面
        SOFT = { [-1]: [0, .35 * lift, lift], [1]: [0, .35 * lift, lift] };   // 托：下緣被手臂往上推、肉往上往前擠，根部不動（使用者：乳房很柔軟，根部不會動）
      }
      // 2026-11-22 使用者：笑的時候往前彎，胸部自然往前垂、跟著笑一晃一晃——身體往前彎 θ，重力在身體裡變成往前（sinθ）：
      //   乳房（根部不動）往前、往下垂，越大垂越多；笑的一抖一抖也順著往前垂的方向晃
      const th = m.ang.laugh && m.bend > 0 ? m.bend * Math.PI / 180 : 0;
      if (th) {
        const BR2 = sh.prims.filter(p => p.part === 'breast' && !p.cloth && !p.nip && p.r), rr = BR2.length ? Math.max(...BR2.map(p => Math.max(...p.r))) : 3;
        const d = rr * (.4 + .3 * big), hy = 1.6 * d * Math.sin(th), hz = -.6 * d * Math.sin(th);   // 正面看：往前垂的那段大多朝鏡頭，所以往下的量要給夠才看得出來
        SOFT = SOFT || { [-1]: [0, 0, 0], [1]: [0, 0, 0] };
        for (const sd of [-1, 1]) SOFT[sd] = [SOFT[sd][0], SOFT[sd][1] + hy, SOFT[sd][2] + hz];
      }
      // 2026-11-23 使用者：仰頭笑的乳搖也改——身體往後仰 θ，重力在身體裡變成往後（往胸口貼）：乳房根部不動，往兩側攤開、往身體貼回去、下緣稍微上提，越大越明顯
      const tb = m.ang.back && m.bend < 0 ? -m.bend * Math.PI / 180 : 0;
      if (tb) {
        const BR2 = sh.prims.filter(p => p.part === 'breast' && !p.cloth && !p.nip && p.r), rr = BR2.length ? Math.max(...BR2.map(p => Math.max(...p.r))) : 3;
        const d = jig ** .5 * rr * (.5 + .4 * big) * Math.sin(tb) * 2.2;
        SOFT = SOFT || { [-1]: [0, 0, 0], [1]: [0, 0, 0] };
        for (const sd of [-1, 1]) SOFT[sd] = [SOFT[sd][0] + sd * .5 * d, SOFT[sd][1] - .3 * d, SOFT[sd][2] + .3 * d];
      }
      if (m.ang.kind !== 'akimbo' && m.ang.bounce) {   // 笑：乳房跟著一抖一抖（疊在托高上；彎腰時順著往前垂的方向晃）
        // 2026-11-22 使用者：胸部沒有晃（量過只動 0～2 像素）→ 幅度加大到看得出來，C 也會晃、越大晃越多；左右兩顆往外一點點反著晃
        // 2026-11-23 仰頭笑：笑得比較開，上下晃大一點、往外甩多一點（攤開的方向）
        // 2026-11-23 使用者：小胸部（C 以下）笑的時候乳房、胸罩都不會晃
        const still = m.cup && 'ABC'.includes(m.cup[0]);
        const bz = still ? 0 : jig * m.ang.bounce * (1.4 + 2.6 * big) * (tb ? 1.3 : 1);
        SOFT = SOFT || { [-1]: [0, 0, 0], [1]: [0, 0, 0] };
        for (const sd of [-1, 1]) SOFT[sd] = [SOFT[sd][0] + sd * (tb ? .3 : .18) * bz, SOFT[sd][1] + (th ? .9 * bz * Math.sin(th) + .35 * bz : 0), SOFT[sd][2] + bz];
      }
      // 上胸波浪：大奶（D 以上）只穿胸罩／比基尼——罩杯撐住下半顆，露出來的上胸慢半拍晃一下（外衣蓋著就不明顯，不做）
      if (cupped && !outerTop && big >= .45 && m.ang.wave) {
        const wv = m.ang.wave * (1.2 + 2.2 * big);
        SOFTW = { [-1]: [-.25 * wv, .55 * wv, .9 * wv], [1]: [.25 * wv, .55 * wv, .9 * wv] };
        SOFT = SOFT || { [-1]: [0, 0, 0], [1]: [0, 0, 0] };
      }
      modePlan = { hands, poles, push: { [-1]: [0, 0, 0], [1]: [0, 0, 0] }, round: { [-1]: 0, [1]: 0 }, handDir: {} };
      if (m.ang.kind === 'akimbo') { handG.armL = handG.armR = 'fist'; handSet.armL = handSet.armR = 1; }   // 叉腰：兩隻都握拳
      else if (m.ang.kind === 'mouth') { handG.armL = 'flat'; handSet.armL = 1; }
      else { handG.armL = handG.armR = 'none'; handSet.armL = handSet.armR = 1; }   // 抱胸、笑彎腰（手交叉）：手塞在另一隻手臂下面，看不到   // 摀嘴：手背、指尖朝上（照前臂方向轉）
    }
    for (const part of ['armL', 'armR']) {
      if (modePlan) {
        const T = modePlan.hands[part];
        if (T) { const X = ikArm(part, T, modePlan.poles[part], modePlan.handDir[part]); if (X) armX[part] = X; }
        continue;
      }
      if (garPlan) {   // 脫胸罩／內褲：手腕照步驟走（IK）
        const sd = part === 'armL' ? -1 : 1, T = garPlan.hands[part];
        const pole = anim.kind === 'bra' && anim.u < .48 ? [sd, -.4, .1] : anim.kind === 'bra' && part === 'armL' ? [sd * .4, .7, -.7] : [sd, .35, -.55];   // 遮胸：手肘往前下、前臂橫在胸前
        if (T) { const X = ikArm(part, T, pole); if (X) armX[part] = X; }
        continue;
      }
      if (pantsPlan && pantsPlan.hands[part]) {   // 脫褲子：手腕照步驟走（IK）
        const sd = part === 'armL' ? -1 : 1, X = ikArm(part, pantsPlan.hands[part], [sd, .3, -.6]); if (X) armX[part] = X;
        continue;
      }
      if (shirtPlan) {   // 脫 T 恤：手腕跟著下襬走（IK）；u＞.8 手放回來
        const u = anim.u, sd = part === 'armL' ? -1 : 1, T = shirtPlan.hands[part];
        if (T) { const X = ikArm(part, T, [sd, .35, -.55]); if (X) armX[part] = X; }
        continue;
      }
      if (anim && anim.kind === 'shirt' && anim.u > .8) {   // 脫完：手從頭頂慢慢放回原位
        const A = armPts(part); if (!A) continue;
        const sd = part === 'armL' ? -1 : 1, k = sm((anim.u - .8) / .2), top = [sd * 3.5, A.sp[1] + 2, A.sp[2] + 22];
        const X = ikArm(part, lerp(top, A.w0, k), [sd, .35, -.55]); if (X) armX[part] = X;
        continue;
      }
      const AP = armPts(part);   // 上臂、前臂（從手肘開始最長那根）、手腕（前臂末端）——不照零件順序（前臂有肌肉小段）
      if (!AP) continue;
      const sd = part === 'armL' ? -1 : 1, lz = lift * LIFT[part], e0 = SHRUG[part] || [0, 0, 0], unE = (q) => [q[0] - e0[0], q[1] - e0[1], q[2] - e0[2]];
      const arm = AP.arm, sp = unE(AP.sp), ep = unE(AP.ep), w0 = unE(AP.w0);
      let upT = null, foreT = null, w = 0;
      if (anim) {
        const u = anim.u;
        w = u < .3 ? sm(u / .3) : u < .78 ? 1 : 1 - sm((u - .78) / .22);
        if (anim.kind === 'shirt') { upT = [sd * .32, .12, .94]; foreT = [-sd * .6, .2, .78]; }   // 兩手舉到頭上、在頭頂交叉拉衣服
        else if (anim.kind === 'bra') { upT = [sd * .7, -.5, -.5]; foreT = [-sd * .75, -.6, .25]; }   // 手肘往外往後、手到背後解扣
        else { upT = [sd * .3, .35, -.89]; foreT = [sd * .05, .6, -.8]; }   // 兩手往下到腰側、把內褲往下拉
      } else if (gest > 0 && part === 'armL') {   // 說話比劃（站著）：上臂往外往前一點、前臂往上往前攤手
        w = gest; upT = null; foreT = [sd * (.12 + .16 * Math.sin(4 * ph)), .62, .78];
      }
      if (!w) continue;
      const up = upT ? H.about(rotTo([ep[0] - sp[0], ep[1] - sp[1], ep[2] - sp[2]], upT, w), sp) : H.about(H.mulR(H.rotY(-sd * 14 * w), H.rotX(12 * w)), sp);
      const e2 = app(up, ep), w1 = app(up, w0);
      const fore = H.compose(H.about(rotTo([w1[0] - e2[0], w1[1] - e2[1], w1[2] - e2[2]], foreT, w), e2), up);
      armX[part] = { up, fore, upper: arm[0] };
    }
    // 軀幹（含乳房、衣服）用連續的位移場：往上從胯下 0 平滑升到肩膀 lift；往前胸口最多；乳房附近再往前往外一點
    const bcs = [-1, 1].map(sd => { const L = sh.prims.filter(p => p.part === 'breast' && !p.cloth && Math.sign(p.bc[0] + p.off[0]) === sd); if (!L.length) return null; const c = [0, 0, 0]; let r = 0; for (const p of L) { for (let i = 0; i < 3; i++) c[i] += (p.bc[i] + p.off[i]) / L.length; r = Math.max(r, p.br); } return { c, r: Math.min(r, 9) + 2 }; });
    const field = (q) => {
      const f = sm((q[2] - C) / (S - C)), fc = sm((q[2] - zW) / (S - zW));
      const d = [0, .3 * br * fc, lift * f];
      for (const [i, b] of bcs.entries()) if (b) { const w = 1 - Math.hypot(q[0] - b.c[0], q[1] - b.c[1], q[2] - b.c[2]) / b.r; if (w > 0) { const ws = sm(w); d[0] += (i ? 1 : -1) * .3 * br * ws; d[1] += .2 * br * ws; } }
      return d;
    };
    /** which：true／'up' 上臂、'hand' 手掌（有另外轉才有）、其他＝前臂。 */
    const armAct = (part, which) => { const X = armX[part], e = SHRUG[part] || [0, 0, 0], jj = m.jolt ? 1 : 0; return [e[0], e[1] + (jj ? -.7 * m.jolt : 0), lift * LIFT[part] + e[2] + (jj ? 1.6 * m.jolt : 0), X ? (which === true || which === 'up' ? X.up : which === 'hand' && X.handX ? X.handX : X.fore) : null]; };
    // 高潮抽搐（m.jolt）：上半身（胸、肩、頭、手、乳房）往上往後猛抽一下，腿不動
    const J = m.jolt || 0, jz = 1.6 * J, jy = -.7 * J;
    /** 一個身體零件這格怎麼動：[dx, dy, dz, 轉動或 null]。 */
    const act = (p, q) => {
      const part = p.part;
      // 長頭髮：肩膀以下那段不跟著頭轉（頭往後仰時，整束長髮像棍子一樣甩到前面、蓋到胯下）——照樣往下垂，只跟著身體動
      if (p.mat === 1 && part !== 'head' && headX && q[2] < S - 3) return [0, jy, hl + jz, null];
      if (part === 'head' || p.mat === 1) return [0, jy, hl + jz, headX];
      if (part === 'armL' || part === 'armR') { const X = armX[part]; return armAct(part, !X ? false : p === X.upper ? 'up' : X.hand && X.hand.has(p) ? 'hand' : false); }
      if (part === 'legs') return null;
      const d = field(q);
      if (J) { const w = Math.max(0, Math.min(1, (q[2] - C) / (S - C))); d[1] += jy * w; d[2] += jz * w; }   // 越上面抽得越多
      d.push(null); return d;
    };
    const body = sh.prims.filter(p => p.mat === 0 && !p.cloth && !p.carve);
    // 脫衣動畫：要移走的那件（T 恤＝外衣；胸罩＝內衣的布 1／2；內褲＝內衣的其他（蕾絲、褲頭））
    const isGone = !anim ? null : anim.kind === 'shirt' ? (p) => p.cloth && !p.under && !p.shoe : anim.kind === 'bra' ? braPiece : pantyPiece;
    let goneMove = null;
    if (anim) {
      const u = anim.u, G = sh.prims.filter(isGone);
      if (anim.kind === 'shirt' && G.length) goneMove = null;   // T 恤整段照 shirtPlan（拿在手上、丟到地上）
      else if ((anim.kind === 'shirt' ? u > .8 : u > .78) || !G.length) goneMove = () => [0, 0, 1000];   // 已經脫掉：移到畫面外
      else if (anim.kind === 'bra') {   // 解開後往下往前掉
        const k = sm((u - .38) / .38);
        goneMove = () => [0, 5 * k, -16 * k];
      } else {   // 內褲：沿大腿往膝蓋方向滑下去
        const k = sm((u - .25) / .5), dir = nrm([.55, .45, -.25]);
        goneMove = () => [dir[0] * 16 * k, dir[1] * 16 * k, dir[2] * 16 * k];
      }
    }
    let botLoC = null;
    const botLo = () => botLoC || (botLoC = (() => { let z = 1e9, floor = 1e9; for (const p of sh.prims) { if (p.garm === 'bot') z = Math.min(z, p.bc[2] + p.off[2]); if (!p.cloth && p.mat === 0) floor = Math.min(floor, p.bc[2] + p.off[2] - p.br); } return { z, floor }; })());   // 下身最低點、地板
    const acts = new Map(), overBreast = new Map();
    for (const p of sh.prims) {
      let a;
      const q = [p.bc[0] + p.off[0], p.bc[1] + p.off[1], p.bc[2] + p.off[2]];
      if (pantsPlan && p.garm === 'bot') { const n = pantsPlan.place(q); a = [n[0] - q[0], n[1] - q[1], n[2] - q[2], null]; }   // 褲子另外脫
      else if (anim && anim.kind === 'shirt' && p.garm === 'bot') {   // 脫外衣時的下身：裙子／褲子往下滑到腳邊、堆在地上（2026-11-29：以前滑一點就不見）
        const k = sm((anim.u - .55) / .3), lo = botLo(), tz = Math.max(.4, lo.floor) + .5 + (q[2] - lo.z) * .12;
        a = [q[0] * .25 * k, 2.5 * k, (tz - q[2]) * k, null];
      } else if (shirtPlan && p.cloth && !p.under && !p.shoe) {   // 脫 T 恤：布照翻折算新位置；袖子先跟上臂，最後拉過頭時收進手裡
        if (p.sleeve && shirtPlan.onArm) a = armAct(p.bc[0] + p.off[0] < 0 ? 'armL' : 'armR', true);   // 袖子：手還在袖子裡就跟著手臂
        else if (p.sleeve) {   // 拉出來以後袖子跟著整件（當成領口那一圈）；剛拉的那段從手臂上滑出來
          const sd = Math.sign(p.bc[0] + p.off[0]) || 1, n = shirtPlan.place(shirtPlan.sleeveQ(sd, q[2]));
          const ar = armAct(sd < 0 ? 'armL' : 'armR', true), onA = [q[0] + ar[0], q[1] + ar[1], q[2] + ar[2]], k = shirtPlan.kPull;
          const m = anim.u < .78 ? lerp(onA, n, k) : n; a = [m[0] - q[0], m[1] - q[1], m[2] - q[2], null];
        }
        else { const n = shirtPlan.place(q); a = [n[0] - q[0], n[1] - q[1], n[2] - q[2], null]; }
      } else if (garPlan && isGone(p)) {
        const n = garPlan.place(q, p);
        if (!n) { const f = field(q); a = [f[0], f[1], f[2], null]; }
        else if (n[2] >= 999 && n[0] === 0) a = [0, 0, 1000, null];
        else a = [n[0] - q[0], n[1] - q[1], n[2] - q[2], null];
        // 解開以後、還沒被抽走之前：胸罩／比基尼上面貼著乳房，跟著乳房一起垂落（同一個軟變形），不是停在原地
        if (anim.kind === 'bra' && anim.u < .62) overBreast.set(p, Math.sign(q[0]) || 1);
      } else if (goneMove && isGone(p)) { const g = goneMove(q), f = field(q); a = [g[0] + f[0], g[1] + f[1], g[2] + f[2], null]; }
      else if (p.sleeve) {   // 袖子：上臂那段跟上臂、前臂那段跟前臂
        const part = p.bc[0] + p.off[0] < 0 ? 'armL' : 'armR';
        a = armAct(part, p.sleeve === 1);
      } else if (p.cloth) {   // 衣服：最近的是上臂才跟手走（袖子），其他照軀幹的位移場（靠近手的下襬、褲頭不會被帶走）
        let best = null, bd = 1e9;
        for (const b of body) { const lb = Math.hypot(q[0] - b.bc[0] - b.off[0], q[1] - b.bc[1] - b.off[1], q[2] - b.bc[2] - b.off[2]) - b.br; if (lb >= bd) continue; const d = H.primDist(b, q[0], q[1], q[2]); if (d < bd) { bd = d; best = b; } }
        const X = best && armX[best.part];
        a = !best ? null : X && best === X.upper ? armAct(best.part, true) : (best.part === 'armL' || best.part === 'armR') ? field(q).concat([null]) : act(best, q);
        if (SOFT && best && best.part === 'breast') overBreast.set(p, Math.sign(best.bc[0] + best.off[0]) || 1);   // 蓋在乳房上的衣服跟著乳房一起軟變形
      } else a = act(p, q);
      if (a) acts.set(p, a);
    }
    if (modePlan) for (const p of sh.prims) {   // 被手壓著／托著的乳房：往上往中間擠、更挺更圓（乳房零件和乳暈一起動）
      if (p.part !== 'breast' || p.cloth) continue;
      const sd = Math.sign(p.bc[0] + p.off[0]) || 1, d = modePlan.push[sd], k = modePlan.round[sd];
      const a = acts.get(p) || [0, 0, 0, null]; acts.set(p, [a[0] + d[0], a[1] + d[1], a[2] + d[2], a[3]]);
      if (k && p.k === 0 && p.r && !p.nip) { p.r = [p.r[0] * (1 - .04 * k), p.r[1] * (1 + .1 * k), p.r[2] * (1 - .05 * k)]; p.br = Math.max(p.br, ...p.r); }   // 前後更凸、上下稍扁＝圓潤挺
    }
    // 脫胸罩：胸罩抽出來以後，胸罩托出來的乳溝線、上乳弧線（braLine）也不見
    if (anim && anim.kind === 'bra' && anim.u > .6) sh.prims = sh.prims.filter(p => !p.braLine);
    for (const [p, a] of acts) {
      p.off = [p.off[0] + a[0], p.off[1] + a[1], p.off[2] + a[2]];
      if (a[3]) p.xf = p.xf ? H.compose(a[3], p.xf) : a[3];
    }
    // 抱胸：前臂橫過去那一條，外衣（T 恤垂下來的布）被手臂壓到後面——不然大胸穿 T 恤時布垂在手臂前面，看起來像手在背後（2026-11-22 使用者）
    //   T 恤從胸口垂下來的布是一條條直的長圓錐：只要跟這條重疊、又凸到手臂前面，就拿掉（手臂蓋住的地方，後面那層布還在）
    // 2026-11-24 站姿抱胸（手沒被其他動作拉走）：穿 T 恤時前臂在布裡面 → 跟生氣抱胸一樣，前臂那一條凸到手臂前面的外衣拿掉
    if (!crossBand && !modePlan && !anim && m.stance === 'cross' && sh._arms && sh._arms.length === 2) {
      const W = sh._arms.map(([, , wr, o]) => [wr[0] + (o ? o[0] : 0), wr[1] + (o ? o[1] : 0), wr[2] + (o ? o[2] : 0)]), E = sh._arms.map(([, el, , o]) => [el[0] + (o ? o[0] : 0), el[2] + (o ? o[2] : 0)]);
      const zA = (W[0][2] + W[1][2]) / 2;
      crossBand = { zLo: zA - 3.2, zHi: zA + 1.6, xMax: Math.max(Math.abs(E[0][0]), Math.abs(E[1][0])) + 1.5, y: Math.min(W[0][1], W[1][1]) - 1.35 };
    }
    if (crossBand) {
      const lim = crossBand.y - .6;
      const span = (p) => p.k === 1 ? [Math.min(p.a[2], p.a[2] + p.ba[2]) + p.off[2], Math.max(p.a[2], p.a[2] + p.ba[2]) + p.off[2]] : [p.bc[2] + p.off[2] - (p.r ? p.r[2] : p.br), p.bc[2] + p.off[2] + (p.r ? p.r[2] : p.br)];
      const front = (p) => p.k === 1 ? Math.max(p.a[1], p.a[1] + p.ba[1]) + p.off[1] + Math.max(p.ra, p.rb) : p.bc[1] + p.off[1] + (p.r ? p.r[1] : p.br);
      sh.prims = sh.prims.filter((p) => {
        if (!p.cloth || p.under || p.sleeve || p.xf || p.part === 'armL' || p.part === 'armR') return true;
        if (Math.abs(p.bc[0] + p.off[0]) > crossBand.xMax) return true;
        const [lo, hi] = span(p); if (hi < crossBand.zLo || lo > crossBand.zHi) return true;
        if (front(p) <= lim) return true;
        overBreast.delete(p); return false;
      });
      // 2026-11-26：露肚臍的短 T＋抱胸——手臂下面只剩下襬那一小條（布被壓到手臂後面了），看起來像飄著一條白線 → 那一小條也拿掉（短 T 看起來就收在手臂後面）
      const outerC = (p) => p.cloth && !p.under && !p.sleeve && !p.shoe && p.part !== 'legs' && p.garm !== 'bot' && p.part !== 'armL' && p.part !== 'armR';   // 整圈（兩側腰旁邊也是）
      const below = sh.prims.filter((p) => outerC(p) && span(p)[1] < crossBand.zLo + 2.4);   // 前臂中心（zLo＋3.2）往下一點以下的布
      if (below.length && Math.min(...below.map((p) => span(p)[0])) > crossBand.zLo - 4.5) { const rm = new Set(below); sh.prims = sh.prims.filter((p) => !rm.has(p)); }
    }
    // 腿軟／大腿打開（手指插入的反應）：上半身整個往下 drop、腳底不動 → 膝蓋往前往外彎；大腿往外打開 open（腳往外移一點）
    if (!anim && m.fg && (m.fg.drop || m.fg.dropFrac || m.fg.open)) {
      const d = (m.fg.drop || 0) + (m.fg.dropFrac || 0) * Math.max(0, (P.hipz - .9) - P.ankle - 7), op = m.fg.open || 0;   // dropFrac：沉到屁股著地（癱坐）
      const L = (sh._legs || []).map(([h, k, a, sd, o]) => { const mv = (q) => o ? [q[0] + o[0], q[1] + o[1], q[2] + o[2]] : q; return { h: mv(h), k: mv(k), a: mv(a) }; });
      if (L.length === 2) {
        const cx0 = (L[0].h[0] + L[1].h[0]) / 2, sub = (a, c) => [a[0] - c[0], a[1] - c[1], a[2] - c[2]], len = (v) => Math.hypot(v[0], v[1], v[2]);
        const shift = (X, v) => ({ R: X.R, t: [X.t[0] + v[0], X.t[1] + v[1], X.t[2] + v[2]] });
        const legs = L.map((g) => {
          // 癱坐（dropFrac）：M 字腿——腳往前放到屁股前面、膝蓋往上往外立起來（不是青蛙腿往兩邊攤平）
          const km = Math.min(1, m.fg.dropFrac || 0), kneel = km > 0 && m.sitK === 'kneel';
          // 2026-11-24 使用者：M 字坐（腳放身體前面兩側、膝蓋往外上立開）／跪坐（鴨子坐：膝蓋跪在前面地上、小腿往後外摺）各一組
          const sd = Math.sign(g.h[0] - cx0) || 1, h2 = [g.h[0] + sd * .2 * op, g.h[1], g.h[2] - d];
          const l1 = len(sub(g.k, g.h)), l2 = len(sub(g.a, g.k));
          let k2, a2;
          if (kneel) {
            // 膝蓋：從站著（照 IK 彎）慢慢到跪在前面的地上；小腿沿地板往後外摺（腳在屁股兩側）
            const kz = 2.6, dzK = Math.max(-l1 + .5, kz - h2[2]), hor = Math.sqrt(Math.max(0, l1 * l1 - dzK * dzK)), hd = nrm([sd * .3, 1, 0]);
            const kK = [h2[0] + hd[0] * hor, h2[1] + hd[1] * hor, h2[2] + dzK], aK = [kK[0] + sd * l2 * .5, kK[1] - l2 * .86, kz - .6];
            const kS = [g.k[0], g.k[1], g.k[2] - d * .5], aS = g.a;   // 站著還沒坐下去那一端（往下沉一半時膝蓋先往前彎）
            const u = km * km * (3 - 2 * km);
            k2 = [kS[0] + (kK[0] - kS[0]) * u, kS[1] + (kK[1] - kS[1]) * u, kS[2] + (kK[2] - kS[2]) * u];
            const dK = nrm(sub(k2, h2)); k2 = [h2[0] + dK[0] * l1, h2[1] + dK[1] * l1, h2[2] + dK[2] * l1];   // 大腿長度不變
            const at = [aS[0] + (aK[0] - aS[0]) * u, aS[1] + (aK[1] - aS[1]) * u, aS[2] + (aK[2] - aS[2]) * u], dA = nrm(sub(at, k2));
            a2 = [k2[0] + dA[0] * l2, k2[1] + dA[1] * l2, k2[2] + dA[2] * l2];
          } else {
            a2 = [g.a[0] + sd * (1.1 * op * (1 - .45 * km) + 2.5 * km), g.a[1] + 6.5 * km, g.a[2]];   // M 字：腳放到屁股前面兩側（近一點，膝蓋才立得起來）
            const D = sub(a2, h2), dl = Math.max(Math.abs(l1 - l2) + .1, Math.min(l1 + l2 - .02, len(D))), dir = nrm(D);
            const aa = (l1 * l1 - l2 * l2 + dl * dl) / (2 * dl), hh = Math.sqrt(Math.max(0, l1 * l1 - aa * aa)), pole = nrm([sd * ((.35 + op) * (1 - km) + .8 * km), 1 - .6 * km, 1.5 * km]);   // 膝蓋往上立、再往外開
            const pd = pole[0] * dir[0] + pole[1] * dir[1] + pole[2] * dir[2], n = nrm([pole[0] - dir[0] * pd, pole[1] - dir[1] * pd, pole[2] - dir[2] * pd]);
            k2 = [h2[0] + dir[0] * aa + n[0] * hh, h2[1] + dir[1] * aa + n[1] * hh, h2[2] + dir[2] * aa + n[2] * hh];
          }
          const thigh = shift(H.about(rotTo(sub(g.k, g.h), sub(k2, h2), 1), g.h), sub(h2, g.h));
          const shin = shift(H.about(rotTo(sub(g.a, g.k), sub(a2, k2), 1), g.k), sub(k2, g.k));
          return { sd, g, thigh, shin, foot: { R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: sub(a2, g.a) } };
        });
        for (const p of sh.prims) {
          const q = [p.bc[0] + p.off[0], p.bc[1] + p.off[1], p.bc[2] + p.off[2]];
          const onLeg = p.part === 'legs' || (p.cloth && (p.garm === 'bot' || p.bik === 'bot' || p.under) && q[2] < Math.min(legs[0].g.h[2], legs[1].g.h[2]) - 1.5);
          if (!onLeg) { if (p.xf) p.xf = { R: p.xf.R, t: [p.xf.t[0], p.xf.t[1], p.xf.t[2] - d] }; else p.off = [p.off[0], p.off[1], p.off[2] - d]; continue; }   // 有轉動的零件（手臂 IK、頭）：往下沉要加在世界座標，不能加在轉過的 off 裡
          const lg = legs[(Math.sign(q[0] - cx0) || 1) === legs[0].sd ? 0 : 1];
          const X = q[2] < lg.g.a[2] + .8 ? lg.foot : q[2] > lg.g.k[2] ? lg.thigh : lg.shin;
          p.xf = p.xf ? H.compose(X, p.xf) : X;
        }
        for (const st of sh.areolaStamps || []) st.q = [st.q[0], st.q[1], st.q[2] - d];
      }
    }
    // 2026-11-26 使用者：站姿多種＋聊天時腳的動作（不耐煩會敲地板）。m.posture：
    //   normal 普通（原本的稍息）、sexy 性感（屁股往站的那隻腳推、另一隻腳交叉到前面）、casual 大剌剌（兩腳大開、重心左右換）、
    //   impatient 不耐煩（重心在一隻腳、另一隻腳腳尖一直敲地板）、happy 快樂（一隻腳往後勾起來晃）、shy 害羞（內八、膝蓋靠攏、腳尖轉來轉去）。
    //   兩條腿照 2 骨 IK 重擺：上半身整個平移 B、每隻腳給腳踝位移＋腳尖轉向（yaw 往外為正）＋腳尖上下（pitch 往上為正，以鞋跟著地點為軸）。
    //   m.legAnim（呼吸、說話那兩組）才有循環動作；其他動作（被摸、生氣…）用同一個站姿但不動。
    const PZ = !anim && !m.fg ? (m.posture && m.posture !== 'normal' ? m.posture : m.relaxedStand && m.legAnim && !m.mode ? 'relaxed' : null) : null;
    if (PZ && (sh._legs || []).length === 2) {
      const ph = m.legAnim ? (m.ph || 0) : 0, sn1 = Math.sin(ph), q4 = (((4 * ph) / (2 * Math.PI)) % 1 + 1) % 1;
      const tap = m.legAnim ? 18 * Math.sin(Math.PI * Math.min(1, q4 / .62)) * (q4 < .62 ? 1 : 0) : 0;   // 一圈敲 4 下：腳尖抬起、啪一聲放下
      // W＝站的那隻腳（畫面右邊、x＞0）、R＝放鬆的那隻（x＜0，原本腳踝高 .9、往前 .6）
      const PS = {   // B 平移、roll 骨盆側傾（度，負＝站的那邊屁股往上）；腳踝位移是相對原本站姿
        relaxed:   { B: [1.35 + .45 * sn1, 0, -.65], roll: -4.5 - .8 * sn1, W: { a: [.2, 0, 0], yaw: 5 }, R: { a: [-1.3, 1.8, -.65], yaw: 12, pole: [-.25, 1, 0] } },
        sexy:      { B: [1.9 + .35 * sn1, 0, -.4], roll: -6 - 1.2 * sn1, W: { a: [-.4, .2, 0], yaw: 14 }, R: { a: [4.6, 2.4, .2], yaw: -20, pole: [-.5, 1, 0] } },
        casual:    { B: [.6 * sn1, 0, -1.3], roll: 2 * sn1, W: { a: [4.4, -.4, 0], yaw: 26 }, R: { a: [-4.4, -.8, -.9], yaw: 26, pole: [.4, 1, 0] } },
        impatient: { B: [1.5, 0, -.3], roll: -4.5, W: { a: [-.4, 0, 0], yaw: 12 }, R: { a: [-1.2, 2.2, -.9], yaw: 34, pitch: tap * 1.7 } },   // 腳尖往外轉一點，正面才看得到腳尖抬起來
        happy:     { B: [-.6, 0, .2 + .3 * Math.abs(sn1)], roll: 2.5 * sn1, W: { a: [-.6, 0, 0], yaw: 8 }, R: { a: [1.4, -3.2, 6.6 + 1.1 * sn1], yaw: 0, pole: [.2, 1, 0] } },
        shy:       { B: [0, 0, -1.0], roll: 0, W: { a: [1.7, .3, 0], yaw: -28, pole: [-1, 1, 0] }, R: { a: [-1.7, .6, -.9], yaw: -28 + 10 * sn1, pole: [-1, 1, 0], pitch: -5 } },
      }[PZ];
      if (PS) {
        const B = PS.B, sub = (a, c) => [a[0] - c[0], a[1] - c[1], a[2] - c[2]], len = (v) => Math.hypot(v[0], v[1], v[2]), add = (a, c) => [a[0] + c[0], a[1] + c[1], a[2] + c[2]];
        const shift = (X, v) => ({ R: X.R, t: [X.t[0] + v[0], X.t[1] + v[1], X.t[2] + v[2]] });
        const axisRot = (ax, deg) => { const [x, y, z] = nrm(ax), a = deg * Math.PI / 180, c = Math.cos(a), s2 = Math.sin(a), t = 1 - c; return [c + t * x * x, t * x * y - s2 * z, t * x * z + s2 * y, t * x * y + s2 * z, c + t * y * y, t * y * z - s2 * x, t * x * z - s2 * y, t * y * z + s2 * x, c + t * z * z]; };
        const L = sh._legs.map(([h, k, a, sd, o]) => { const mv = (q) => o ? [q[0] + o[0], q[1] + o[1], q[2] + o[2]] : q; return { h: mv(h), k: mv(k), a: mv(a) }; });
        const cx0 = (L[0].h[0] + L[1].h[0]) / 2, hipC = [cx0, (L[0].h[1] + L[1].h[1]) / 2, (L[0].h[2] + L[1].h[2]) / 2];
        const BX = shift(H.about(H.rotY(PS.roll || 0), hipC), B), BXp = (q) => { const v = H.mulV(BX.R, q); return [v[0] + BX.t[0], v[1] + BX.t[1], v[2] + BX.t[2]]; };   // 上半身：繞骨盆中心側傾再平移
        const upperX = (q, part) => {
          if (PZ !== 'relaxed') return BX;
          const w = /^arm|head|hair/.test(part || '') ? 1 : sm((q[2] - hipC[2] - 2) / Math.max(1, zW - hipC[2] + 4));
          return H.compose(H.about(H.rotY(-PS.roll * 1.45 * w), BXp([0, 0, zW])), BX);
        };
        const legs = L.map((g) => {
          const sd = Math.sign(g.h[0] - cx0) || 1, S = sd > 0 ? PS.W : PS.R;
          const h2 = BXp(g.h), a2 = add(g.a, S.a || [0, 0, 0]), l1 = len(sub(g.k, g.h)), l2 = len(sub(g.a, g.k));
          // 膝蓋：2 骨 IK，往 pole 方向彎（預設往前、微微往外）
          const D = sub(a2, h2), dl = Math.max(Math.abs(l1 - l2) + .1, Math.min(l1 + l2 - .02, len(D))), dir = nrm(D);
          const aa = (l1 * l1 - l2 * l2 + dl * dl) / (2 * dl), hh = Math.sqrt(Math.max(0, l1 * l1 - aa * aa)), pole = nrm(S.pole ? [S.pole[0] * sd, S.pole[1], S.pole[2]] : [sd * .15, 1, 0]);
          const pd = pole[0] * dir[0] + pole[1] * dir[1] + pole[2] * dir[2], nn = nrm([pole[0] - dir[0] * pd, pole[1] - dir[1] * pd, pole[2] - dir[2] * pd]);
          const k2 = [h2[0] + dir[0] * aa + nn[0] * hh, h2[1] + dir[1] * aa + nn[1] * hh, h2[2] + dir[2] * aa + nn[2] * hh];
          const a3 = [h2[0] + dir[0] * dl, h2[1] + dir[1] * dl, h2[2] + dir[2] * dl];   // 搆不到時腳踝停在伸直的地方
          const thigh = shift(H.about(rotTo(sub(g.k, g.h), sub(k2, h2), 1), g.h), sub(h2, g.h));
          const shin = shift(H.about(rotTo(sub(g.a, g.k), sub(a3, k2), 1), g.k), sub(k2, g.k));
          // 腳：先以鞋跟著地點為軸上下（敲地板），再以腳踝為軸轉腳尖方向，最後搬到新的腳踝
          const heelPt = [g.a[0], g.a[1] - 1.8, .1], lat = [1, 0, 0];
          let Rp = axisRot(lat, S.pitch || 0); if ((S.pitch || 0) && H.mulV(Rp, [0, 1, 0])[2] < 0) Rp = axisRot(lat, -(S.pitch || 0));   // 往上＝腳尖抬起
          const pitchX = H.about(Rp, heelPt), yawX = H.about(axisRot([0, 0, 1], -sd * (S.yaw || 0)), g.a);
          const foot = shift(H.compose(yawX, pitchX), sub(a3, g.a));
          return { sd, g, thigh, shin, foot };
        });
        for (const p of sh.prims) {
          const q = [p.bc[0] + p.off[0], p.bc[1] + p.off[1], p.bc[2] + p.off[2]];
          const onLeg = p.part === 'legs' || (p.cloth && (p.garm === 'bot' || p.bik === 'bot' || p.under) && q[2] < Math.min(legs[0].g.h[2], legs[1].g.h[2]) - 1.5);
          if (!onLeg) { const X = upperX(q, p.part); p.xf = p.xf ? H.compose(X, p.xf) : X; continue; }
          const lg = legs[(Math.sign(q[0] - cx0) || 1) === legs[0].sd ? 0 : 1];
          const X = q[2] < lg.g.a[2] + .8 ? lg.foot : q[2] > lg.g.k[2] ? lg.thigh : lg.shin;
          p.xf = p.xf ? H.compose(X, p.xf) : X;
        }
        for (const st of sh.areolaStamps || []) st.q = app(upperX(st.q, 'chest'), st.q);
      }
    }
    // 乳房軟變形（同 droom 揉乳房的 kw：零件的每一點照「從根部往下多遠」推，根部 0、下緣全推；在 primDist 裡反推回去算距離）
    const softRoot = {};
    if (SOFT) for (const sd of [-1, 1]) {
      const L = sh.prims.filter(p => p.part === 'breast' && !p.cloth && !p.xf && (Math.sign(p.bc[0] + p.off[0]) || 1) === sd);
      if (!L.length) continue;
      let top = -1e9, bot = 1e9, cx = 0, cy = 0;
      for (const p of L) {
        const z = p.bc[2] + p.off[2], h = p.k === 0 && p.r ? p.r[2] : p.br * .6;
        top = Math.max(top, z + h); bot = Math.min(bot, z - h); cx += (p.bc[0] + p.off[0]) / L.length; cy += (p.bc[1] + p.off[1]) / L.length;
      }
      const o = SOFT[sd], ow = SOFTW && SOFTW[sd], g = Math.hypot(o[0], o[1], o[2]) + (ow ? Math.hypot(ow[0], ow[1], ow[2]) : 0);
      if (top - bot < 1 || g < .01) continue;
      softRoot[sd] = { root: [cx, cy, top], L: top - bot, o };
      // 2026-11-22 使用者：胸罩／比基尼不會變形——罩杯的布不跟著乳房軟變形（不拉長、不波浪），整片硬硬地跟著底下的肉走；
      //   上胸波浪只到罩杯上緣為止（不然上胸的肉往前鼓、蓋掉三角形上半，看起來像罩杯變形）
      const cup = [...overBreast].filter(([p, s2]) => s2 === sd && !p.xf && braPiece(p)).map(([p]) => p);
      let wl = .55, cupO = null;
      if (cup.length) {
        let cTop = -1e9, cBot = 1e9;
        for (const p of cup) { const z = p.bc[2] + p.off[2]; cTop = Math.max(cTop, z); cBot = Math.min(cBot, z); }
        const L0 = top - bot, tTop = (top - cTop) / L0, tIn = Math.max(0, Math.min(1, (top - (cTop + (cBot - cTop) * .7)) / L0)), w = tIn * tIn * (3 - 2 * tIn);
        wl = Math.max(.12, Math.min(.55, tTop));
        cupO = [o[0] * w, o[1] * w, o[2] * w];   // 罩杯＝罩杯裡偏下那一點的肉移多少，整片就移多少
      }
      softRoot[sd].wl = wl;
      const put = (p) => { p.kw = { root: [cx - p.off[0], cy - p.off[1], top - p.off[2]], f: [0, 0, -1], L: top - bot, o, wv: ow || null, wl }; p.br += g; };
      for (const p of L) put(p);
      for (const [p, s2] of overBreast) if (s2 === sd && !p.xf) {
        if (cupO && braPiece(p)) { p.off = [p.off[0] + cupO[0], p.off[1] + cupO[1], p.off[2] + cupO[2]]; continue; }
        put(p);
      }
    }
    // 2026-11-23 使用者：中間的乳溝也會晃——胸罩托出來的乳溝線、內側上乳弧（braLine）、乳溝縫（MARK 線）原本黏在軀幹上不動
    //   → 跟著乳房同一個軟變形：靠中線的取兩顆的平均，偏一邊的跟那一顆
    if (softRoot[-1] || softRoot[1]) {
      const any = softRoot[-1] || softRoot[1], avg = (a, b) => a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] : a || b;
      for (const p of sh.prims) {
        if (p.kw || p.xf || p.cloth || p.mat !== 2 || !(p.braLine || p.crease === 3)) continue;
        const x = p.bc[0] + p.off[0], z = p.bc[2] + p.off[2];
        if (z > any.root[2] + 1.5 || z < any.root[2] - any.L - 1) continue;
        const sd = Math.abs(x) < .6 ? 0 : Math.sign(x), sr = sd ? softRoot[sd] || any : any;
        const o = sd ? sr.o : avg(softRoot[-1] && softRoot[-1].o, softRoot[1] && softRoot[1].o);
        const ow = !SOFTW ? null : sd ? SOFTW[sd] : avg(SOFTW[-1], SOFTW[1]);
        p.kw = { root: [sr.root[0] - p.off[0], sr.root[1] - p.off[1], sr.root[2] - p.off[2]], f: [0, 0, -1], L: sr.L, o, wv: ow || null, wl: sr.wl };
        p.br += Math.hypot(o[0], o[1], o[2]) + (ow ? Math.hypot(ow[0], ow[1], ow[2]) : 0);
      }
    }
    for (const st of sh.areolaStamps || []) {
      const sd = Math.sign(st.q[0]) || 1, d = modePlan ? modePlan.push[sd] : [0, 0, 0], k = modePlan ? modePlan.round[sd] : 0;
      const sr = softRoot[sd];   // 乳暈印子：照同一個軟變形往前推（kw 是反推，這裡正推）
      let e = [0, 0, 0];
      if (sr) { const t = Math.max(0, Math.min(1, (sr.root[2] - st.q[2]) / sr.L)), w = t * t * (3 - 2 * t); e = [sr.o[0] * w, sr.o[1] * w, sr.o[2] * w]; }
      st.q = [st.q[0] + sd * .3 * br + d[0] + e[0], st.q[1] + .45 * br + d[1] + .25 * k + e[1], st.q[2] + lift * .75 + d[2] + e[2]];
    }
    // 彎腰／往後仰（m.bend 度，正＝往前彎）：腰以上整個上半身（含手、頭、頭髮、衣服、乳房）繞腰轉；從腰往上 7 格內漸增，腿不動
    if (m.bend) {
      // 2026-11-24 癱坐往後靠：身體已經往下沉 dS → 轉軸跟著下來；手臂（撐地）整隻跟著上半身轉（不然上下段轉得不一樣會斷開）
      const colK = m.fg && (m.fg.kind === 'cd' || m.fg.kind === 'cs' || m.fg.kind === 'cq');
      const dS = colK ? (m.fg.drop || 0) + (m.fg.dropFrac || 0) * Math.max(0, (P.hipz - .9) - P.ankle - 7) : 0;
      const piv = [0, 0, zW - 1 - dS], wOf = (z) => sm((z - (zW - dS - 4)) / 7), T = (w) => H.about(H.rotX(-m.bend * w), piv);
      for (const p of sh.prims) {
        if (p.part === 'legs') continue;
        const w = colK && (p.part === 'armL' || p.part === 'armR') ? 1 : wOf(p.bc[2] + p.off[2] - (colK && p.xf ? dS : 0)); if (w <= 0) continue;
        const X = T(w); p.xf = p.xf ? H.compose(X, p.xf) : X;
      }
      for (const st of sh.areolaStamps || []) { const w = wOf(st.q[2]); if (w > 0) st.q = app(T(w), st.q); }
    }
    // 2026-11-23 使用者：手在後面就不要疊出來——一手伸進衣服摸奶（fg w1）：衣襬以上那段前臂和手在 T 恤裡面，
    //   外衣那層不畫它（drawFrame 看 inCloth），不然手從布面穿出來一條條深色；上臂、衣襬下面那段照舊在外面
    if (!anim && m.fg && m.fg.kind === 'w1' && armX.armL) {
      const Wp = (p) => { const q = [p.bc[0] + p.off[0], p.bc[1] + p.off[1], p.bc[2] + p.off[2]]; return p.xf ? app(p.xf, q) : q; };
      const top = sh.prims.filter(p => p.cloth && !p.under && !p.bik && p.garm !== 'bot' && !p.sleeve && p.part !== 'armL' && p.part !== 'armR' && p.part !== 'legs' && p.part !== 'head');
      if (top.length) {
        let hem = 1e9; for (const p of top) hem = Math.min(hem, Wp(p)[2]);
        for (const p of sh.prims) if (p.part === 'armL' && !p.cloth && p !== armX.armL.upper && Wp(p)[2] > hem + .5) p.inCloth = 1;
      }
    }
    // 像素手：前臂（a 點＝手肘的那根錐）變形後的世界座標 → 手腕 w、往指尖的方向 d；drawFrame 投影到畫面貼手
    sh._hands = [];
    for (const [shJ, el, wr] of sh._arms || []) {
      const part = shJ[0] < 0 ? 'armL' : 'armR';
      const fo = sh.prims.filter(p => p.part === part && p.k === 1 && !p.cloth && Math.abs(p.a[0] - el[0]) + Math.abs(p.a[1] - el[1]) + Math.abs(p.a[2] - el[2]) < 1e-3).sort((x, y) => (y.L2 || 0) - (x.L2 || 0))[0];   // 從手肘開始最長那根（不是前臂肌肉的小段）
      if (!fo) continue;
      const Wq = (q) => { const v = [q[0] + fo.off[0], q[1] + fo.off[1], q[2] + fo.off[2]]; return fo.xf ? app(fo.xf, v) : v; };
      const w = Wq([fo.a[0] + fo.ba[0], fo.a[1] + fo.ba[1], fo.a[2] + fo.ba[2]]), e = Wq(fo.a);
      const g = handSet[part] ? handG[part] : modePlan && modePlan.hands && modePlan.hands[part] ? 'flat' : m.stance === 'cross' || m.stance === 'back' ? 'none' : handG[part];   // 站姿抱胸／放背後：手塞在手臂下／身體後面
      sh._hands.push({ part, w, d: nrm([w[0] - e[0], w[1] - e[1], w[2] - e[2]]), g, r: fo.rb, hide: !!fo.inCloth });
    }
  }

  /** droom 的部位標記色 → 房間黑影配色（白邊→深線；乳暈乳頭→淡淡的印子；摺線→身體色）。 */
  function shade(px) {
    for (let i = 0; i < px.length; i += 4) {
      if (!px[i + 3]) continue;
      const r = px[i], g = px[i + 1], b = px[i + 2];
      let o = null;
      if (r === 240 && g === 240 && b === 240) o = [30, 24, 40];   // 手腳疊在身體前面的邊：深色
      else if (r === 150 && g === 100 && b === 128) o = [72, 58, 84];
      else if (r === 205 && g === 150 && b === 175) o = [88, 72, 100];
      else if ((r === 90 && g === 60 && b === 60) || (r === 110 && g === 75 && b === 75)) o = [51, 45, 64];
      else if (r === 70 && g === 44 && b === 52) o = [51, 49, 64];   // 2026-11-26 肚臍：黑影裡看不出差別，肉色模式（skinPass）認得出來
      if (o) { px[i] = o[0]; px[i + 1] = o[1]; px[i + 2] = o[2]; }
    }
  }
  /**
   * 2026-11-25 使用者（測試）：黑影人改肉色＋一階陰影（卡通著色：亮面一色、背光面深一色）。doll._skin＝[r,g,b] 才做。
   * 身體那層（shade 之後）：身體色／加深的手臂色 → 肉色；照深度圖算表面朝向（光從左上前方來），背光面用深一階的肉色；
   * 前後疊的地方（深度跳很大）和外框畫深咖啡線；乳暈、乳頭換成粉色系。頭髮（另外畫一層頭髮當遮罩）不動。
   */
  /** 2026-11-25 陰影色（使用者：陰影也去學一下）：像素畫的「色相偏移」——不是單純變暗。亮→暗時色相往紅／紫偏（膚色 25° 左右 → 約 12°）、
   *  彩度稍微提高、明度降約 16%（SLYNYRD 調色盤：越亮越暖、暗色彩度高一點、彩度不到 0 也不到 100）。回傳 [r,g,b]。 */
  function skinShadow(c, dv = .84, dh = -13, ds = 1.28) {
    const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = !d ? 0 : mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360;
    const v = mx * dv, sat = Math.min(.85, Math.max(.08, (mx ? d / mx : 0) * ds)), hh = ((h + dh) % 360 + 360) % 360;
    const C = v * sat, X = C * (1 - Math.abs((hh / 60) % 2 - 1)), m = v - C, sx = Math.floor(hh / 60);
    const [r1, g1, b1] = [[C, X, 0], [X, C, 0], [0, C, X], [0, X, C], [X, 0, C], [C, 0, X]][sx % 6];
    return [Math.round((r1 + m) * 255), Math.round((g1 + m) * 255), Math.round((b1 + m) * 255)];
  }
  /**
   * 2026-11-25 使用者：黑影人改肉色＋一階陰影（卡通著色：亮面一色、背光面深一色）。doll._skin＝[r,g,b] 才做。回傳每格明暗（1 亮、2 暗、0 不是皮膚）。
   * 第二版（使用者：陰影去學一下）：
   *  ① 光從左上前方，形體陰影照表面朝向（背光那面暗）；② 加「投影」：下巴下面的脖子、乳房下緣、手臂擋住的身體、頭髮蓋住的肩膀
   *    ——從每格往光的方向在深度圖上走，前面有東西擋（比光線高）就是陰影；③ 陰影色用色相偏移（skinShadow）；
   *  ④ 陰影要成塊：上下左右多數跟自己不同階的孤立點併過去（不要雜點、不要一格一格的鋸齒）。深度跳很大的前後疊：遠的那邊用陰影色（不描黑線）。
   */
  function skinPass(px, depth, W, Hh, hairMask, skin, scale, ex) {
    // 2026-11-29 使用者（3× 交接，先做胸部）：只用原膚色＋一階暗色。陰影涵蓋脖子、肩、胸廓、軀幹、乳房；
    //   保留鎖骨線（下面窄窄一道陰影）；乳房外側、下緣淡淡一條輪廓（不畫整圈）；拿掉兩乳之間一路長到胸口的大塊陰影。
    //   做法：表面朝向改用「同一塊表面（乳房／身體分開、不跨前後疊）上一個窗格的平面擬合」算坡度（窗格約 1.3 人偶單位，2×／3× 一樣大），
    //   光從左上前方、正面朝前的面一定亮（以前門檻剛好卡在正面，稍微往右斜就暗＝胸口一大塊）；投影只算下巴、乳房、手臂那種大凸出。
    ex = ex || {};
    const SK = skin, SH = skinShadow(SK), SH2 = skinShadow(SH, .86, -8, 1.12);   // SH2：乳房下面貼著胸廓那道更深的陰影
    const AR = [Math.round(SK[0] * .86), Math.round(SK[1] * .6), Math.round(SK[2] * .62)], NP = [Math.round(SK[0] * .78), Math.round(SK[1] * .5), Math.round(SK[2] * .54)];
    const AR2 = skinShadow(AR, .86, -6, 1.1), NAV = skinShadow(SK, .72, -16, 1.4);   // 肚臍：比陰影再深一點
    const near = (i, c, t) => Math.abs(px[i] - c[0]) <= t && Math.abs(px[i + 1] - c[1]) <= t && Math.abs(px[i + 2] - c[2]) <= t;
    const n = W * Hh, kind = new Uint8Array(n);   // 0 不管、1 皮膚、2 線、3 乳暈、4 乳頭、5 肚臍
    const line = new Uint8Array(n);   // 1 鎖骨等摺線、2 乳房輪廓（外側／下緣）：畫成陰影色
    const bust = ex.bust || null, crease = ex.crease || null, head = ex.head || null;
    for (let k = 0; k < n; k++) {
      const i = k * 4; if (!px[i + 3]) continue;
      // 身體色一律換（頭髮遮罩只用來分頭髮跟輪廓線：兩個顏色幾乎一樣）
      if (near(i, [51, 45, 64], 3) || near(i, [34, 30, 42], 3)) kind[k] = 1;
      else if (near(i, [134, 112, 152], 3)) { kind[k] = 1; line[k] = 2; }
      else if (near(i, [51, 49, 64], 1)) kind[k] = 5;   // 肚臍
      else if (near(i, [72, 58, 84], 3) || near(i, [48, 38, 55], 3)) kind[k] = 3;
      else if (near(i, [88, 72, 100], 3) || near(i, [58, 48, 66], 3)) kind[k] = 4;
      else if (!(hairMask && hairMask[k]) && (near(i, [30, 24, 40], 3) || near(i, [33, 27, 45], 3) || near(i, [20, 16, 26], 3) || near(i, [45, 39, 58], 3) || near(i, [40, 34, 52], 3) || near(i, [35, 29, 46], 3))) kind[k] = 2;
      if (crease && crease[k] && kind[k] === 1) line[k] = 1;
    }
    // render 的 depth＝世界單位 /32 → 乘回 32；畫面一格＝1/scale 世界單位
    // depth 裡混了高度（往下一格就淺 1/scale）：D＝depth×32＋y/scale 才是真的「離鏡頭多近」（直立的面 D 不變）；D 的 1 單位＝世界前後 1/1.65
    const JUMP = 1.6, K = scale || 2, L = (() => { const v = [-.3, -.6, .74], m = Math.hypot(...v); return v.map((x) => x / m); })();   // 光從左上前方、偏上面（乳房下緣、下巴下面才有陰影；側面不會一大片）
    const D = new Float32Array(n).fill(-1e9);
    for (let k = 0; k < n; k++) if (kind[k] && Number.isFinite(depth[k])) D[k] = depth[k] * 32 + Math.floor(k / W) / K;
    const seg = new Uint8Array(n);   // 1 身體、2 乳房（坡度不跨這條界線抹）
    for (let k = 0; k < n; k++) if (kind[k]) seg[k] = bust && bust[k] >= 1 && bust[k] <= 3 && !(ex.arm && ex.arm[k]) ? 2 : 1;
    // 2026-11-29 第二版（使用者：上胸輪廓不對）：上胸不畫輪廓線、不因為旁邊疊著乳房就變暗（上緣跟胸口是平順接上去的）
    // 左右兩顆的分界：兩邊乳暈中心的中點（畫布中線分兩邊先找）；只看得到一邊（另一邊被手臂擋住）就用畫布中線
    const arS = [[0, 0, 0], [0, 0, 0]];
    for (let k = 0; k < n; k++) if (kind[k] === 3 || kind[k] === 4) { const q = arS[k % W < W / 2 ? 0 : 1]; q[0] += k % W; q[1] += Math.floor(k / W); q[2]++; }
    const arMin = Math.max(3, Math.round(.6 * K * K)), arOk = [arS[0][2] >= arMin, arS[1][2] >= arMin];
    const arX = arOk[0] && arOk[1] ? (arS[0][0] / arS[0][2] + arS[1][0] / arS[1][2]) / 2 : W / 2;
    // 「上胸」＝每邊乳房由上往下的前 55%（用乳房自己的高度：木瓜型乳暈很低，不能用乳暈切）
    const bTop = [1e9, 1e9], bBot = [-1, -1];
    for (let k = 0; k < n; k++) if (kind[k] && bust && bust[k] >= 1 && bust[k] <= 3) { const sd = k % W < arX ? 0 : 1, y = Math.floor(k / W); if (y < bTop[sd]) bTop[sd] = y; if (y > bBot[sd]) bBot[sd] = y; }
    const upper = (x, y) => { const sd = x < arX ? 0 : 1; return bBot[sd] >= 0 && y < bTop[sd] + .55 * (bBot[sd] - bTop[sd]); };
    // 2026-11-29 第五版（使用者：巨乳陰影不對，乳房是圓的、要飽滿）：深度圖在大乳房正面一大片太平，只有最底下轉暗＝像扁的圓盤。
    //   乳房改用「橢球」朝向：每邊以乳暈中心為球心，往外／往內／往上／往下各用乳房邊界當半徑，n＝(u, v, √(1−u²−v²))；
    //   明暗交界就是一道順著球面的弧（下緣、離光那側的月牙），亮面在中間偏左上。
    //   橫向用「這一列」乳房的左右邊界（木瓜型乳暈長在外側底下，拿乳暈當球心內側會整片暗）；上下以乳暈高度為中心、到乳房上下緣。
    const rowA = [new Int16Array(Hh).fill(-1), new Int16Array(Hh).fill(-1)], rowB = [new Int16Array(Hh).fill(-1), new Int16Array(Hh).fill(-1)];
    for (let k = 0; k < n; k++) if (seg[k] === 2) { const x = k % W, y = Math.floor(k / W), sd = x < arX ? 0 : 1; if (rowA[sd][y] < 0 || x < rowA[sd][y]) rowA[sd][y] = x; if (x > rowB[sd][y]) rowB[sd][y] = x; }
    const ell = [null, null];
    for (let sd = 0; sd < 2; sd++) {
      let sy = 0, c = 0;
      for (let k = 0; k < n; k++) if ((kind[k] === 3 || kind[k] === 4) && (k % W < arX ? 0 : 1) === sd) { sy += Math.floor(k / W); c++; }
      if (c < arMin || bBot[sd] < 0) continue;   // 那邊乳暈被擋住：不套球形（照深度圖）
      const cy = sy / c, m = 1.5 * K;
      ell[sd] = { cy, rU: Math.max(m, cy - bTop[sd] + .5), rD: Math.max(m, bBot[sd] - cy + .5) };
    }
    const ellN = (x, y) => {
      const sd = x < arX ? 0 : 1, e = ell[sd], a0 = rowA[sd][y], b0 = rowB[sd][y]; if (!e || a0 < 0) return null;
      const half = Math.max(1.5 * K, (b0 - a0 + 1) / 2), dy = y + .5 - e.cy, v = dy / (dy > 0 ? e.rD : e.rU);
      let u = (x + .5 - (a0 + b0 + 1) / 2) / half;
      if (v < 0) u *= 1 + .6 * v;   // 上半：往胸口平順接上去，側面朝向收小（不要內側一條暗長到上緣）
      const q = u * u + v * v;
      const z = Math.sqrt(Math.max(0, 1 - Math.min(1, q))), mm = Math.hypot(u, v, z) || 1;
      return [u / mm, v / mm, z / mm];
    };
    const R = Math.max(2, Math.round(1.3 * K)), ST = R >= 4 ? 2 : 1, LIT = .45, LIT_B = .42;
    const LB = (() => { const v = [-.32, -.5, .8], m = Math.hypot(...v); return v.map((x) => x / m); })();   // 乳房：左上前方（月牙在右下）   // 乳房門檻高一點：下面那一彎轉到背光（看得出圓）
    const tone = new Uint8Array(n);   // 1 亮、2 暗
    // 投影：往光的方向（畫面上左上）一格一格走，光線每走一格往鏡頭升 rise；路上有東西比光線高（更靠近鏡頭）＝被擋住
    const lxy = Math.hypot(L[0], L[1]), sdx = L[0] / lxy, sdy = L[1] / lxy, rise = 1.65 * L[2] / lxy / K, STEPS = Math.round(6 * K), BIAS = 2.6;
    // 擋光的是下巴（投到脖子）或乳房（投到胸廓、肚子）時門檻低很多：凸出不多也要有一道陰影
    const castShadow = (x, y, d0, k0) => {
      const hk = head && head[k0], bk = seg[k0] === 2, up0 = upper(x, y);
      for (let t = 2; t <= STEPS; t++) {
        const xx = Math.round(x + sdx * t), yy = Math.round(y + sdy * t);
        if (xx < 0 || yy < 0 || xx >= W || yy >= Hh) return false;
        const j = yy * W + xx; if (hairMask && hairMask[j]) continue;
        const b = head && head[j] && !hk ? .5 : seg[j] === 2 && !bk && !up0 ? .9 : BIAS;   // 乳房投影只投到乳房下半那一段（木瓜型乳房很早就凸出來，不要在乳溝胸口投一條長影）
        if (D[j] > d0 + t * rise + b) return true;
      }
      return false;
    };
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
      const k = y * W + x; if (!kind[k] || D[k] < -1e8) { if (kind[k]) tone[k] = 1; continue; }
      const d0 = D[k], sg = seg[k];
      // 平面擬合：同一塊表面的格子，坡度＝Σdx·Δ／Σdx²（x、y 分開）
      let sxx = 0, sxd = 0, syy = 0, syd = 0, out = 0, ox = 0, oy = 0, behind = false;
      for (let dy = -R; dy <= R; dy += ST) for (let dx = -R; dx <= R; dx += ST) {   // ST：大窗格隔一格取樣（3× 時 9×9 → 5×5，結果差不多、快三倍）；旁邊一圈另外看
        if (dx * dx + dy * dy > R * R + .5) continue;
        const xx = x + dx, yy = y + dy, j = yy * W + xx;
        if (xx < 0 || yy < 0 || xx >= W || yy >= Hh || !kind[j]) { if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) { ox += dx; oy += dy; out++; } continue; }
        const dd = D[j] - d0;
        if (Math.abs(dx) + Math.abs(dy) === 1 && dd > JUMP && seg[j] !== sg) behind = true;   // 旁邊有別的部位疊在前面：這格是被擋住的那邊
        if (seg[j] !== sg || Math.abs(dd) > JUMP * (1 + Math.hypot(dx, dy) / K)) continue;
        sxx += dx * dx; sxd += dx * dd; syy += dy * dy; syd += dy * dd;
      }
      if (ST > 1) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {   // 隔格取樣跳過了緊鄰那一圈：外框朝外、旁邊疊在前面另外看
        if (!dx && !dy) continue;
        const xx = x + dx, yy = y + dy, j = yy * W + xx;
        if (xx < 0 || yy < 0 || xx >= W || yy >= Hh || !kind[j]) { ox += dx; oy += dy; out++; continue; }
        if (Math.abs(dx) + Math.abs(dy) === 1 && D[j] - d0 > JUMP && seg[j] !== sg) behind = true;
      }
      const gx = sxx ? sxd / sxx : 0, gy = syy ? syd / syy : 0;   // 每一格畫面 D 變多少
      // 世界坡度＝gx·K/1.65；外框（旁邊是空的）再往外推，輪廓那一圈朝外
      let nn = [-gx * K / 1.65 + ox * .35, -gy * K / 1.65 + oy * .35, 1]; const m = Math.hypot(...nn); nn = nn.map((v) => v / m);
      const up = upper(x, y); if (behind && up) behind = false;
      if (sg === 2) { const en = ellN(x, y); if (en) nn = en; }
      const LL = sg === 2 ? LB : L;   // 乳房用偏正上方的光：明暗交界是一道弧（下半圓），內側上半不會長出一條暗線
      const lit = !behind && nn[0] * LL[0] + nn[1] * LL[1] + nn[2] * LL[2] > (sg === 2 ? LIT_B : LIT) && !castShadow(x, y, d0, k);
      tone[k] = lit ? 1 : 2;
    }
    // 陰影成塊：上下左右（皮膚格）有 3 格以上跟自己不同階 → 併過去（跑兩次）
    for (let pass = 0; pass < 2; pass++) {
      const t2 = tone.slice();
      for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
        const k = y * W + x; if (!tone[k] || kind[k] > 2) continue;
        let other = 0, cnt = 0;
        for (const j of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, y > 0 ? k - W : -1, y < Hh - 1 ? k + W : -1]) if (j >= 0 && tone[j] && kind[j] <= 2) { cnt++; if (tone[j] !== tone[k]) other++; }
        if (cnt >= 3 && other >= 3) t2[k] = 3 - tone[k];
      }
      tone.set(t2);
    }
    // 八方向裡 6 格以上跟自己不同就翻；連在一起太小的碎塊（約 3 人偶單位² 以下）併到周圍那一階
    for (let pass = 0; pass < 2; pass++) {
      const t2 = tone.slice();
      for (let y = 1; y < Hh - 1; y++) for (let x = 1; x < W - 1; x++) {
        const k = y * W + x; if (!tone[k] || kind[k] > 2) continue;
        let other = 0, cnt = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const j = k + dy * W + dx; if (tone[j] && kind[j] <= 2) { cnt++; if (tone[j] !== tone[k]) other++; } }
        if (cnt >= 6 && other >= 6) t2[k] = 3 - tone[k];
      }
      tone.set(t2);
    }
    {
      const seen = new Uint8Array(n), MIN = Math.round(3 * K * K), stack = [], comp = [];
      for (let k0 = 0; k0 < n; k0++) {
        if (seen[k0] || !tone[k0] || kind[k0] > 2) continue;
        const tv = tone[k0]; comp.length = 0; stack.push(k0); seen[k0] = 1; let border = 0;
        while (stack.length) {
          const k = stack.pop(); comp.push(k); const x = k % W;
          for (const j of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W]) {
            if (j < 0 || j >= n || !tone[j] || kind[j] > 2) continue;
            if (tone[j] !== tv) { border++; continue; }
            if (!seen[j]) { seen[j] = 1; stack.push(j); }
          }
        }
        if (comp.length < MIN && border > 0) for (const k of comp) tone[k] = 3 - tv;
      }
    }
    // 鎖骨線：線本身＋正下方一格（窄陰影）；乳房輪廓（外側、下緣）一格
    for (let k = 0; k < n; k++) if (line[k] && kind[k] === 1) {
      if (line[k] === 2 && upper(k % W, Math.floor(k / W))) continue;   // 乳房輪廓只畫下半（外側下半＋下緣）
      tone[k] = 2; if (line[k] === 1 && k + W < n && kind[k + W] === 1 && !line[k + W]) tone[k + W] = 2;
    }
    // 2026-11-29 使用者（外側陰影邊界沒有）：每邊乳房最外側一條連續的陰影邊界——從乳房高度 30% 往下到底，每一列找最外面那格乳房塗一格，
    //   接到下緣的月牙；用每列最外格畫（不靠 render 的輪廓點，那個在上半部會斷成小點）
    {
      const wO = 1;   // 2026-11-29 使用者：輪廓太粗，微微的就好 → 一律一格、從 30% 開始
      for (let sd = 0; sd < 2; sd++) {
        if (bBot[sd] < 0) continue;
        const y0 = Math.round(bTop[sd] + .3 * (bBot[sd] - bTop[sd]));
        for (let y = y0; y <= bBot[sd]; y++) {
          let xo = -1;
          if (sd === 0) { for (let x = 0; x < arX; x++) if (seg[y * W + x] === 2) { xo = x; break; } }
          else { for (let x = W - 1; x >= arX; x--) if (seg[y * W + x] === 2) { xo = x; break; } }
          if (xo < 0) continue;
          for (let t = 0; t < wO; t++) { const x = sd === 0 ? xo + t : xo - t, k = y * W + x; if (x >= 0 && x < W && seg[k] === 2 && kind[k] === 1 && tone[k] !== 3) tone[k] = 2; }
        }
      }
    }
    // 2026-11-29 第六～九版試過上胸「高光」和「乳溝弧線」，使用者看過都不要（乳房是從上胸滿滿接下來的）：上胸只用原膚色，不加高光、不加弧線。
    // 2026-11-29 使用者：下面再加深一階——乳房下緣貼著胸廓那一道（乳房下面往下約 0.8 人偶單位）＋乳房下緣輪廓用更深的陰影色
    {
      const DEEP = Math.max(2, Math.round(.8 * K));
      for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
        const k = y * W + x; if (kind[k] !== 1 || seg[k] !== 1 || tone[k] !== 2) continue;
        for (let t = 1; t <= DEEP; t++) {
          const yy = y - t; if (yy < 0) break; const j = yy * W + x;
          if (!kind[j]) break;
          if (seg[j] === 2) { if (!upper(x, yy) && D[j] > D[k] + .4) tone[k] = 3; break; }
        }
      }
      for (let k = 0; k < n; k++) if (line[k] === 2 && tone[k] === 2 && k + W < n && seg[k + W] === 1) tone[k] = 3;   // 下緣（下面就是胸廓）那段輪廓
    }
    for (let k = 0; k < n; k++) {
      const t = kind[k]; if (!t) continue;
      const i = k * 4, lit = tone[k] === 1;
      const col = t === 5 ? NAV : t === 3 ? (lit ? AR : AR2) : t === 4 ? NP : lit ? SK : tone[k] === 3 ? SH2 : SH;   // t 2（原本的輪廓線）也照亮暗面上色，不畫線
      px[i] = col[0]; px[i + 1] = col[1]; px[i + 2] = col[2]; px[i + 3] = 255;
    }
    return tone;
  }
  // 2026-11-25 使用者：肉色模式的臉用新的臉模型，但不要眉毛、鼻子、嘴巴、眼睛。
  // 2026-11-26 使用者：換成分支 `ccr-7517159a-8s0nzp` 的臉模 v2 輪廓（web/droom/face_mold/v2；舊的 one.cjs 臉形是錯的）——
  //   `GUIDE=0 python3 outline.py OUT` 的 front.png：只有輪廓（頭蓋圓、兩頰從眉線直線斜到鼻線再收 V 到下巴、耳朵、下巴線、脖子），沒有五官、頭髮
  //   → 每列壓成「長度＋色碼」：s 肉色 #f2ccb1、h 淡線 (216,166,140)、d 深線 (184,124,104)、. 透明；原圖 256×256 的 (x0,y0) 起、w×h；
  //   頭頂 y 40、下巴（下巴線最低點）y 224、中線 x 128（front）。
  //   2026-11-26 使用者：頭轉開要換角度——同一套輪廓的斜臉（`GUIDE=0 DEG=20/30/45 python3 turn45.py`）、側臉（outline.py 的 side.png），
  //   都是臉朝畫面左邊；頭往右轉（m.turn＜0）就左右翻。斜臉的淡線 (229,185,158) 也算 h。cx＝第 100 列（耳朵上面）頭蓋的中間。
  const FACE_BLANK = {
    front: { x0: 56, y0: 40, w: 144, h: 216, top: 40, chin: 224, cx: 128,
      rle: "60.24s60.|56.32s56.|52.40s52.|48.48s48.|46.52s46.|43.58s43.|41.62s41.|39.66s39.|37.70s37.|35.74s35.|34.76s34.|32.80s32.|31.82s31.|30.84s30.|29.86s29.|26.92s26.|25.94s25.|24.96s24.|23.98s23.|22.100s22.|22.100s22.|21.102s21.|19.106s19.|18.108s18.|17.110s17.|16.112s16.|15.114s15.|15.114s15.|15.114s15.|14.116s14.|13.118s13.|12.120s12.|11.122s11.|11.122s11.|10.124s10.|9.126s9.|9.126s9.|8.128s8.|8.128s8.|7.130s7.|7.130s7.|6.132s6.|6.132s6.|5.134s5.|5.134s5.|5.134s5.|4.136s4.|4.136s4.|3.138s3.|3.138s3.|3.138s3.|3.138s3.|2.140s2.|2.140s2.|2.140s2.|2.140s2.|1.142s1.|1.142s1.|1.142s1.|1.142s1.|144s|144s|144s|144s|144s|144s|144s|144s|144s|144s|144s|144s|144s|144s|144s|144s|144s|144s|144s|144s|144s|144s|144s|144s|1.142s1.|1.142s1.|1.142s1.|1.142s1.|1.142s1.|2.140s2.|2.140s2.|2.140s2.|3.138s3.|3.138s3.|3.138s3.|4.136s4.|4.136s4.|5.134s5.|5.134s5.|6.132s6.|6.132s6.|7.130s7.|7.130s7.|7.130s7.|8.128s8.|8.128s8.|9.126s9.|3.6d126s6d3.|3d138s3d|1d142s1d|1d142s1d|1d142s1d|1d6s1h129s1h5s1d|1.1d5s1h129s1h4s1d1.|1.1d5s1h129s1h4s1d1.|1.1d140s1d1.|2.1d4s1h129s1h3s1d2.|2.1d4s1h129s1h3s1d2.|2.1d4s1h129s1h3s1d2.|3.1d136s1d3.|3.1d3s1h129s1h2s1d3.|4.1d3s1h127s1h2s1d4.|4.1d134s1d4.|5.1d3s1h125s1h2s1d5.|5.1d132s1d5.|6.1d3s1h123s1h2s1d6.|7.1d3s1h121s1h2s1d7.|7.1d128s1d7.|8.1d3s1h119s1h2s1d8.|8.1d4s1h117s1h3s1d8.|9.1d124s1d9.|10.1d3s1h115s1h2s1d10.|11.1d3s1h113s1h2s1d11.|12.1d118s1d12.|13.1d2s1h111s1h1s1d13.|14.1d3s1h107s1h2s1d14.|14.2d112s2d14.|16.1d110s1d16.|17.1d108s1d17.|18.1d106s1d18.|19.1d104s1d19.|20.1d102s1d20.|21.2d98s2d21.|23.1d96s1d23.|24.2d92s2d24.|26.92s26.|26.92s26.|26.92s26.|27.90s27.|27.90s27.|29.86s29.|30.84s30.|30.84s30.|31.82s31.|32.80s32.|33.78s33.|34.76s34.|35.74s35.|36.72s36.|38.68s38.|39.66s39.|40.64s40.|40.64s40.|41.62s41.|42.60s42.|43.58s43.|45.54s45.|46.52s46.|47.50s47.|48.48s48.|50.44s50.|51.42s51.|53.38s1h52.|53.1h36s2h52.|53.2h34s3h52.|53.4h30s4h1s52.|53.1s4h28s4h2s52.|53.2s4h26s4h3s52.|53.4s4h22s4h5s52.|53.5s6h16s6h6s52.|53.6s7h12s7h7s52.|53.8s7h8s7h9s52.|53.11s16h12s52.|53.13s12h14s52.|53.15s8h16s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52.|53.39s52." },
    t20: { x0: 54, y0: 40, w: 145, h: 216, top: 40, chin: 223, cx: 126.5,
      rle: "64.17s64.|57.30s58.|53.38s54.|50.44s51.|47.50s48.|44.56s45.|42.60s43.|40.64s41.|38.68s39.|36.72s37.|35.75s35.|33.78s34.|31.82s32.|30.84s31.|29.87s29.|27.90s28.|26.92s27.|25.95s25.|24.97s24.|23.99s23.|22.101s22.|21.103s21.|20.105s20.|19.107s19.|18.109s18.|17.111s17.|16.112s17.|15.114s16.|15.115s15.|14.117s14.|13.118s14.|12.120s13.|12.121s12.|11.122s12.|11.123s11.|10.125s10.|9.126s10.|9.127s9.|8.128s9.|8.129s8.|7.130s8.|7.131s7.|6.132s7.|6.133s6.|5.134s6.|5.135s5.|5.135s5.|4.136s5.|4.137s4.|4.137s4.|3.138s4.|3.139s3.|3.139s3.|2.140s3.|2.141s2.|2.141s2.|2.141s2.|1.142s2.|1.142s2.|1.143s1.|1.143s1.|1.143s1.|1.143s1.|1.143s1.|144s1.|144s1.|144s1.|145s|145s|145s|145s|145s|145s|145s|145s|145s|145s|144s1.|144s1.|144s1.|1.143s1.|1.143s1.|1.143s1.|1.143s1.|1.143s1.|1.142s2.|1.142s2.|2.141s2.|2.141s2.|2.141s2.|2.140s3.|3.139s3.|3.139s3.|3.138s4.|4.137s4.|4.117s3d17s4.|4.115s2d3s1d15s5.|5.112s2d6s1d14s5.|5.111s1d9s1d13s5.|5.110s1d11s1d11s6.|6.108s1h13s1d10s6.|6.108s1h13s1d9s7.|7.106s1h7s3h4s1d9s7.|7.106s1h4s1h1s1h3s1h4s1d7s8.|8.104s1h3s2h7s1h3s1d7s8.|8.104s1h12s1h3s1d6s9.|9.103s1h13s1h2s1d6s9.|9.103s1h16s1d5s10.|10.102s1h13s1h2s1d5s10.|10.102s1h17s1d3s11.|11.101s1h13s1h3s1d2s12.|11.100s1h17s1d3s12.|11.100s1h14s1h2s1d2s13.|12.99s1h17s1d1s14.|12.99s1h14s1h2s1d1s14.|13.98s1h17s1d15.|13.98s1h13s1h3s1d15.|13.98s1h17s1d15.|13.98s1h17s1d15.|14.97s1h13s1h2s1d16.|14.96s1h17s1d16.|14.96s1h13s1h2s1d17.|15.95s1h13s1h2s1d17.|15.95s1h15s1d18.|15.95s1h15s1d18.|15.95s1h15s1d18.|16.94s1h15s1d18.|16.94s1h14s1d19.|16.93s1h14s1d20.|16.93s1h14s1d20.|17.92s1h13s1d21.|17.93s1h11s1d22.|17.93s1h11s1d22.|17.93s1h10s1d23.|17.93s1h8s2d24.|18.92s1h7s1d26.|18.92s1h6s1d27.|18.92s1h5s1d28.|18.93s1h3s1d29.|19.93s3h30.|19.94s32.|19.94s32.|19.93s33.|20.91s1h33.|20.91s34.|20.90s1h34.|20.90s35.|20.89s1h35.|21.87s2h35.|21.86s2h36.|21.85s3h36.|22.83s3h1s36.|23.81s3h1s37.|24.79s3h2s37.|24.78s3h2s38.|25.76s3h3s38.|26.74s3h4s38.|27.71s4h4s39.|27.70s4h5s39.|28.68s4h6s39.|29.66s3h7s40.|30.64s3h8s40.|30.63s3h9s40.|31.60s4h9s41.|32.58s4h10s41.|33.55s5h11s41.|34.53s4h12s42.|35.50s5h13s42.|36.48s4h15s42.|37.45s5h16s42.|37.44s4h17s43.|38.41s5h18s43.|39.38s5h20s43.|40.36s5h21s43.|41.33s5h23s43.|42.30s5h24s44.|43.26s7h25s44.|45.22s7h27s44.|46.18s8h29s44.|47.14s8h32s44.|49.9s9h34s44.|51.4s1.8h36s45.|56.5h39s45.|57.1h42s45.|57.43s45.|58.42s45.|58.41s46.|58.41s46.|58.41s46.|58.42s45.|59.41s45.|59.41s45.|59.41s45.|59.41s45.|59.41s45.|59.41s45.|59.41s45.|59.41s45.|60.40s45.|60.40s45.|60.40s45.|60.40s45.|60.40s45.|60.41s44.|60.41s44.|60.41s44.|61.40s44.|61.40s44.|61.40s44.|61.40s44.|61.40s44.|61.40s44.|61.40s44.|61.40s44.|61.40s44.|62.39s44." },
    t30: { x0: 54, y0: 40, w: 145, h: 216, top: 40, chin: 220, cx: 127,
      rle: "64.17s64.|57.30s58.|53.38s54.|50.45s50.|47.51s47.|44.56s45.|42.61s42.|40.65s40.|38.69s38.|36.72s37.|35.75s35.|33.79s33.|31.82s32.|30.85s30.|29.87s29.|27.91s27.|26.93s26.|25.95s25.|24.97s24.|23.99s23.|22.101s22.|21.103s21.|20.105s20.|19.107s19.|18.109s18.|17.111s17.|16.113s16.|15.115s15.|15.116s14.|14.117s14.|13.119s13.|12.121s12.|12.121s12.|11.123s11.|11.124s10.|10.125s10.|9.127s9.|9.127s9.|8.129s8.|8.130s7.|7.131s7.|7.132s6.|6.133s6.|6.133s6.|5.135s5.|5.135s5.|5.136s4.|4.137s4.|4.137s4.|4.138s3.|3.139s3.|3.139s3.|3.140s2.|2.141s2.|2.141s2.|2.142s1.|2.142s1.|1.143s1.|1.143s1.|1.143s1.|1.144s|1.144s|1.144s|1.144s|145s|145s|145s|145s|145s|145s|145s|145s|145s|145s|145s|145s|145s|145s|145s|145s|1.144s|1.144s|1.144s|1.144s|1.143s1.|1.143s1.|1.143s1.|2.142s1.|2.142s1.|2.141s2.|2.141s2.|3.140s2.|3.139s3.|3.139s3.|4.138s3.|4.118s3d16s4.|4.116s2d3s1d15s4.|5.112s3d6s1d14s4.|5.111s1d10s2d11s5.|5.110s1d13s1d10s5.|6.109s1d13s1d9s6.|6.108s1h14s1d9s6.|7.106s1h8s3h5s1d8s6.|7.106s1h5s2h4s1h5s1d6s7.|8.104s1h4s2h7s1h4s1d6s7.|8.104s1h14s1h3s1d5s8.|9.103s1h14s1h3s1d4s9.|9.103s1h18s1d4s9.|10.102s1h14s1h3s1d3s10.|10.102s1h18s1d3s10.|10.102s1h14s1h3s1d2s11.|11.100s1h19s1d1s12.|11.100s1h15s1h3s1d1s12.|11.100s1h19s1d13.|12.99s1h15s1h3s1d13.|12.99s1h19s1d13.|12.99s1h14s1h4s1d13.|12.99s1h18s1d14.|13.97s1h19s1d14.|13.97s1h15s1h3s1d14.|13.97s1h19s1d14.|13.97s1h14s1h3s1d15.|13.97s1h14s1h3s1d15.|13.97s1h17s1d16.|14.96s1h17s1d16.|14.95s1h17s1d17.|14.95s1h17s1d17.|14.95s1h16s1d18.|14.95s1h15s1d19.|14.95s1h15s1d19.|15.94s1h14s1d20.|15.94s1h13s1d21.|15.94s1h13s1d21.|15.94s1h11s2d22.|15.94s1h10s1d24.|15.95s1h8s1d25.|15.95s1h7s1d26.|16.94s1h5s2d27.|16.93s3h3s1d29.|16.93s1h1s4h30.|16.92s2h3s32.|16.91s2h4s32.|16.91s2h4s32.|16.90s2h5s32.|16.89s2h6s32.|17.88s2h5s33.|17.87s2h6s33.|17.86s2h7s33.|17.85s3h6s34.|17.85s2h7s34.|17.84s2h8s34.|18.82s2h9s34.|18.81s3h8s35.|19.78s4h9s35.|20.76s4h10s35.|20.75s4h10s36.|21.73s3h12s36.|22.71s3h13s36.|22.70s3h14s36.|23.68s3h14s37.|23.67s3h15s37.|24.64s4h16s37.|25.62s4h17s37.|26.60s4h17s38.|26.58s4h19s38.|27.56s4h20s38.|28.53s5h21s38.|29.51s4h22s39.|29.49s5h23s39.|30.47s4h25s39.|31.44s5h26s39.|32.41s5h28s39.|32.39s6h29s39.|33.36s6h31s39.|34.33s6h33s39.|35.30s6h34s40.|36.26s7h36s40.|37.22s8h38s40.|38.18s9h40s40.|39.14s4.5h43s40.|41.8s8.2h46s40.|42.5s10.48s40.|58.47s40.|58.47s40.|59.45s41.|59.45s41.|59.45s41.|60.44s41.|60.44s41.|60.44s41.|60.44s41.|60.45s40.|61.44s40.|61.44s40.|61.44s40.|61.44s40.|61.44s40.|62.43s40.|62.43s40.|62.43s40.|62.43s40.|62.43s40.|63.43s39.|63.43s39.|63.43s39.|63.43s39.|63.43s39.|64.42s39.|64.42s39.|64.42s39.|64.42s39.|64.42s39.|64.42s39.|65.42s38.|65.42s38.|65.42s38." },
    t45: { x0: 54, y0: 40, w: 147, h: 216, top: 40, chin: 217, cx: 127.5,
      rle: "64.17s66.|57.30s60.|53.39s55.|50.45s52.|47.51s49.|44.57s46.|42.61s44.|40.65s42.|38.69s40.|36.73s38.|35.76s36.|33.80s34.|31.83s33.|30.86s31.|29.88s30.|27.91s29.|26.94s27.|25.96s26.|24.98s25.|23.100s24.|22.102s23.|21.104s22.|20.106s21.|19.108s20.|18.110s19.|17.112s18.|16.114s17.|15.116s16.|15.117s15.|14.118s15.|13.120s14.|12.122s13.|12.123s12.|11.124s12.|11.125s11.|10.127s10.|9.128s10.|9.129s9.|8.130s9.|8.131s8.|7.132s8.|7.133s7.|6.134s7.|6.135s6.|5.136s6.|5.137s5.|5.137s5.|4.138s5.|4.139s4.|4.139s4.|3.141s3.|3.141s3.|3.141s3.|2.142s3.|2.143s2.|2.143s2.|2.143s2.|1.144s2.|1.145s1.|1.145s1.|1.145s1.|1.145s1.|1.145s1.|1.145s1.|147s|147s|147s|147s|147s|147s|147s|147s|147s|147s|147s|147s|147s|147s|147s|147s|1.145s1.|1.145s1.|1.145s1.|1.145s1.|1.145s1.|1.145s1.|1.144s2.|2.143s2.|2.143s2.|2.143s2.|2.142s3.|3.141s3.|3.141s3.|3.141s3.|4.139s4.|4.121s3d15s4.|4.118s3d3s1d13s5.|5.115s2d7s2d11s5.|5.113s2d11s1d10s5.|5.112s1d14s1d8s6.|6.110s1h16s1d7s6.|6.109s1h17s1d6s7.|7.108s1h8s1h1s2h6s1d5s7.|7.108s1h5s1h1s1h4s1h5s1d4s8.|8.106s1h4s2h8s1h4s1d4s8.|8.106s1h15s1h4s1d2s9.|8.106s1h15s1h4s1d2s9.|8.106s1h20s1d1s10.|9.104s1h16s1h4s1d1s10.|9.104s1h21s1d11.|9.104s1h17s1h3s1d11.|10.103s1h21s1d11.|10.103s1h16s1h4s1d11.|10.102s1h22s1d11.|11.101s1h17s1h4s1d11.|11.101s1h21s1d12.|11.101s1h16s1h4s1d12.|11.101s1h21s1d12.|11.101s1h21s1d12.|11.101s1h16s1h3s1d13.|11.100s1h21s1d13.|11.100s1h16s1h3s1d14.|11.100s1h16s1h3s1d14.|11.100s1h19s1d15.|11.100s1h19s1d15.|11.100s1h18s1d16.|11.100s1h18s1d16.|11.100s1h17s1d17.|11.99s1h17s1d18.|12.98s1h17s1d18.|12.98s1h16s1d19.|12.99s1h14s1d20.|12.99s1h13s2d20.|12.99s1h12s1d22.|12.97s3h11s1d23.|12.95s5h9s2d24.|12.93s7h8s1d26.|11.92s6h3s1h5s2d27.|11.90s6h5s1h3s1h1d29.|11.88s6h8s3h31.|11.87s5h12s32.|11.87s3h14s32.|11.86s2h16s32.|11.85s2h17s32.|11.85s2h16s33.|11.84s2h17s33.|11.83s2h18s33.|11.83s2h18s33.|11.82s2h19s33.|11.81s2h19s34.|11.80s3h19s34.|11.79s3h20s34.|12.77s3h21s34.|12.76s3h22s34.|13.75s2h23s34.|13.74s2h24s34.|14.72s2h25s34.|15.70s3h24s35.|15.69s3h25s35.|15.68s3h26s35.|16.66s3h27s35.|16.65s3h28s35.|17.63s3h29s35.|18.60s4h30s35.|18.59s4h31s35.|19.56s5h32s35.|20.54s4h33s36.|20.53s4h34s36.|21.50s4h36s36.|21.48s5h37s36.|22.45s6h38s36.|22.43s6h40s36.|23.40s6h42s36.|24.37s6h44s36.|24.35s6h46s36.|25.31s7h48s36.|25.28s4.4h50s36.|26.24s7.2h52s36.|28.18s11.54s36.|29.13s16.53s36.|30.7s21.53s36.|31.6s22.52s36.|59.52s36.|59.52s36.|60.51s36.|60.51s36.|61.50s36.|61.50s36.|61.50s36.|61.50s36.|62.49s36.|62.50s35.|62.50s35.|63.49s35.|63.49s35.|63.49s35.|64.48s35.|64.48s35.|64.48s35.|64.48s35.|65.48s34.|65.48s34.|65.48s34.|66.47s34.|66.47s34.|66.47s34.|67.46s34.|67.46s34.|67.46s34.|67.47s33.|68.46s33.|68.46s33.|68.46s33.|68.46s33.|69.45s33.|69.45s33." },
    side: { x0: 59, y0: 39, w: 159, h: 217, top: 39, chin: 214, cx: 142.5,
      rle: "71.23s65.|66.33s60.|61.41s57.|59.46s54.|56.52s51.|54.56s49.|51.62s46.|49.66s44.|47.71s41.|44.76s39.|43.78s38.|42.81s36.|40.85s34.|39.88s32.|38.90s31.|36.94s29.|35.96s28.|34.98s27.|33.101s25.|32.103s24.|30.106s23.|29.108s22.|28.110s21.|27.112s20.|26.114s19.|26.115s18.|25.117s17.|24.118s17.|23.120s16.|22.122s15.|21.124s14.|21.125s13.|20.127s12.|20.127s12.|20.128s11.|19.130s10.|18.131s10.|17.133s9.|17.133s9.|16.135s8.|16.135s8.|15.137s7.|15.137s7.|15.138s6.|14.139s6.|14.139s6.|13.141s5.|13.141s5.|12.143s4.|12.143s4.|12.143s4.|11.145s3.|11.145s3.|11.146s2.|11.146s2.|11.146s2.|10.147s2.|10.147s2.|10.148s1.|10.148s1.|10.148s1.|9.149s1.|9.149s1.|9.150s|9.150s|9.150s|9.150s|9.150s|9.150s|9.150s|9.150s|9.150s|9.150s|9.150s|9.150s|9.150s|9.150s|9.150s|9.150s|9.150s|9.150s|9.149s1.|9.149s1.|9.149s1.|10.148s1.|10.148s1.|10.147s2.|10.147s2.|10.147s2.|11.146s2.|11.146s2.|11.145s3.|12.144s3.|12.144s3.|12.143s4.|13.142s4.|13.141s5.|13.141s5.|13.141s5.|13.140s6.|14.139s6.|14.138s7.|14.138s7.|15.136s8.|15.136s8.|15.135s9.|15.135s9.|15.134s10.|16.132s11.|16.132s11.|16.82s4d45s12.|17.78s3d4s3d41s13.|17.76s2d10s1d39s14.|18.73s2d12s1d39s14.|18.73s1d14s1d37s15.|18.72s1d16s1d35s16.|18.71s1d17s1d34s17.|18.69s2d7s1h1s1h1s2h6s1d32s18.|17.70s1d5s2h7s1h6s1d30s19.|17.70s1d3s1h11s1h5s1d30s19.|16.70s1d17s1h5s1d28s20.|16.70s1d17s1h5s1d27s21.|15.71s1d23s1d26s22.|13.73s1d18s1h4s1d25s23.|13.73s1d18s1h4s1d24s24.|12.73s1d24s1d23s25.|11.74s1d19s1h4s1d22s26.|10.75s1d24s1d21s27.|9.76s1d24s1d18s30.|8.76s1d19s1h5s1d18s30.|7.77s1d24s1d19s30.|6.78s1d19s1h4s1d19s30.|5.79s1d23s1d19s31.|4.80s1d23s1d19s31.|3.81s1d18s1h3s1d20s31.|2.81s1d18s1h4s1d20s31.|1.82s1d22s1d21s31.|83s1d18s1h3s1d20s32.|1.82s1d21s1d21s32.|2.81s1d21s1d21s32.|2.81s1d20s1d22s32.|3.80s1d20s1d22s32.|4.78s1d20s1d23s32.|5.77s1d19s1d24s32.|6.76s1d18s1d25s32.|8.74s1d17s1d25s33.|9.73s1d16s1d26s33.|8.75s1d14s1d27s33.|7.76s1d13s1d28s33.|6.77s1d12s1d29s33.|5.79s1d8s3d30s33.|4.80s1d6s2d33s33.|4.80s1d3s3d35s33.|5.80s3d39s32.|6.79s1d41s32.|9.118s32.|10.70s1h46s32.|11.69s1h46s32.|11.68s1h47s32.|11.68s1h48s31.|11.68s1h48s31.|11.68s1h48s31.|11.67s1h49s31.|12.66s1h49s31.|13.64s2h49s31.|14.63s1h50s31.|15.61s2h50s31.|16.58s3h51s31.|16.57s3h52s31.|17.55s2h55s30.|17.54s2h56s30.|17.53s2h57s30.|18.50s1h1s1h58s30.|18.48s1h1s1h1s1h58s30.|18.45s1h2s1h1s1h60s30.|18.43s4.1s1h63s29.|18.39s9.64s29.|19.35s12.64s29.|19.29s18.64s29.|20.25s22.64s28.|21.19s27.64s28.|24.11s33.63s28.|68.63s28.|68.63s28.|69.62s28.|69.62s28.|69.62s28.|70.62s27.|70.62s27.|70.62s27.|71.61s27.|71.61s27.|72.60s27.|72.60s27.|73.59s27.|73.59s27.|74.58s27.|74.58s27.|75.58s26.|75.58s26.|76.57s26.|76.57s26.|77.56s26.|77.56s26.|77.56s26.|78.55s26.|78.56s25.|79.55s25.|79.55s25.|80.54s25.|80.55s24.|80.55s24.|81.54s24.|81.54s24.|81.54s24.|82.53s24.|82.53s24." },
  };
  /** 把空白臉貼到頭上：照頭頂、下巴、中線縮放對位；頭髮在前面的地方不貼（瀏海留著）；只貼到下巴下面一點（脖子用身體的）。 */
  /** 2026-11-26 使用者：先把臉模「替換」上去（不只是貼在人偶的頭上）——人偶頭上臉模外面的肉（比較寬的臉頰、平的下顎）先擦掉，
   *  擦掉的地方露出後面的頭髮（頭髮那層有就用）或透明，臉的輪廓（下巴、下顎線、耳朵）就是臉模的。headPx＝只有頭那層、hairPx＝只有頭髮那層。 */
  function paintFace(px, W, Hh, headBox, hairMask, skin, tone, headPx, hairPx, turn = 0) {
    const at = Math.abs(turn), F0 = FACE_BLANK[at < 10 ? 'front' : at < 25 ? 't20' : at < 37 ? 't30' : at < 62 ? 't45' : 'side'], mir = turn < 0 && at >= 10;   // 輪廓都朝左；頭往右轉就翻
    if (!F0.grid) {
      const g = new Uint8Array(F0.w * F0.h), map = { '.': 0, s: 1, h: 2, d: 3 };
      F0.rle.split('|').forEach((row, y) => { let x = 0; for (const m of row.matchAll(/(\d+)([.shd])/g)) { const n = +m[1], c = map[m[2]]; for (let k = 0; k < n; k++) g[y * F0.w + x++] = c; } });
      F0.grid = g;
    }
    // 2026-11-26 使用者：整個臉要下面一點、下巴要再下面——人偶的頭頂被頭髮蓋住、量到的下巴偏高：臉模的頭頂對到人偶頭頂往下 5%、下巴對到人偶下巴往下 12%
    const hh0 = headBox.chin - headBox.top; headBox = { top: headBox.top + .05 * hh0, chin: headBox.chin + .12 * hh0, cx: headBox.cx };
    const k = (headBox.chin - headBox.top) / (F0.chin - F0.top);
    if (!(k > 0)) return;
    const SK = skin, SH = skinShadow(SK), MID = skinShadow(SK, .93, -6, 1.12);
    const col = [null, SK, MID, SH];   // 臉模的深色也用陰影色（不要深色的線）
    const yEnd = Math.min(Hh - 1, Math.round(headBox.top + (F0.chin + 4 - F0.top) * k));
    const xA = Math.max(0, Math.floor(headBox.cx - F0.w * k - 2)), xB = Math.min(W - 1, Math.ceil(headBox.cx + F0.w * k + 2));
    const moldAt = (x, y) => { const mx = Math.floor(F0.cx + (mir ? -1 : 1) * (x + .5 - headBox.cx) / k) - F0.x0, my = Math.floor(F0.top + (y + .5 - headBox.top) / k) - F0.y0; return mx < 0 || my < 0 || mx >= F0.w || my >= F0.h ? 0 : F0.grid[my * F0.w + mx]; };
    if (headPx) for (let y = Math.max(0, Math.floor(headBox.top)); y <= Math.min(Hh - 1, headBox.chin + 1); y++) for (let x = 0; x < W; x++) {   // 擦掉臉模外面的頭
      const i = y * W + x, j = i * 4; if (!headPx[j + 3] || hairMask[i] || moldAt(x, y)) continue;
      if (hairPx && hairPx[j + 3]) { px[j] = hairPx[j]; px[j + 1] = hairPx[j + 1]; px[j + 2] = hairPx[j + 2]; px[j + 3] = 255; hairMask[i] = 1; }
      else px[j + 3] = 0;
    }
    for (let y = Math.max(0, Math.floor(headBox.top)); y <= yEnd; y++) for (let x = xA; x <= xB; x++) {
      const c = moldAt(x, y); if (!c) continue;
      const i = y * W + x; if (hairMask[i]) continue;
      if (tone && y > headBox.chin && tone[i] === 2) continue;   // 下巴下面：脖子上的投影留著
      // Keep the existing turning silhouettes and add a quiet far-cheek shadow.
      const side = (x + .5 - headBox.cx) / (72 * k);
      const faceY = (y - headBox.top) / (headBox.chin - headBox.top);
      const cheekShadow = c === 1 && faceY > .24 && faceY < .94 && side > .47 + .16 * (1 - faceY);
      const j = i * 4, q = cheekShadow ? MID : col[c]; px[j] = q[0]; px[j + 1] = q[1]; px[j + 2] = q[2]; px[j + 3] = 255;
    }
    // 2026-11-29 下巴投在脖子上的陰影：每一行找臉模最下面那條下巴線，往下一小段塗陰影色（光從左上：右邊長一點）
    const hh1 = headBox.chin - headBox.top, yJ0 = Math.round(headBox.top + .6 * hh1), half = 30 * k;
    const jawAt = (x, y) => {   // 這一格蓋到的臉模那一整塊裡有沒有下巴線（2× 時一格＝臉模好幾格，只取中心會漏掉細線）
      const s0 = 1 / k, fx = (x - headBox.cx) / k, mx0 = F0.cx + (mir ? -fx - s0 : fx), my0 = F0.top + (y - headBox.top) / k;
      for (let my = Math.floor(my0); my < Math.ceil(my0 + s0); my++) for (let mx = Math.floor(mx0); mx < Math.ceil(mx0 + s0); mx++) {
        const gx = mx - F0.x0, gy = my - F0.y0; if (gx < 0 || gy < 0 || gx >= F0.w || gy >= F0.h) continue;
        const c = F0.grid[gy * F0.w + gx]; if (c === 2 || c === 3) return true;
      }
      return false;
    };
    for (let x = xA; x <= xB; x++) {
      let jy = -1; for (let y = yEnd; y >= yJ0 && jy < 0; y--) jawAt(x, y) && (jy = y);
      if (jy < 0 || jy + 1 >= Hh) continue;
      const i1 = (jy + 1) * W + x; if (!px[i1 * 4 + 3] || hairMask[i1]) continue;
      const u = Math.max(0, Math.min(1, (x + .5 - headBox.cx) / half)), hb = Math.max(2, Math.round(hh1 * (.06 + .06 * u)));
      for (let y = jy - 1; y < jy; y++) { const i = y * W + x, j = i * 4; if (px[j] === MID[0] && px[j + 1] === MID[1] && px[j + 2] === MID[2]) { px[j] = SH[0]; px[j + 1] = SH[1]; px[j + 2] = SH[2]; } }   // 下巴線那一兩格也併進陰影（不要淡色的點）
      for (let y = jy; y <= Math.min(Hh - 1, jy + hb); y++) {
        const i = y * W + x; if (!px[i * 4 + 3] || hairMask[i] || !(moldAt(x, y) === 1 || (tone && tone[i]))) break;
        const j = i * 4; px[j] = SH[0]; px[j + 1] = SH[1]; px[j + 2] = SH[2]; px[j + 3] = 255; if (tone) tone[i] = 2;
      }
    }
  }
  /** Connected, four-tone hair clusters, lit from the same upper left as the skin.
   * Use the already-rendered hair depth: no additional model render or random texture.
   * Keep the dark silhouette, with a muted violet sheen on the light-facing locks. */
  function hairPass(px, depth, mask, W, Hh, scale) {
    const palette = [[30, 25, 40], [44, 36, 55], [65, 52, 76], [91, 73, 99]];
    const tones = new Uint8Array(W * Hh), K = scale || 2;
    const has = (x, y) => x >= 0 && y >= 0 && x < W && y < Hh && mask[y * W + x];
    const z = (x, y) => depth[y * W + x] * 32 + y / K;
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (!mask[i]) continue;
      let gx = 0, gy = 0, nx = 0, ny = 0;
      for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) {
        if (!has(x + dx, y + dy)) continue;
        const dz = (z(x + dx, y + dy) - z(x, y)) * K;
        if (!Number.isFinite(dz) || Math.abs(dz) > 8) continue;
        if (dx) { gx += dz / dx; nx++; } else { gy += dz / dy; ny++; }
      }
      gx /= nx || 1; gy /= ny || 1;
      const light = (.45 * gx + .6 * gy + .66) / Math.hypot(gx, gy, 1);
      tones[i] = light > .91 ? 3 : light > .73 ? 2 : light > .36 ? 1 : 0;
    }
    // Remove isolated shade pixels without blurring the silhouette or thin hair tips.
    const clean = tones.slice();
    for (let y = 1; y < Hh - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x; if (!mask[i]) continue;
      const counts = [0, 0, 0, 0];
      for (const j of [i - 1, i + 1, i - W, i + W]) if (mask[j]) counts[tones[j]]++;
      for (let t = 0; t < 4; t++) if (counts[t] >= 3) clean[i] = t;
    }
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (!mask[i] || !px[i * 4 + 3]) continue;
      const edge = !has(x + 1, y) || !has(x, y + 1);
      const q = palette[edge ? 0 : clean[i]], j = i * 4;
      px[j] = q[0]; px[j + 1] = q[1]; px[j + 2] = q[2];
    }
  }

  /** 衣服的部位標記色：1＝布（T 恤布、胸罩布、蕾絲、褲頭）、2＝滾邊／扣子；0＝不是衣服。 */
  function clothAt(px, i) {
    if (!px[i + 3]) return 0;
    const r = px[i], g = px[i + 1], b = px[i + 2];
    if ((r === 250 && g === 250 && b === 252) || (r === 214 && g === 216 && b === 228) || (r === 0 && g === 255 && b === 255) || (r === 0 && g === 170 && b === 170) || (r === 255 && g === 128 && b === 0)) return 1;
    if ((r === 255 && g === 0 && b === 0) || (r === 0 && g === 255 && b === 0)) return 2;
    if (r === 0 && g === 0 && (b === 255 || b === 160)) return 3;   // 下身（裙子、褲子）的布：深一點的灰
    if (r === 128 && g === 0 && b === 0) return 1;   // 絲襪
    return 0;
  }
  /** 衣服（使用者：灰色、微微透明，黑影模式）：身體那層上面，內衣、外衣各疊一層灰；看得到底下的身體輪廓，T 恤底下隱約看到胸罩。 */
  // 2026-11-26 使用者：白色 T 恤做得不對（灰灰的、領口袖口下襬一圈深色像 polo 衫）→ 預設那件 T 恤（doll.cloth＝tee）用白色：
  //   布 #ececf0、滾邊（羅紋領、袖口、下襬）只比布暗一點點 #e0e0e7（看得出縫線、不是深色一圈）；布疊在布上的邊（LO 標記色）暗 8%＝看得出袖子、皺褶
  const TEE_WHITE = { 1: [236, 236, 240], 2: [224, 224, 231], 3: [220, 220, 228] };
  function veil(out, layer, outer, pal, skip) {   // skip：身體擋在布前面的格子（不畫布）
    // 2026-11-21 使用者：T 恤不要這麼透明（90% 還是太透）→ 外衣完全不透明（胸型改用布離身體多遠的陰影表現，見 drawFrame）；內衣照舊微微透明
    const GRAY = pal || { 1: [168, 168, 180], 2: [124, 124, 138], 3: [132, 131, 146] }, K = outer ? { 1: 1, 2: 1, 3: 1 } : { 1: .72, 2: .82, 3: .72 }, OUT = { 1: [118, 116, 130, 200], 2: [96, 94, 110, 220], 3: [100, 98, 114, 210] };
    for (let i = 0; i < out.length; i += 4) {
      const c = clothAt(layer, i); if (!c || (skip && skip[i >> 2])) continue;
      // 2026-11-21 第二階段的布（外衣那層，照標記色）：黑色情趣布（255,128,0）不透明黑；絲襪（128,0,0）半透明深色；薄紗／濕身（0,255,255／0,170,170）半透明白、看得到乳暈
      if (outer) {
        const r0 = layer[i], g0 = layer[i + 1], b0 = layer[i + 2];
        if (r0 === 255 && g0 === 128 && b0 === 0) { out[i] = 26; out[i + 1] = 22; out[i + 2] = 32; out[i + 3] = 245; continue; }
        if (r0 === 128 && g0 === 0 && b0 === 0) { if (out[i + 3]) { for (let j = 0; j < 3; j++) out[i + j] = out[i + j] * .4 + [28, 24, 36][j] * .6; out[i + 3] = 236; } else { out[i] = 40; out[i + 1] = 36; out[i + 2] = 52; out[i + 3] = 190; } continue; }
        if (g0 === b0 && r0 === 0 && (g0 === 255 || g0 === 170)) { if (out[i + 3]) { for (let j = 0; j < 3; j++) out[i + j] = out[i + j] * .55 + [206, 206, 216][j] * .45; out[i + 3] = 230; } else { out[i] = 206; out[i + 1] = 206; out[i + 2] = 216; out[i + 3] = 110; } continue; }
      }
      // 2026-11-21 使用者：胸罩不要半透明，做成黑色 → 內衣那層裡的胸罩（布 250／214、滾邊 255,0,0）不透明黑；丁字褲照舊
      if (!outer) {
        const r0 = layer[i], g0 = layer[i + 1], b0 = layer[i + 2];
        const braCloth = (r0 === 250 && g0 === 250 && b0 === 252) || (r0 === 214 && g0 === 216 && b0 === 228), braTrim = r0 === 255 && g0 === 0 && b0 === 0;
        if (braCloth || braTrim) { const q = braTrim ? [60, 55, 74] : [22, 19, 28]; out[i] = q[0]; out[i + 1] = q[1]; out[i + 2] = q[2]; out[i + 3] = 245; continue; }
      }
      let g = GRAY[c]; const k = K[c];
      if (pal && layer[i] === 214 && layer[i + 1] === 216 && layer[i + 2] === 228) g = g.map((v) => v * .92);   // 布疊布的邊
      if (out[i + 3]) {
        // 衣服底下不透出乳暈、乳頭（只透出身體輪廓）
        if ((out[i] === 72 && out[i + 1] === 58 && out[i + 2] === 84) || (out[i] === 88 && out[i + 1] === 72 && out[i + 2] === 100)) { out[i] = 51; out[i + 1] = 45; out[i + 2] = 64; }
        for (let j = 0; j < 3; j++) out[i + j] = out[i + j] * (1 - k) + g[j] * k; out[i + 3] = outer ? 255 : 220;   // Opaque outer fabric stays the same white over skin and empty space.
      } else if (outer) { out[i] = g[0]; out[i + 1] = g[1]; out[i + 2] = g[2]; out[i + 3] = 255; }   // 外衣（T 恤）垂空、後面沒有身體的地方：一樣是不透明的布
      else { const q = OUT[c]; out[i] = q[0]; out[i + 1] = q[1]; out[i + 2] = q[2]; out[i + 3] = q[3]; }   // 身體外面的布（袖口、褲頭兩側、胯下細繩）：深一點的半透明灰，淺色背景上才不會像白線
    }
  }

  /** 一格：同一個身形只建一次模型（襯衫／胸罩建模要好幾秒），每格複製一份再照動作變形、畫、上黑影色。worker 裡也用。 */
  function drawFrame(F, cache, doll, pose, f, n, scale, cv) {
    const key = JSON.stringify(doll), body = doll._body || 'idle';   // _body：站著 idle／脫衣時坐著 mermaid
    if (cache.key !== key) { cache.key = key; cache.base = F.build(doll, body, 0, 0, { armK: .88 }); }
    const base = cache.base;
    const shape = () => ({ P: base.P, sh: Object.assign({}, base.sh, { prims: base.sh.prims.map(p => Object.assign({}, p)), areolaStamps: (base.sh.areolaStamps || []).map(q => Object.assign({}, q)) }) });
    const m = motion(pose, f, n, body === 'mermaid', doll._mode || null, doll._tier || null);
    m.cup = doll.cup || null;   // deform 用：C 以下笑的時候不晃
    m.cvTop = cv && cv.ay;   // 畫布最上面在地面上幾單位（舉手別超出去）
    m.top = doll.wear ? doll.wear.top || null : doll.cloth || null;
    m.zip = !!(doll.wear && doll.wear.zip);   // 外套：拉鍊拉開、往後脫   // 2026-11-29 脫上衣：襯衫類（解扣子往兩邊打開）跟 T 恤（從頭上拉）脫法不同
    m.relaxedStand = body === 'idle';
    m.stance = doll._stance || null;
    m.posture = body === 'idle' ? (doll._posture || null) : null; m.legAnim = pose === 'breathe' || pose === 'talk';   // 2026-11-26 站姿＋腳的動作   // 抱胸／放背後：手掌看不到（不貼）
    m.sitK = doll._sit || 'm';   // 2026-11-24 癱坐的腿：m＝M 字坐、kneel＝跪坐（鴨子坐）
    if (m.stance === 'cross' || m.stance === 'back') m.gest = 0;   // 抱胸／手放背後：說話不比手勢
    // 分三次畫：只有身體 → 身體＋內衣（胸罩、丁字褲）→ 身體＋外衣（T 恤），再一層層疊灰色上去
    // 先用全部零件變形（脫 T 恤時手要照 T 恤的下襬走——只畫身體那一層也要看得到 T 恤），再篩這一層要畫的
    const capH = {};   // 第一次 render 順便拿手腕資料（貼像素手用）
    const run = (keep, bare) => F.render(doll, body, 0, 0, { scale, cv, shape, deform: (sh, P, H) => { deform(sh, P, H, m); if (!capH.h) { capH.h = sh._hands; capH.inCloth = sh.prims.some((p) => p.inCloth); } sh.prims = sh.prims.filter(doll._noHair ? (p) => p.mat !== 1 && keep(p) : keep); if (bare && sh.areolaStamps) sh.areolaStamps.length = 0; } });   // bare：衣服那幾層不畫乳暈印子（印子會蓋在衣服上面）
    const hasU = base.sh.prims.some(p => p.cloth && p.under), hasO = base.sh.prims.some(p => p.cloth && !p.under);
    const r = run(p => !p.cloth);
    let creaseM = null, hairM = null;   // 2026-11-29 肉色模式：鎖骨等摺線（shade 會把它換成身體色）先記下來
    if (Array.isArray(doll._skin)) {   // 摺線那層另外畫：線埋在皮膚下面一點點（站姿肩膀一斜，鎖骨就被蓋掉一邊）也算看得到
      const q = r.pixels, cr = run(p => p.crease === 1 && p.part === 'chest'), cd = cr.depth, rd0 = r.depth; creaseM = new Uint8Array(q.length / 4);
      for (let k = 0; k < creaseM.length; k++) if (q[k * 4 + 3] && ((q[k * 4] === 90 && q[k * 4 + 1] === 60 && q[k * 4 + 2] === 60) || (cr.pixels[k * 4 + 3] && (cd[k] > rd0[k] - 3.4 / 32 || (r.bust && r.bust[k] === 1))))) creaseM[k] = 1;   // 2026-11-29：大罩杯乳房上緣蓋到鎖骨——被乳房擋住照畫（手、頭髮擋住才不畫）
    }
    shade(r.pixels);
    let armFront = null;
    const armDark = !!(doll._mode || m.react || m.ang || doll._stance === 'cross' || (m.fg && /^c[dsq]$/.test(m.fg.kind)));   // 癱坐：撐地的手臂在身體兩側，要看得出來
    if (armDark) {   // 脫光後的姿勢、被摸的反應、生氣說話、站姿抱胸（2026-11-24）：手臂疊在身體前面的地方加深（使用者：半透明的影子疊兩層＝比較深；不用淺色）
      const isArm = (p) => !p.cloth && (p.part === 'armL' || p.part === 'armR');
      // 2026-11-23 使用者：手跟身體重疊要分前後，手在後面就不要加深（例如在乳房／罩杯下面、衣服裡面）→ 比前後時連衣服（袖子以外）一起算，手臂要在最前面才加深
      const arms = run(isArm), body = run(p => !isArm(p) && !p.sleeve && !(p.cloth && (p.part === 'armL' || p.part === 'armR'))), px = r.pixels, ad = arms.depth, bd = body.depth;
      armFront = new Uint8Array(px.length / 4);
      for (let i = 0, n = px.length / 4; i < n; i++) {
        if (arms.pixels[i * 4 + 3] && (!body.pixels[i * 4 + 3] || ad[i] > bd[i])) armFront[i] = 1;   // 2026-11-29 肉色陰影：手臂擋在前面的格子不算乳房
        if (!arms.pixels[i * 4 + 3] || !body.pixels[i * 4 + 3] || !(ad[i] > bd[i])) continue;   // 手臂在身體前面
        const j = i * 4; if (px[j] === 31 || px[j] === 78) continue;   // 頭髮蓋在手上：照舊
        px[j] = px[j] * .66; px[j + 1] = px[j + 1] * .66; px[j + 2] = px[j + 2] * .66; px[j + 3] = Math.min(255, px[j + 3] + 30);
      }
    }
    if (Array.isArray(doll._skin)) {   // 2026-11-25 測試：肉色＋一階陰影（頭髮另外畫一層當遮罩，不換色）
      const hr = run(p => p.mat === 1), hp = hr.pixels, hd = hr.depth, rd = r.depth, n = r.width * r.height, hm = new Uint8Array(n);
      for (let k = 0; k < n; k++) if (hp[k * 4 + 3] && !(rd[k] > hd[k] + .5 / 32)) hm[k] = 1;
      hairM = hm;   // depth＝世界單位/32：身體比頭髮前面半格以上＝不是頭髮（臉蓋在後面的長髮前面）
      // 臉：用空白臉模（頭頂、下巴、中線照光頭那層的頭找）；頭那層也給陰影用（下巴投到脖子上）
      const hh = run(p => p.part === 'head' && p.mat === 0 && !p.cloth), hpx = hh.pixels, Wd = hh.width;
      const headM = new Uint8Array(n); for (let k = 0; k < n; k++) if (hpx[k * 4 + 3] && !(rd[k] > hh.depth[k] + .5 / 32)) headM[k] = 1;
      const tone = skinPass(r.pixels, rd, r.width, r.height, hm, doll._skin, scale, { bust: r.bust, crease: creaseM, head: headM, arm: armFront });
      let top = -1, bot = -1, sx = 0, sn = 0;
      for (let k = 0; k < n; k++) if (hpx[k * 4 + 3]) { const y = Math.floor(k / Wd); if (top < 0) top = y; bot = y; }
      if (top >= 0) { const mid = Math.round(top + (bot - top) * .45); for (let x = 0; x < Wd; x++) if (hpx[(mid * Wd + x) * 4 + 3]) { sx += x; sn++; } }
      if (top >= 0 && sn) paintFace(r.pixels, r.width, r.height, { top, chin: bot, cx: sx / sn + .5 }, hm, doll._skin, tone, hpx, hp, m.turn || 0);
      hairPass(r.pixels, hd, hm, r.width, r.height, scale);
    }
    // 衣服那幾層不畫皮膚上的標記（乳房輪廓弧線等 mat 2／摺線、乳暈印子、乳頭：浮在皮膚表面或直接印上去，會穿出衣服、在衣服上留一圈；T 恤做形狀時也不跟著乳頭凸起）
    // 2026-11-29 加速（使用者：第一次脫衣服超久）：內衣、外衣那兩層以前連身體整個重畫一次只為了算誰擋誰（一格 6 次 render 裡最貴的兩次）
    //   → 只畫那層的布，前後用第一次畫的身體深度比：身體明顯在布前面（手、手臂）才擋；差一點點（乳頭頂穿 T 恤那種）照舊算布蓋住
    const rd0 = r.depth, rb0 = r.bust, OCC = 1.6 / 32, bodyFront = (L) => { const m = new Uint8Array(L.depth.length); for (let i = 0; i < m.length; i++) if (r.pixels[i * 4 + 3] && !(rb0 && rb0[i]) && rd0[i] > L.depth[i] + (hairM && hairM[i] ? 0 : OCC)) m[i] = 1; return m; };   // 頭髮貼在布上：一點點在前面就擋住布   // 乳房（乳暈、乳頭）不會擋在布前面：頂穿也算布蓋住
    if (hasU) { const U = run(p => p.cloth && p.under && p.mat !== 2 && !p.crease && !p.nip, true); veil(r.pixels, U.pixels, false, null, bodyFront(U)); }
    if (hasO) {
      const o = capH.inCloth   // 手伸進衣服裡（inCloth）：照舊連身體一起畫（那隻手不畫＝布蓋住它）；其他只畫外衣的布
        ? run(p => (!p.cloth || !p.under) && p.mat !== 2 && !p.crease && !p.nip && !p.inCloth, true)
        : run(p => p.cloth && !p.under && p.mat !== 2 && !p.crease && !p.nip, true), px = r.pixels, od = o.depth, oFront = capH.inCloth ? null : bodyFront(o);
      // T 恤上被底下的東西（乳暈、胸罩邊）穿出來的小洞：上下左右 7 格人偶單位內都碰得到布 → 也當成布（外衣是不透明的）
      { const Wo = o.width, Ho = o.height, op = o.pixels, R0 = Math.max(6, Math.round(7 * scale)), isC = (x, y) => { if (x < 0 || y < 0 || x >= Wo || y >= Ho) return false; const c = clothAt(op, (y * Wo + x) * 4); return c === 1 || c === 3; };
        const fill = [];
        for (let y = 0; y < Ho; y++) for (let x = 0; x < Wo; x++) {
          const j = (y * Wo + x) * 4; if (clothAt(op, j)) continue;   // 那一層空著（什麼都沒畫到）的也算洞
          let l = 0, rr = 0, u2 = 0, dn = 0;
          for (let t = 1; t <= R0 && !(l && rr && u2 && dn); t++) { if (!l && isC(x - t, y)) l = (y * Wo + x - t) * 4 + 1; if (!rr && isC(x + t, y)) rr = 1; if (!u2 && isC(x, y - t)) u2 = 1; if (!dn && isC(x, y + t)) dn = 1; }
          if (l && rr && u2 && dn) fill.push([j, l - 1]);   // 用左邊那塊布的顏色補（黑馬甲上的洞補黑的）
        }
        for (const [j, from] of fill) { op[j] = op[from]; op[j + 1] = op[from + 1]; op[j + 2] = op[from + 2]; op[j + 3] = 255; } }
      veil(px, o.pixels, true, doll.cloth === 'tee' || (doll.wear && doll.wear.white) ? TEE_WHITE : null, oFront);
      // 外衣不透明，胸型靠 T 恤自己的形狀打光（光從上面來）：布面往下、往後斜（乳房下面垂下來那一片）暗一點，往上斜（上胸）亮一點。
      //   深度＝(y＋z)/32 → 往下一列：每往下 1 格人偶單位，布往前多少 s＝32·Δ深度·scale＋1（直立的面＝0）。先平均一下去掉雜訊。
      const Wd = o.width, Hd = o.height, n = Wd * Hd, sv = new Float32Array(n), wt = new Float32Array(n), op = o.pixels;
      for (let y = 1; y < Hd - 1; y++) for (let x = 0; x < Wd; x++) {
        const i = y * Wd + x; if (!clothAt(op, i * 4) || !clothAt(op, (i - Wd) * 4) || !clothAt(op, (i + Wd) * 4)) continue;
        const sl = 32 * (od[i + Wd] - od[i - Wd]) / 2 * scale + 1; if (!(Math.abs(sl) < 6)) continue;
        sv[i] = sl; wt[i] = 1;
      }
      const R = Math.max(2, Math.round(2 * scale)), blur = (src, dst, horiz) => {   // 平均 2 格人偶單位：布管一條條的起伏不要畫成條紋
        for (let y = 0; y < Hd; y++) for (let x = 0; x < Wd; x++) {
          let a2 = 0; const lo = horiz ? Math.max(0, x - R) : Math.max(0, y - R), hi = horiz ? Math.min(Wd - 1, x + R) : Math.min(Hd - 1, y + R);
          for (let t = lo; t <= hi; t++) a2 += src[horiz ? y * Wd + t : t * Wd + x];
          dst[y * Wd + x] = a2;
        }
      };
      const t1 = new Float32Array(n), s2 = new Float32Array(n), w1 = new Float32Array(n), w2 = new Float32Array(n);
      blur(sv, t1, true); blur(t1, s2, false); blur(wt, w1, true); blur(w1, w2, false);
      for (let i = 0; i < n; i++) {
        const j = i * 4; if (!clothAt(op, j) || !px[j + 3] || !w2[i]) continue;
        const sl = s2[i] / w2[i];
        // Three broad fabric tones instead of a smooth grey gradient. Cool shadows,
        // warm highlights, with the existing folds and seams kept in the material mask.
        const q = sl < -.32 ? [.84, .84, .89] : sl > .65 ? [1.035, 1.025, 1.01] : [1, 1, 1];
        px[j] = Math.min(255, px[j] * q[0]); px[j + 1] = Math.min(255, px[j + 1] * q[1]); px[j + 2] = Math.min(255, px[j + 2] * q[2]);
      }
    }
    if (capH.h) pasteHands(r, capH.h, scale, cv, armDark, hasO, Array.isArray(doll._skin) ? doll._skin : null);
    return r;
  }

  // 2026-11-23 像素手（使用者看過草稿：不畫指縫深線、手指拉長；手臂縮短 12% 那版；之後：手指加粗到 2 格，併攏／重疊的手指直接合成一塊、不畫分隔線）：
  //   每個手勢一張小像素圖（# ＝手），a＝手腕在圖上的位置、d＝圖上手指朝的方向；貼的時候照前臂在畫面上的方向轉（最近點取樣），
  //   右手（畫面右邊那隻）左右翻；那一格前面有東西（身體比手腕更靠鏡頭）就不畫＝被擋住
  const HAND_SPR = {
    flat: { a: [4.5, 0], d: [0, 1], rows: ['..#####...', '..#####...', '.#######..', '.########.', '.#########', '########.#', '########.#', '########.#', '########..', '########..', '##.#####..', '##.##.##..', '##.##.##..', '...##.##..', '...##.##..', '....#.....'] },
    open: { a: [6, 13.5], d: [0, -1], rows: ['......##......', '...##.##.##...', '...##.##.##...', '##.##.##.##...', '##.##.##.##...', '##.##.##.##.##', '##.##.##.##.##', '###########.##', '#############.', '.###########..', '.##########...', '..########....', '...######.....', '...######.....'] },
    grip: { a: [0, 2.5], d: [1, 0], rows: ['.#######....##', '###########.##', '#############.', '#############.', '.############.', '..##.##.##.##.', '..##.##.##.##.', '...#..#..#..#.'] },
    cup: { a: [6, 11.5], d: [0, -1], rows: ['##..##..##..##.', '##..##..##..##.', '.##.##..##.##..', '.##.##..##.##..', '..##.##.##.##..', '..###########..', '##.#########...', '.###########...', '..#########....', '...#######.....', '...######......', '...######......'] },
    fist: { a: [5.5, 9.5], d: [0, -1], rows: ['.##.##.##..', '##########.', '###########', '###########', '###########', '##########.', '.#########.', '..#######..', '...#####...', '...#####...'] },
  };
  function pasteHands(r, hands, scale, cv, dark, hasO, skin) {
    const W = r.width, Hh = r.height, px = r.pixels, dep = r.depth, k = scale / 2;   // 圖是照 scale 2 畫的
    for (const h of hands) {
      if ((h.hide && hasO) || h.g === 'none') continue;   // 伸進衣服裡／塞在手臂下面
      const S = HAND_SPR[h.g] || HAND_SPR.flat, mir = h.part === 'armR', sw = Math.max(...S.rows.map(q => q.length));
      const a = mir ? [sw - S.a[0], S.a[1]] : S.a, bd = mir ? [-S.d[0], S.d[1]] : S.d;
      const wx = (cv.ax + 1.1 * h.w[0]) * scale, wy = (cv.ay - h.w[2]) * scale;   // 正面：畫面 x＝世界 x × GIRTH 1.1
      let tx = h.d[0] * 1.1, ty = -h.d[2]; const tl = Math.hypot(tx, ty);
      const th = tl < .25 ? 0 : Math.atan2(ty, tx) - Math.atan2(bd[1], bd[0]), c = Math.cos(th), sn = Math.sin(th);
      const yF = h.w[1] + (h.r || 1.2) * .6 + (h.g === 'fist' || h.g === 'grip' ? 1.5 : 0);   // 手的前面（比手腕中心靠前一點；拳頭、抓握的手比較厚，叉腰的拳頭靠在腰側）
      const R = Math.ceil(Math.hypot(sw, S.rows.length) * k) + 1;
      for (let oy = Math.floor(wy - R); oy <= wy + R; oy++) for (let ox = Math.floor(wx - R); ox <= wx + R; ox++) {
        if (ox < 0 || oy < 0 || ox >= W || oy >= Hh) continue;
        const dx = (ox + .5 - wx) / k, dy = (oy + .5 - wy) / k;
        const sx = Math.floor(a[0] + c * dx + sn * dy), sy = Math.floor(a[1] - sn * dx + c * dy);   // 反轉回圖上
        if (sy < 0 || sy >= S.rows.length) continue;
        const row = S.rows[sy], cx = mir ? sw - 1 - sx : sx;
        if (cx < 0 || cx >= row.length || row[cx] !== '#') continue;
        const i = oy * W + ox, j = i * 4;
        const hd = (1.65 * yF - ((oy + .5) / scale - cv.ay)) / 32;   // 跟 render 的 depth 同一套
        if (Number.isFinite(dep[i]) && dep[i] > hd + .03) continue;   // 前面有身體（乳房等）擋住
        // 肉色模式（2026-11-25 測試）：手是肉色，手的外緣（圖上旁邊是空格）用深一階的肉色（不畫黑邊）
        const rim = (yy, xx) => { const rw = S.rows[yy]; const c2 = mir ? sw - 1 - xx : xx; return !rw || c2 < 0 || c2 >= rw.length || rw[c2] !== '#'; };
        const q = skin ? (rim(sy, sx - 1) || rim(sy, sx + 1) || rim(sy - 1, sx) || rim(sy + 1, sx) ? [...skinShadow(skin), 255] : [skin[0], skin[1], skin[2], 255])
          : dark && px[j + 3] ? [34, 30, 42, 234] : [51, 45, 64, 204];
        px[j] = q[0]; px[j + 1] = q[1]; px[j + 2] = q[2]; px[j + 3] = q[3];
      }
    }
  }

  // ---------------------------------------------------------------- droom 人偶＋worker
  let F = null, loading = null, worker = null, workers = [], seq = 0;
  // 2026-11-21：一格要 1～2 秒 → 開好幾個 worker 一起算（核心數 −1，最多 4 個），算好的格子存進 IndexedDB，下次打開直接拿
  const POOL = Math.max(1, Math.min(4, ((navigator.hardwareConcurrency || 2) - 1)));
  const waiters = new Map();
  function loadDroom() {
    if (F) return Promise.resolve(F);
    if (!loading) loading = fetch(DROOM_URL).then(r => r.text()).then(src => {
      const box = {};
      new Function('globalThis', 'module', src)(box, undefined);   // 兩個人偶檔都叫 RoomDoll → 另外裝，不蓋掉房間用的
      F = box.RoomDoll;
      try {
        const code = `const F=(${F.factorySource})();const reactOf=${reactOf};const motion=${motion};const fgArmPts=${fgArmPts};const fgArm=${fgArm};const braPiece=${braPiece};const pantyPiece=${pantyPiece};const deform=${deform};const shade=${shade};const skinShadow=${skinShadow};const skinPass=${skinPass};const FACE_BLANK=${JSON.stringify(FACE_BLANK, (kk, v) => (kk === 'grid' ? undefined : v))};const paintFace=${paintFace};const hairPass=${hairPass};const clothAt=${clothAt};const TEE_WHITE=${JSON.stringify(TEE_WHITE)};const veil=${veil};const HAND_SPR=${JSON.stringify(HAND_SPR)};const pasteHands=${pasteHands};const drawFrame=${drawFrame};const CV=${JSON.stringify(CV)};const cache={};
onmessage=(e)=>{const j=e.data;try{const r=drawFrame(F,cache,j.doll,j.pose,j.f,j.n,${SCALE},j.cv);postMessage({id:j.id,w:r.width,h:r.height,px:r.pixels},[r.pixels.buffer]);}catch(err){postMessage({id:j.id,err:String(err)});}};`;
        const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
        for (let i = 0; i < POOL; i++) {
          const w = new Worker(url); w.busy = 0;
          w.onmessage = (e) => { w.busy--; const cb = waiters.get(e.data.id); if (cb) { waiters.delete(e.data.id); cb(e.data); } };
          workers.push(w);
        }
        worker = workers[0];
      } catch { worker = null; }
      return F;
    });
    return loading;
  }
  const mainCache = {};
  function renderFrame(doll, pose, f) {
    if (workers.length) {
      const id = ++seq, w = workers.reduce((a, b) => (b.busy < a.busy ? b : a));
      w.busy++;
      return new Promise((res) => { waiters.set(id, res); w.postMessage({ id, doll, pose, f, n: nOf(pose), cv: cvOf(doll) }); });
    }
    const r = drawFrame(F, mainCache, doll, pose, f, nOf(pose), SCALE, cvOf(doll));
    return Promise.resolve({ w: r.width, h: r.height, px: r.pixels });
  }

  // ---------------------------------------------------------------- 算好的格子存在手機裡（IndexedDB，PNG）
  //   鑰匙＝程式版本（動作／變形／畫法的原始碼雜湊＋人偶檔）＋身形＋第幾格；程式一改就自動作廢（開頁時清掉舊版本的）。
  const CODE_HASH = (() => { const t = DROOM_URL + SCALE + String(motion) + String(fgArmPts) + String(fgArm) + String(braPiece) + String(pantyPiece) + String(deform) + String(drawFrame) + String(pasteHands) + JSON.stringify(HAND_SPR) + String(shade) + String(veil) + String(clothAt) + String(skinShadow) + String(skinPass) + String(paintFace) + String(hairPass); let h = 5381; for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return h.toString(36); })();
  let dbP = null;
  function db() {
    if (!dbP) dbP = new Promise((res) => {
      try {
        const rq = indexedDB.open('chat-shadow-frames', 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('f');
        rq.onsuccess = () => { const d = rq.result; res(d); setTimeout(() => prune(d), 8000); };
        rq.onerror = () => res(null);
      } catch { res(null); }
    });
    return dbP;
  }
  function prune(d) {   // 舊版本的格子、30 天沒用的都刪掉
    try {
      const st = d.transaction('f', 'readwrite').objectStore('f'), old = Date.now() - 30 * 864e5;
      st.openCursor().onsuccess = (e) => { const c = e.target.result; if (!c) return; if (!String(c.key).startsWith(CODE_HASH + '|') || !(c.value && c.value.at > old)) c.delete(); c.continue(); };
    } catch { /* ignore */ }
  }
  const fkey = (job, pose, f) => `${CODE_HASH}|${job.key}|${pose}|${f}`;
  async function cacheGet(k) {
    const d = await db(); if (!d) return null;
    const v = await new Promise((res) => { try { const rq = d.transaction('f').objectStore('f').get(k); rq.onsuccess = () => res(rq.result || null); rq.onerror = () => res(null); } catch { res(null); } });
    if (!v || !v.blob) return null;
    try {
      const bm = await createImageBitmap(v.blob), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bm, 0, 0); bm.close && bm.close();
      return x.getImageData(0, 0, c.width, c.height);
    } catch { return null; }
  }
  async function cachePut(k, img) {
    const d = await db(); if (!d) return;
    try {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').putImageData(img, 0, 0);
      const blob = await new Promise((res) => c.toBlob(res, 'image/png')); if (!blob) return;
      d.transaction('f', 'readwrite').objectStore('f').put({ blob, at: Date.now() }, k);
    } catch { /* 存不下就算了 */ }
  }
  /** 把某一組（例如剛被摸的部位）插隊到最前面先算（RP5 那邊也插隊）。 */
  function bump(job, pose) {
    if (job && job.srv && !SRV.off) srvLoad(job, pose, 0);
    if (!job.todo) return;
    const mine = job.todo.filter(([p]) => p === pose);
    job.todo = mine.concat(job.todo.filter(([p]) => p !== pose));
  }

  // ---------------------------------------------------------------- 2026-11-24 RP5 背景算（使用者：手機算圖又慢又燙）
  //   每一組動作：手機 IndexedDB 有整組就直接用；沒有就把「人偶＋動作」送 /api/shadow-set 排隊，RP5 一次算完整組存成圖庫，
  //   前台每隔一下問一次，好了下載那張橫排 PNG 切成一格一格（也存進 IndexedDB）。連不上後台（例如沒有 Node）才回到手機自己算。
  const SRV = { off: false };
  const srvApi = new URL('/api/shadow-set', (document.currentScript && document.currentScript.src) || location.href).href;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function srvJson(url, body) {
    for (let k = 0; ; k++) {   // 手機切到背景時連線常被斷：網路錯誤（沒有狀態碼）等一下再試，試 6 次（約半分鐘）才放棄
      let r;
      try { r = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' }); }
      catch (e) { if (k >= 5) throw e; await sleep(2000 + 1000 * k); continue; }
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { const e = new Error(j.detail || ('HTTP ' + r.status)); e.status = r.status; throw e; }
      return j;
    }
  }
  async function srvFrames(url, w, h, n) {   // 橫排 PNG → n 格 ImageData
    const blob = await (await fetch(url)).blob(), bm = await createImageBitmap(blob);
    const c = document.createElement('canvas'); c.width = w * n; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bm, 0, 0); bm.close && bm.close();
    const out = []; for (let i = 0; i < n; i++) out.push(x.getImageData(i * w, 0, w, h));
    return out;
  }
  /** 這一組交給 RP5：prio 小的先算（0＝馬上要播）。同一組已經在等就只更新急不急。 */
  function srvLoad(job, pose, prio) {
    job.srv = job.srv || {};
    const st = job.srv[pose];
    if (st) { if (prio < st.prio && !st.done) { st.prio = prio; st.bump = true; } return; }
    const me = job.srv[pose] = { prio, done: false, bump: false };
    job.sets[pose] = job.sets[pose] || [];
    const n = nOf(pose);
    (async () => {
      // ① 手機裡有整組（以前算過）：直接用
      const ks = Array.from({ length: n }, (_, f) => fkey(job, pose, f)), have = await Promise.all(ks.map(cacheGet));
      if (job.dead) return;
      if (have.every(Boolean)) { have.forEach((img, f) => { job.sets[pose][f] = img; }); me.done = true; if (isReady(job) && !job.sentReady) { job.sentReady = true; sync(); } return; }
      // ② 送 RP5 排隊、等它算好
      let r;
      try {
        r = await srvJson(srvApi, { doll: job.doll, pose, prio: me.prio });
        while (r.status !== 'done') {
          if (job.dead) return;
          if (r.status === 'error') throw new Error(r.error || '後台算圖失敗');
          await sleep(r.status === 'running' ? 1500 : Math.min(10000, 2000 + 1500 * (r.ahead || 0)));   // 排在後面的少問幾次
          if (me.bump) { me.bump = false; r = await srvJson(srvApi, { doll: job.doll, pose, prio: me.prio }); continue; }   // 要插隊：再送一次（同一組會合併、只把順序往前）
          r = await srvJson(srvApi + '/' + r.id).catch((e) => {   // 伺服器重開過（工作不見了）：重新送單
            if (e.status === 404 || e.status === 410) return srvJson(srvApi, { doll: job.doll, pose, prio: me.prio });
            throw e;
          });
        }
        const imgs = await srvFrames(r.url, r.w, r.h, r.n);
        if (job.dead) return;
        imgs.forEach((img, f) => { job.sets[pose][f] = img; void cachePut(ks[f], img); });
        me.done = true;
        if (isReady(job) && !job.sentReady) { job.sentReady = true; sync(); }
      } catch (e) {
        // ③ 後台不行：連不上／沒有 Node → 之後都手機自己算；只是這組失敗 → 這組手機自己算
        if (!e.status || e.status === 503 || e.status === 404 && !r) SRV.off = true;   // 連不上／沒有 Node／舊伺服器沒有這個 API
        console.warn('chat_shadow: RP5 算圖不行，改手機自己算', pose, e.message);
        if (job.dead) return;
        const add = []; for (let f = 0; f < n; f++) if (!job.sets[pose][f]) add.push([pose, f]);
        // 2026-11-29 修：一整批都退回手機時，以前每組都插到最前面（最後失敗的最先算，順序整個亂掉）→ 急的（摸、噴水、脫衣：prio ≤1）才插隊，其他照原本順序接在後面
        job.todo = me.prio <= 1 ? add.concat(job.todo || []) : (job.todo || []).concat(add);
        if (!job.running) runLocal(job);
      }
    })();
  }

  // ---------------------------------------------------------------- 畫面
  let wrap = null, canvas = null, ctx = null;
  let cur = null;          // { key, sets: { breathe: ImageData[], talk: ImageData[] }, dead }
  let talkUntil = 0, raf = 0, clock = 0, lastT = 0, mode = 'breathe';

  function ensureEl() {
    if (wrap) return wrap;
    const talk = document.querySelector('#portrait-sheet .talk');
    if (!talk) return null;
    wrap = document.createElement('div');
    wrap.id = 'chat-shadow';
    wrap.hidden = true;
    wrap.setAttribute('aria-hidden', 'true');
    canvas = document.createElement('canvas');
    canvas.width = CV.w * SCALE; canvas.height = CV.h * SCALE;
    ctx = canvas.getContext('2d');
    // 2026-11-22 手指插入：鏡頭靠近＝整個黑影（連同玩家的手那層）一起放大 → 多一層 zoom 包住畫布和手
    FG.zoom = document.createElement('div');
    FG.zoom.className = 'cs-zoom';
    FG.zoom.style.cssText = 'position:relative;width:100%;height:100%;display:flex;align-items:flex-end;justify-content:center;transform-origin:50% 50%';
    FG.hand = document.createElement('canvas');
    FG.hand.width = canvas.width; FG.hand.height = canvas.height;
    FG.hand.style.cssText = 'position:absolute;pointer-events:none;filter:none';
    FG.hand.hidden = true;
    FG.zoom.append(canvas, FG.hand);
    wrap.appendChild(FG.zoom);
    talk.insertBefore(wrap, talk.firstChild);
    return wrap;
  }

  function spec() {
    try { return typeof window.RoomLookProvider === 'function' ? window.RoomLookProvider() : null; } catch { return null; }
  }

  /** 身形＋衣著＋姿勢 → droom 人偶（聊天和 testword 測試台共用）。st：脫衣進度 0～3；undressing：脫衣對話（美人魚坐姿）；
   *  mode：脫光後的姿勢（cover／fondle／touch），沒給就照關係（妻子以下 cover、妻子 wifePick）。 */
  /** 站姿手勢：照外觀（同一個魅子永遠一樣）三選一。 */
  function stanceOf(look) {
    const t = JSON.stringify([look?.hair, look?.face, look?.eyes, look?.eye_color, look?.height_cm, look?.cup, look?.build]);
    let h = 7; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
    return ['down', 'back', 'cross'][h % 3];
  }
  function dollOf(s, st, undressing, mode) {
    const doll = F.lookToDoll(s.look || null, { outfit: s.outfit, undressStage: st, belly: s.belly });
    if (s.noHair) doll._noHair = 1;
    if (Array.isArray(s.skin)) doll._skin = s.skin;   // 2026-11-25 測試：肉色＋一階陰影（skinPass）
    doll._stance = stanceOf(s.look);
    if (s.posture && s.posture !== 'normal') doll._posture = s.posture;   // 2026-11-26 站姿（RoomLookProvider 照心情、個性、關係給）   // 2026-11-24 使用者：平常站著手抱胸／放背後／自然放下，每個魅子固定一種   // 2026-11-23 edit_pic 臉模型：同一個姿勢另外算一張光頭（肉臉），AI 畫臉、再蓋回頭髮
    doll.heels = true;   // 2026-11-25 使用者：魅魔都穿高跟鞋（黑色尖頭包鞋＋細跟，約 6 公分；只有站著的身體 idle 有，坐著 mermaid 那套不穿）
    Object.assign(doll, shapeOf(s.look?.breast_shape));
    if (/外擴/.test(String(s.look?.breast_splay || ''))) doll.splay = 'wide';   // 外擴是另一個維度（2026-11-21 使用者：例如木瓜型＋外擴、母乳型＋外擴）
    doll.areola = areolaOf(s.look?.areola);
    // 穿著（使用者：一開始是 droom 那套白色 T 恤＋胸罩＋丁字褲；穿胸罩乳房變挺）：跟脫衣進度 undress.stage 走——
    //   0 白色 T 恤（裡面穿胸罩）＋丁字褲、1 胸罩＋丁字褲、2 只剩丁字褲、3 全裸。不畫她衣櫃裡的衣服（裙子也不畫）。
    doll.skirt = '';
    if (undressing) doll._body = 'mermaid';
    // 一般聊天、脫光以後（使用者）：妻子以下害羞——一手遮胸（壓得胸部更挺更圓）、一手遮下體、側臉看旁邊；
    //   妻子以上主動——站著兩手托著乳房揉，或坐下來摸陰唇、抬頭（每次打開聊天隨機一種）
    if (!undressing) doll._tier = s.tier || (s.wife ? 'wife' : 'stranger');   // 被摸的反應照關係帶
    if (!undressing && st >= 3) {
      const md = mode || (!s.wife ? 'cover' : wifePick === 'touch' ? 'touch' : 'fondle');
      if (md !== 'none') { doll._mode = md; if (md === 'touch') doll._body = 'mermaid'; }
    }
    let noBra = false;
    const w0 = wearOf(s.outfit), bikini = !!(w0 && w0.top === 'bikini');   // 2026-11-22 使用者：比基尼脫掉就是全裸（沒有胸罩、內褲那兩階）
    if (bikini && st >= 1) { doll.pants = ''; if (st <= 2) doll.wear = { top: null, bottom: 'bikini', dress: false }; return doll; }   // 上面解掉了、下面還在（脫的動畫中間那一階）
    if (st === 0) {   // 2026-11-21 使用者：畫她衣櫃裡的衣服（對照表 WEAR_OF）
      const w = wearOf(s.outfit);
      if (w) { doll.wear = w; noBra = !!w.noBra; if (!noBra) doll.underBra = true; if (w.noPants) doll.pants = ''; if (bikini) doll.bikiniSupport = true; }   // 比基尼：托高成水球、不集中、外擴照舊
      else if (w === null) doll.cloth = 'bra';
      else { doll.cloth = 'tee'; doll.underBra = true; }
    }
    else if (st === 1) doll.cloth = 'bra';
    if (st <= 1 && !noBra) { doll.braSupport = true; doll.gap = 'close'; doll.splay = 0; }   // splay 0：擠在一起時乳頭朝正前方（不然往外轉 20°，乳暈跑出罩杯外側＝穿模）   // 穿胸罩：托高＋往中間集中（使用者：胸罩集中托高，乳溝超明顯，尤其巨乳）
    if (st <= 2 && !(st === 0 && doll.wear && doll.wear.noPants)) doll.pants = 'tie_thong';   // 綁帶丁字褲（使用者：要像內褲、脫的時候解開兩側的帶子）
    return doll;
  }

  /** 換人／換身形 → 重算兩組動畫；第一格到了才顯示。 */
  function prepare(s) {
    if (!F) { loadDroom().then(sync).catch(e => console.warn('chat_shadow', e)); return false; }
    // 脫衣對話中（使用者）：美人魚坐姿；脫衣進度釘在 pinStage，脫衣動畫播完才換到下一階
    const undressing = pinStage != null;
    // 2026-11-25 站著脫（一般聊天）：動畫播完那一件才換到下一階（standPin），不坐下
    const st = Math.max(0, Math.min(3, Number(undressing ? pinStage : standPin != null ? standPin : s.undressStage) || 0));
    const doll = dollOf(s, st, undressing, null);
    const key = JSON.stringify(doll);
    if (cur && cur.key === key) return isReady(cur);
    if (cur) cur.dead = true;
    if (canvas) canvas.dataset.f = '';   // 新的一組：格名跟上一組一樣（breathe0…）也要重畫
    const job = cur = { key, sets: { breathe: [], talk: [] }, dead: false, P: F.proportions ? F.proportions(doll) : null, cv: cvOf(doll), stage: st, bikini: !!(doll.wear && (doll.wear.top === 'bikini' || doll.wear.bottom === 'bikini')) };
    const todo = [];
    if (undressing) {
      // 脫衣對話（使用者）：平常顯示立繪，黑影只在她答應脫的時候出來播動畫 → 只預載下一件的脫衣動畫
      if (st < 3) { const a = animOf(doll, st); job.anim = a; job.sets[a] = []; for (let f = 0; f < nOf(a); f++) todo.push([a, f]); }
    } else {
      // 順序（使用者：摸她沒動作）：先第一格呼吸（人先出來）→ 被摸的反應（站著才摸得到）→ 其他呼吸 → 說話
      // 2026-11-29 使用者（3× 之後脫衣、高潮倒下變得不容易）：3× 一格要算比較久，排在後面的脫衣動畫、癱坐常常還沒好
      //   → 癱坐「坐下去」和「站著脫下一件」排到被摸的反應後面、其他呼吸前面先算（癱坐循環、脫完以後照舊排後面）
      todo.push(['breathe', 0]);
      const RP = reactPoses(s), standing = cvOf(doll) === CV;
      if (standing) for (const r of RP.now) { job.sets[r] = []; for (let f = 0; f < NA_OF[r]; f++) todo.push([r, f]); }
      if (standing && doll._mode !== 'touch') { job.sets.col_d = []; for (let f = 0; f < NA_OF.col_d; f++) todo.push(['col_d', f]); }
      if (standing && st < 3) { const a = animOf(doll, st); job.sets[a] = []; for (let f = 0; f < nOf(a); f++) todo.push([a, f]); }
      for (let f = 1; f < N; f++) todo.push(['breathe', f]);
      for (let f = 0; f < N; f++) todo.push(['talk', f]);
      if (cvOf(doll) === CV) for (const r of RP.more) { job.sets[r] = []; for (let f = 0; f < NA_OF[r]; f++) todo.push([r, f]); }   // 態度變了才用到的反應
      if (cvOf(doll) === CV && !doll._mode) for (const a of ANGS_PLAY) { job.sets[a] = []; for (let f = 0; f < NA_OF[a]; f++) todo.push([a, f]); }   // 生氣說話（站著、還沒脫光）
      if (doll._mode === 'touch') { job.sets.peak = []; for (let f = 0; f < NA_OF.peak; f++) todo.push(['peak', f]); }   // 忽然仰頭（偶爾播）
      if (cvOf(doll) === CV && doll._mode !== 'touch') for (const c of ['col_q', 'col_s']) { job.sets[c] = []; for (let f = 0; f < NA_OF[c]; f++) todo.push([c, f]); }   // 噴水後癱坐（2026-11-22）：先在背景算好（算過的存起來，下次直接拿），放開時才坐得下去
    }
    job.todo = todo; job.doll = doll; job.running = 0;
    runJob(job);
    return false;
  }
  /** 這一組要再多算一段（例如手指插入的反應）：排到最前面；工人都閒著就再開。 */
  function ensureSet(job, pose) {
    if (!job || job.dead || job.sets[pose]) return;
    if (!SRV.off) { srvLoad(job, pose, 1); return; }
    job.sets[pose] = [];
    const add = []; for (let f = 0; f < nOf(pose); f++) add.push([pose, f]);
    job.todo = add.concat(job.todo || []);
    if (!job.running) runLocal(job);
  }
  /** 開始算這個人偶要用的所有動作：先交給 RP5（照 todo 的先後排隊），後台不行才手機自己算。 */
  function runJob(job) {
    if (SRV.off) return runLocal(job);
    const order = [];
    for (const [p] of job.todo) if (!order.includes(p)) order.push(p);
    job.todo = [];
    order.forEach((p, i) => srvLoad(job, p, Math.min(9, 2 + i)));
  }
  // 2026-11-24 使用者：要用有空的時間做——魅子在房間裡（還沒打開聊天）就把她可能用到的整套動作用最低的順序送 RP5，
  //   伺服器沒有急件時才算；打開聊天時 prepare 會把同一組的順序提高。只送單、不等（不輪詢），好了就在 RP5 的圖庫裡。
  let warmKey = '', warmPinUntil = 0;
  // 2026-11-29 使用者（第一次脫衣服超久）：找空檔先畫——召喚、出門換好回來要穿的那套、早上換衣服時（pregenSummonBundle 叫 ChatShadow.prewarm(spec)）
  //   也送；一次排完整條：現在這一階到全裸，每一階的呼吸、說話、被摸、癱坐、手指，加上每一件的脫衣（站著、坐著）。
  //   順序：這一階要馬上用的 6 → 這一階其他 7～8 → 下一階 7～9 → 更後面 9。group＋gen：同一批新的送到，RP5 把舊一批還沒開始的取消（換衣服以後舊的不用畫）。
  function prewarm(sIn) {
    if (SRV.off) return;
    if (!sIn && Date.now() < warmPinUntil) return;   // 剛照指定的魅子送過（召喚中、她還不是房間那位）：每 30 秒那輪先別用房間那位蓋掉
    const s = sIn || spec();
    if (!s) return;
    if (!F) { loadDroom().then(() => prewarm(sIn)).catch(() => {}); return; }
    if (sIn) warmPinUntil = Date.now() + 10 * 60000;
    const st0 = Math.max(0, Math.min(3, Number(s.undressStage) || 0));
    const k = JSON.stringify([s.look, s.outfit, st0, s.tier, s.wife, s.belly, s.reacts, s.skin, s.posture]);
    if (k === warmKey) return;
    warmKey = k;
    let h = 5381; for (let i = 0; i < k.length; i++) h = ((h * 33) ^ k.charCodeAt(i)) >>> 0;
    const gen = h.toString(36), list = [];
    const stand = (d) => cvOf(d) === CV, cap = (x) => Math.min(9, x);
    for (let st = st0; st <= 3; st++) {
      const P0 = st === st0 ? 6 : st === st0 + 1 ? 7 : 9;
      const modes = st >= 3 && s.wife ? ['fondle', 'touch'] : [null];   // 妻子脫光：每次打開隨機一種，兩種都先算
      for (const md of modes) {
        const d0 = dollOf(s, st, false, md);
        list.push([d0, 'breathe', P0]);
        if (stand(d0) && d0._mode !== 'touch') list.push([d0, 'col_d', P0]);   // 噴水癱坐（坐下去）
        if (stand(d0) && st < 3 && !md) list.push([d0, animOf(d0, st), P0]);   // 站著脫下一件
        list.push([d0, 'talk', P0]);
        if (stand(d0)) { const RP = reactPoses(s); for (const r of RP.now) list.push([d0, r, cap(P0 + 1)]); for (const r of RP.more) list.push([d0, r, cap(P0 + 2)]); }
        if (stand(d0) && !d0._mode) for (const a of ANGS_PLAY) list.push([d0, a, cap(P0 + 2)]);
        if (d0._mode === 'touch') list.push([d0, 'peak', cap(P0 + 1)]);
        if (stand(d0) && d0._mode !== 'touch') for (const c of ['col_q', 'col_s', ...COL_PLAY]) list.push([d0, c, cap(P0 + 2)]);
        if (stand(d0)) for (const f of ['fg_r0', 'fg_w0', 'fg_r1', 'fg_w1', 'fg_r2', 'fg_w2', 'fg_rx', 'fg_wx']) list.push([d0, f, cap(P0 + 2)]);
      }
      if (st < 3) { const du = dollOf(s, st, true, null); list.push([du, animOf(du, st), cap(P0 + 1)]); }   // 坐著脫下一件（脫衣對話）
    }
    list.forEach(([doll, pose, prio]) => {
      fetch(srvApi, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doll, pose, prio, group: 'room', gen }) })
        .then((r) => { if (r.status === 404 || r.status === 503) SRV.off = true; }).catch(() => {});
    });
  }
  function runLocal(job) {
    const doll = job.doll;
    const runner = async () => {
      job.running++;
      try { while (!job.dead && job.todo.length) {
        const [pose, f] = job.todo.shift(), k = fkey(job, pose, f);
        let img = await cacheGet(k);
        if (job.dead) return;
        if (!img) {
          const r = await renderFrame(doll, pose, f);
          if (job.dead) return;
          if (r.err) { console.warn('chat_shadow', r.err); job.todo = []; return; }
          img = new ImageData(new Uint8ClampedArray(r.px), r.w, r.h);
          void cachePut(k, img);
        }
        job.sets[pose][f] = img;
        if (isReady(job) && !job.sentReady) { job.sentReady = true; sync(); }
      } } finally { job.running--; }
    };
    for (let i = 0; i < Math.max(1, workers.length); i++) void runner();   // 每個 worker 一條（第一格呼吸一定先拿走）
  }

  /** 這一組可以顯示了嗎：一般＝第一格呼吸好了；脫衣中＝脫衣動畫整段好了。 */
  function isReady(job) { return job.anim ? full(job.sets[job.anim], nOf(job.anim)) : !!job.sets.breathe[0]; }
  function full(set, n = N) { if (!set || set.length < n) return false; for (let i = 0; i < n; i++) if (!set[i]) return false; return true; }
  function draw(img, tag) {
    if (canvas.width !== img.width || canvas.height !== img.height) { canvas.width = img.width; canvas.height = img.height; }   // 站著↔坐著畫布大小不同
    ctx.putImageData(img, 0, 0); canvas.dataset.f = tag;
    const fb = feetRow(img);
    if (fb !== canvas._feet) { canvas._feet = fb; placeFeet(); }
  }
  // ---------------------------------------------------------------- 站在對話框上面（使用者：不要被對話框擋到，差 2 px）
  const feetCache = new WeakMap();
  /** 這一格她最低的那一列（腳底／坐著的屁股、腿）。 */
  function feetRow(img) {
    let y = feetCache.get(img);
    if (y == null) {
      const { width: w, height: h, data } = img; y = h - 1;
      scan: for (; y >= 0; y--) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3]) break scan;
      feetCache.set(img, y);
    }
    return y;
  }
  /** 脫衣對話（使用者）：立繪的底端也在對話框上緣上面 2 px（平常的聊天照舊：立繪貼畫面底、下半身被對話框蓋住）。 */
  // 2026-11-25 使用者：半身立繪時鍵盤出來，立繪不要縮小、位置不要改變——跟黑影一樣：鍵盤出來那一刻把立繪的上緣、高度釘成像素
  //   （用鍵盤出來之前最後一次排好的位置；畫面本身會變矮的手機一出來就已經被擠了），鍵盤收起來才放開、重新照對話框排。
  let pPin = null, pLast = null;
  function pinPortrait(img, sheet) {
    const shown = !sheet.hidden && !img.hidden;
    const up = shown && keyboardUp();
    if (up && !pPin) {
      const r = pLast || img.getBoundingClientRect();
      if (r.height > 0) { pPin = { top: r.top, h: r.height }; Object.assign(img.style, { top: r.top + 'px', height: r.height + 'px', bottom: 'auto', maxHeight: 'none' }); }
    } else if (!up && pPin) {
      pPin = null; img.style.top = ''; img.style.bottom = ''; img.style.height = ''; img.style.maxHeight = '';
    }
    return !!pPin;
  }
  function placePortrait() {
    const img = document.getElementById('portrait-img'), sheet = document.getElementById('portrait-sheet');
    if (!img || !sheet) return;
    if (pinPortrait(img, sheet)) return;   // 鍵盤出來：釘住不動
    placePortrait0(img, sheet);
    if (!sheet.hidden && !img.hidden) { const r = img.getBoundingClientRect(); if (r.height > 0) pLast = { top: r.top, height: r.height }; } else pLast = null;
  }
  function placePortrait0(img, sheet) {
    const box = document.getElementById('talk-box');
    let T = box ? box.getBoundingClientRect().top : 0;
    // 鍵盤出來時對話框會往上移：立繪照鍵盤出來之前的位置算（不縮小，只是被鍵盤蓋住）
    if (T > 0 && document.body.classList.contains('kb-open')) T += parseFloat(getComputedStyle(document.body).getPropertyValue('--kb')) || 0;
    const undress = sheet.classList.contains('undress-chat');
    // 2026-11-21 使用者：長按頭換成的半身立繪太低、被對話框擋到 → 一般聊天的立繪模式也放在對話框上面 2 px，上緣讓開最上面的輸入列
    const pmode = sheet.classList.contains('portrait-mode') && !img.dataset.sexStep;
    if ((undress || pmode) && !sheet.hidden && T > 0) {
      img.style.bottom = (window.innerHeight - T + 2) + 'px';
      let top = 12;
      if (undress) { const bar = sheet.querySelector('.talk-acts.undress-bar'), br = bar && !bar.hidden ? bar.getBoundingClientRect() : null; if (br && br.height) top = br.bottom + 6; }   // 脫衣按鈕在上方：立繪上緣讓開
      else { const row = document.getElementById('talk-input-row'), rr = row ? row.getBoundingClientRect() : null; if (rr && rr.height && rr.bottom < T) top = rr.bottom + 6; }   // 輸入列在上方
      img.style.height = Math.max(120, Math.min(720, T - 2 - top)) + 'px';
      img.style.maxHeight = 'none';
    } else if (img.style.bottom) { img.style.bottom = ''; img.style.height = ''; img.style.maxHeight = ''; }
  }
  /** 量對話框上緣，把黑影往上／下移到腳底剛好在對話框上面 2 px（畫布縮放會跟著高度變，量三次收斂）。 */
  // 2026-11-21 使用者：打字時鍵盤彈出，黑影不要縮小——照原本的大小、位置，只是被鍵盤蓋住。
  //   鍵盤出來（body.kb-open，或畫面高度突然矮了 80px 以上）那一刻把黑影的上緣、高度釘成像素；鍵盤收起來才放開、照對話框重新對齊。
  //   畫面本身會變矮的手機（adjustResize）：鍵盤一出來黑影就已經被擠小了 → 用鍵盤出來之前最後一次對齊好的位置（lastRect）。
  let fullH = window.innerHeight || 0, kbPin = null, lastRect = null;   // 一開始就記全高（立繪模式不會先叫 keyboardUp）
  function keyboardUp() {
    const h = window.innerHeight, ae = document.activeElement;
    if (!kbPin) fullH = Math.max(fullH, h);
    const typing = !!ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable);
    return document.body.classList.contains('kb-open') || (typing && fullH > 0 && h < fullH - 80);
  }
  window.addEventListener('orientationchange', () => { fullH = 0; setTimeout(() => { if (!kbPin && !pPin) fullH = window.innerHeight; }, 400); });
  function pinForKeyboard() {
    if (!wrap) return false;
    const up = !wrap.hidden && keyboardUp();
    if (up && !kbPin) {
      const r = lastRect || wrap.getBoundingClientRect();
      if (r.height > 0) { kbPin = { top: r.top, h: r.height }; Object.assign(wrap.style, { top: r.top + 'px', height: r.height + 'px', bottom: 'auto' }); }
    } else if (!up && kbPin) {
      kbPin = null; wrap.style.top = ''; wrap.style.height = ''; wrap.style.bottom = '';
      fullH = window.innerHeight;
    }
    return !!kbPin;
  }
  function placeFeet() {
    placePortrait();
    if (!wrap || wrap.hidden || canvas._feet == null) return;
    if (FG.st !== 'idle') return;   // 手指插入的鏡頭靠近中：畫布放大了，不要拿放大後的位置去對腳底
    if (pinForKeyboard()) return;   // 鍵盤出來：釘住不動
    const box = document.getElementById('talk-box');
    const T = box ? box.getBoundingClientRect().top : 0;
    if (!T || T <= 0) return;
    for (let i = 0; i < 3; i++) {
      const cr = canvas.getBoundingClientRect(); if (!cr.height) return;
      const k = Math.min(cr.width / canvas.width, cr.height / canvas.height);
      const feet = cr.bottom - (canvas.height - canvas._feet - 1) * k;
      const d = feet - (T - 2);
      if (Math.abs(d) < .5) break;
      const b = parseFloat(getComputedStyle(wrap).bottom) || 0;
      wrap.style.bottom = (b + d) + 'px';
    }
    const lr = wrap.getBoundingClientRect(); if (lr.height > 0) lastRect = { top: lr.top, height: lr.height };
  }

  // ---------------------------------------------------------------- 脫衣（使用者：按下脫衣、她脫了 → 黑影表演脫衣動畫）
  let reactPlay = null;   // 被摸的反應 {kind, t0}
  let angPlay = null, angPick = null;   // 生氣說話 {kind, phase, i, at}；angPick：這次生氣用叉腰還是抱胸（30 秒內同一種）
  let pinStage = null, animPlay = null, standPin = null;   // standPin：站著脫（一般聊天）時畫的是哪一階   // pinStage：脫衣對話中畫的是哪一階；animPlay：{kind, to, t0, wait}
  /** 這一階要預載哪一段脫衣動畫：一般照 ANIMS；比基尼 0＝解上面（胸罩那段）、1～2＝解下面（內褲那段）。 */
  function animOf(doll, st) {
    const w = doll.wear;
    if (w && w.top === 'bikini') return 'bra';
    if (w && w.bottom === 'bikini') return 'panties';
    if (st === 0 && w && w.bottom && !w.dress) return 'outfit';   // 2026-11-29 使用者：褲子／裙子另外脫（解開、拉拉鍊，站著往下掉、坐著順著腿拉出來）
    return ANIMS[st];
  }
  function animDone(a) {
    if (a.stand) {   // 站著脫：這件脫完換到下一階；還有下一件（脫光、比基尼下面）就接著播
      animPlay = null;
      const next = a.queue && a.queue[0];
      standPin = next ? a.to : null;
      sync();
      if (next && cur) { ensureSet(cur, next.kind); bump(cur, next.kind); animPlay = { kind: next.kind, to: next.to, stand: true, queue: a.queue.slice(1), t0: 0, wait: performance.now() }; play(); }
      return;
    }
    animPlay = null; pinStage = a.to; sync();
    if (a.then != null) { animPlay = { kind: 'panties', to: a.then, then: null, t0: 0, wait: performance.now() }; play(); }
  }
  /** 2026-11-25 站著脫（一般聊天她答應自己脫）：from→to 一件一件播（T 恤 → 胸罩 → 內褲；比基尼＝上面 → 下面），站著、不坐下。 */
  function standUndress(from, to) {
    if (!cur || from >= 3 || to <= from || cur.cv !== CV || COL.st !== 'none' || FG.st !== 'idle') { standPin = null; sync(); return; }
    const steps = [];
    if (cur.bikini && from === 0) { steps.push({ kind: 'bra', to: 2 }); if (to >= 3) steps.push({ kind: 'panties', to: 3 }); }
    else { let d0 = null; try { d0 = JSON.parse(cur.key); } catch { d0 = null; } for (let k = from; k < to; k++) steps.push({ kind: k === from && d0 ? animOf(d0, k) : ANIMS[k], to: k + 1 }); }
    standPin = from;
    sync();
    if (!cur) return;
    reactPlay = null; angPlay = null;
    ensureSet(cur, steps[0].kind); bump(cur, steps[0].kind);
    animPlay = { kind: steps[0].kind, to: steps[0].to, stand: true, queue: steps.slice(1), t0: 0, wait: performance.now() };
    play();
  }
  /** test_room_summon.js 在她決定脫一件時叫（from→to）。動畫還沒算好就等一下（最多 60 秒；2026-11-29 3× 算得慢，原 25 秒），算不出來就直接換。 */
  function undress(from, to) {
    if (pinStage == null) { standUndress(from, to); return; }
    if (!cur || from >= 3) { pinStage = to; sync(); return; }
    // 2026-11-22 使用者：脫比基尼跟脫胸罩一樣（手伸到背後解開）→ 上面先（胸罩那段），再接下面（解開兩側的結，跟丁字褲一樣）
    const bik = !!(cur.bikini && from === 0 && to >= 3);
    let d0 = null; try { d0 = JSON.parse(cur.key); } catch { d0 = null; }
    animPlay = { kind: bik ? 'bra' : d0 ? animOf(d0, from) : ANIMS[from], to: bik ? 2 : to, then: bik ? to : null, t0: 0, wait: performance.now() };
    play();   // 立繪顯示中也要跑：動畫算好就切到黑影播
  }

  function tick(t) {
    raf = 0;
    if (!wrap || !cur || (wrap.hidden && !animPlay)) return;
    const dt = Math.min(.25, lastT ? (t - lastT) / 1000 : 0); lastT = t;
    if (!tick.placed || t - tick.placed > 500) { tick.placed = t; placeFeet(); }   // 對話框晚一點才到位也對得齊
    if (animPlay) {
      const set = cur.sets[animPlay.kind];
      if (!animPlay.t0) {
        if (full(set, nOf(animPlay.kind))) { animPlay.t0 = t; draw(set[0], animPlay.kind + 0); sync(); }   // 算好了：從立繪切到黑影開始播
        else if (t - animPlay.wait > 60000) { animDone(animPlay); }   // 等太久（還沒算好）：不播，直接換
      }
      if (animPlay && animPlay.t0) {
        const i = beatFrame(animPlay.kind, t - animPlay.t0);
        if (i >= nOf(animPlay.kind)) animDone(animPlay);   // 播完：黑影淡出回到立繪，開始預載下一件（比基尼：接著播脫下面）
        else if (canvas.dataset.f !== animPlay.kind + i) draw(set[i], animPlay.kind + i);
      }
      raf = requestAnimationFrame(tick);
      return;
    }
    if (COL.st !== 'none' && FG.st === 'idle') {   // 癱坐：坐下去（一次）→ 癱坐循環 → 時間到站起來（坐下去倒著播）；蓋過呼吸、說話、被摸
      reactPlay = null; angPlay = null;
      // 坐下去的格子一格一格算好就一格一格播（不用等全部算好；手機上全部算完要十幾秒，那段時間她會一直站著）；癱坐循環還沒好就停在坐下的最後一格
      const nd = nOf('col_d'), D = cur.sets.col_d || [], Sx = cur.sets.col_s || [];
      let k = '', i = 0;
      if (COL.st === 'wait' && D[0]) { COL.st = 'down'; COL.t0 = t; COL.fi = 0; }
      if (COL.st === 'down') {
        const want = Math.floor((t - COL.t0) / 1000 * COL_FPS);
        while (COL.fi < Math.min(want, nd - 1) && D[COL.fi + 1]) COL.fi++;
        if (COL.fi < Math.min(want, nd - 1)) COL.t0 = t - COL.fi * 1000 / COL_FPS;   // 下一格還沒算好：停在這一格等
        if (COL.fi >= COL_IMPACT && !COL.impactAt) COL.impactAt = t;   // 屁股著地：忍不住又噴
        if (COL.fi >= nd - 1 && want >= nd) COL.st = 'hold';
        k = 'col_d'; i = COL.fi;
      }
      // 坐下去以後：還在噴就一邊噴一邊抖（col_q），噴完才癱坐（col_s）；那段還沒算好就停在坐下的最後一格
      const sprayEnd = COL.impactAt ? COL.impactAt + Math.max(...SPRAY[COL.style].map((w) => w[1])) + 250 : 0, Q = cur.sets.col_q || [];
      if (COL.st === 'hold') {
        if (t < sprayEnd && full(Q, nOf('col_q'))) { k = 'col_q'; i = Math.floor((t - COL.impactAt) / 1000 * COL_Q_FPS) % nOf('col_q'); }
        else if (t >= sprayEnd && full(Sx, nOf('col_s'))) { COL.st = 'sit'; COL.t0 = t; COL.until = t + COL_SIT; }
        else { k = 'col_d'; i = nd - 1; }
      }
      if (COL.st === 'sit') {
        if (COL.finger) COL.until = t + COL_SIT;   // 手指在裡面：不會起來
        if (t > COL.until) { COL.st = 'up'; COL.t0 = t; }
        else {
          // 2026-11-25：被摸那一下（遮／不遮）→ 坐著被手指插入（循環）→ 失神抽動（循環）→ 一般癱坐
          const R = COL.react, sp = spec();
          if (R && full(cur.sets[R.k], nOf(R.k))) {
            if (!R.t0) R.t0 = t;
            const q = Math.floor((t - R.t0) / COL_REACT_MS);
            if (q >= COL_REACT_SEQ.length) COL.react = null; else { k = R.k; i = COL_REACT_SEQ[q]; }
          } else if (R && t - R.wait > 4000) COL.react = null;
          if (!k && COL.finger && full(cur.sets.col_f, nOf('col_f'))) { k = 'col_f'; i = Math.floor((t - COL.t0) / 1000 * 8) % nOf('col_f'); }
          if (!k && sp && sp.stunned && full(cur.sets.col_x, nOf('col_x'))) { k = 'col_x'; i = Math.floor((t - COL.t0) / 1000 * 9) % nOf('col_x'); }
          if (!k) { k = 'col_s'; i = Math.floor((t - COL.t0) / 1000 * 6) % nOf('col_s'); }
        }
      }
      if (COL.st === 'up') { i = nd - 1 - Math.floor((t - COL.t0) / 1000 * COL_FPS); if (i < 0) { colReset(); mode = ''; } else k = 'col_d'; }
      if (k && cur.sets[k] && cur.sets[k][i]) { COL.disp = { k, i }; if (canvas.dataset.f !== k + i) draw(cur.sets[k][i], k + i); }
      if (COL.st !== 'none') { raf = requestAnimationFrame(tick); return; }
    }
    if (FG.st === 'in' && FG.pose && full(cur.sets[FG.pose], nOf(FG.pose))) FG.shown = FG.pose;   // 新的一段算好了才換（沒好之前照舊播上一段，不要掉回呼吸）
    const fgK = FG.st === 'in' && FG.shown && cur.sets[FG.shown] && full(cur.sets[FG.shown], nOf(FG.shown)) ? FG.shown : '';
    if (fgK) {   // 手在褲子裡：她的反應一直循環（蓋過呼吸、說話、被摸）；噴水那一下播痙攣
      reactPlay = null; angPlay = null;
      FG.clock += dt * FG_FPS;
      const spK = 'fg_' + fgK.charAt(3) + 'x', spI = FG.squirtAt ? Math.floor((t - FG.squirtAt) / FG_SP_MS) : -1;
      let k = fgK, i = Math.floor(FG.clock) % nOf(fgK);
      if (spI >= 0 && spI < nOf(spK) && cur.sets[spK] && full(cur.sets[spK], nOf(spK))) { k = spK; i = spI; }
      FG.disp = { k, i };
      if (canvas.dataset.f !== k + i) draw(cur.sets[k][i], k + i);
      raf = requestAnimationFrame(tick);
      return;
    }
    if (reactPlay) {   // 被摸的反應：播完回到呼吸／說話；還沒算好（已經插隊先算）最多等 4 秒
      const set = cur.sets[reactPlay.kind];
      if (!full(set, nOf(reactPlay.kind))) { if (t - reactPlay.wait > 4000) reactPlay = null; }
      else {
        if (!reactPlay.t0) reactPlay.t0 = t;
        let el = t - reactPlay.t0, k = 0;
        while (k < REACT_SEQ.length && el >= REACT_MS[k]) el -= REACT_MS[k++];
        if (k >= REACT_SEQ.length) { reactPlay = null; mode = ''; }
        else { const i = REACT_SEQ[k]; if (canvas.dataset.f !== reactPlay.kind + i) draw(set[i], reactPlay.kind + i); raf = requestAnimationFrame(tick); return; }
      }
    }
    if (angPlay && !reactPlay) {   // 生氣說話：進場一次 → 講話循環 → 講完 1.2 秒手放下
      const k = angPlay.kind, set = cur.sets[k], A = ANG[k];
      if (!full(set, nOf(k))) angPlay = null;
      else {
        if (!angPlay.at) { angPlay.at = t; angPlay.phase = 'enter'; angPlay.i = 0; angPlay.x = 0; }
        let guard = 0;
        while (angPlay && t - angPlay.at >= A.ms(angPlay.i) && guard++ < 50) {
          angPlay.at += A.ms(angPlay.i);
          if (angPlay.phase === 'enter') { angPlay.i++; if (angPlay.i >= A.enter) { angPlay.phase = 'loop'; angPlay.i = A.loop[0]; } }
          else if (angPlay.phase === 'loop') {
            if (t > talkUntil + 1200) { angPlay.phase = 'exit'; angPlay.x = 0; angPlay.i = A.exit[0]; }
            else angPlay.i = angPlay.i >= A.loop[1] ? A.loop[0] : angPlay.i + 1;
          } else { angPlay.x++; if (angPlay.x >= A.exit.length) { angPlay = null; mode = ''; } else angPlay.i = A.exit[angPlay.x]; }
        }
        if (angPlay) { if (canvas.dataset.f !== k + angPlay.i) draw(set[angPlay.i], k + angPlay.i); raf = requestAnimationFrame(tick); return; }
      }
    }
    // 妻子摸陰唇：每 8～16 秒忽然仰頭一次（說話時不播）
    if (cur.sets.peak && full(cur.sets.peak, nOf('peak'))) {
      if (!cur.peakAt) cur.peakAt = t + 5000 + Math.random() * 6000;
      if (!cur.peakT0 && t >= cur.peakAt && t >= talkUntil) cur.peakT0 = t;
      if (cur.peakT0) {
        const i = beatFrame('peak', t - cur.peakT0);
        if (i >= nOf('peak')) { cur.peakT0 = 0; cur.peakAt = t + 8000 + Math.random() * 8000; mode = ''; }
        else { if (canvas.dataset.f !== 'peak' + i) draw(cur.sets.peak[i], 'peak' + i); raf = requestAnimationFrame(tick); return; }
      }
    }
    const next = t < talkUntil && full(cur.sets.talk) ? 'talk' : 'breathe';
    if (next !== mode) { mode = next; clock = 0; }
    const set = cur.sets[mode];
    clock += dt * FPS[mode];
    let i = Math.floor(clock) % N;
    if (!set[i]) { i = 0; clock = 0; }   // 還沒算好的格：先停在第一格
    if (set[i] && canvas.dataset.f !== mode + i) draw(set[i], mode + i);
    raf = requestAnimationFrame(tick);
  }
  function play() { if (!raf) { lastT = 0; raf = requestAnimationFrame(tick); } }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }

  function wanted(sheet) {
    if (!sheet || sheet.hidden) return null;
    const img = document.getElementById('portrait-img');
    if (img && img.dataset.sexStep) return null;   // 做愛對話：主圖是步驟圖
    if (document.getElementById('room-scene-overlay')?.hidden === false) return null;
    const s = spec();
    return s && s.look !== undefined ? s : null;
  }

  // 2026-11-19 使用者：聊天先出現黑影；長按黑影的頭 → 半身立繪；長按立繪 → 回到黑影。每次打開聊天都從黑影開始。
  let portraitMode = false, wasOpen = false, fadeT = 0, wifePick = 'fondle', openedAt = 0;
  function sync() {
    const sheet = document.getElementById('portrait-sheet');
    if (!ensureEl()) return;
    const open = !!(sheet && !sheet.hidden);
    if (open && !wasOpen) { portraitMode = false; wifePick = Math.random() < .5 ? 'fondle' : 'touch'; openedAt = performance.now(); setTimeout(sync, 450); }
    wasOpen = open;
    // 脫衣對話開始／結束：開始時釘住目前的脫衣進度（坐下）；結束就照實際進度（站起來）
    const undressOn = open && !!sheet?.classList.contains('undress-chat');
    if (undressOn && pinStage == null) { const sp = spec(); pinStage = Math.max(0, Math.min(3, Number(sp?.undressStage) || 0)); }
    if (!undressOn && pinStage != null) { pinStage = null; animPlay = null; }
    if (!open && standPin != null) { standPin = null; if (animPlay && animPlay.stand) animPlay = null; }   // 關掉聊天：站著脫的動畫不播了，照實際進度
    const s = wanted(sheet);
    const ready = s ? prepare(s) : false;   // 立繪顯示時也照算（脫衣動畫預載）
    // 脫衣中（使用者）：平常是立繪，只有她答應脫、動畫開始播的時候才是黑影
    const show = !portraitMode && (!undressOn || !!(animPlay && animPlay.t0));
    const want = !!s && show;
    // 換姿勢／換下一階時新的一組還在算：黑影留著（畫布停在上一格），不要閃掉
    const on = want && (ready || (open && !wrap.hidden && !wrap.classList.contains('cs-out')));
    sheet?.classList.toggle('portrait-mode', open && portraitMode);
    // 使用者：點房間的她先跑出立繪才生字不對 → 一打開先藏立繪 0.4 秒（手機裡存過的黑影來得及出來，不會閃）；
    // 2026-11-24 使用者：黑影還沒算好（RP5 還在算）→ 顯示上半身立繪、不能互動（摸、手指插入都在黑影上，立繪上摸不到）；不要出「準備中」那行字
    const grace = open && performance.now() - openedAt < 400;
    sheet?.classList.toggle('has-shadow', want && (on || grace));
    const waiting = open && want && !on && !grace && !undressOn;
    sheet?.classList.toggle('shadow-wait', waiting);
    if (on && (wrap.hidden || wrap.classList.contains('cs-out'))) {
      clearTimeout(fadeT); fadeT = 0;
      if (wrap.hidden) canvas.dataset.f = '';
      wrap.hidden = false;
      wrap.classList.remove('cs-in', 'cs-out');
      void wrap.offsetWidth;
      requestAnimationFrame(() => wrap.classList.add('cs-in'));
    } else if (!on && !wrap.hidden && !fadeT) {
      if (open) {   // 換成立繪（長按、脫衣動畫播完、進脫衣對話）：黑影淡出（立繪同時在中間淡入，CSS）
        wrap.classList.remove('cs-in'); wrap.classList.add('cs-out');
        fadeT = setTimeout(() => { fadeT = 0; if (wrap.classList.contains('cs-out')) { wrap.hidden = true; wrap.classList.remove('cs-out'); } }, 420);
      } else { wrap.hidden = true; wrap.classList.remove('cs-in', 'cs-out'); }
    }
    if (on || (animPlay && !animPlay.t0)) play(); else stop();
    if (!on && FG.st !== 'idle') { FG.squirted = false; fingerReset(); }   // 聊天關了／換立繪：鏡頭、手都收掉
    if (!on && COL.st !== 'none') colReset();   // 關掉聊天：癱坐結束
    if (on) placeFeet(); else placePortrait();
  }

  // ---------------------------------------------------------------- 長按切換（黑影的頭 ↔ 半身立繪）
  const LONG_MS = 500, SLOP = 10;
  function tip(text) {
    let el = document.getElementById('chat-shadow-tip');
    if (!el) { el = document.createElement('div'); el.id = 'chat-shadow-tip'; el.setAttribute('role', 'status'); document.getElementById('portrait-sheet')?.appendChild(el); }
    el.textContent = text; el.hidden = false; clearTimeout(tip.t); tip.t = setTimeout(() => { el.hidden = true; }, 1800);
  }
  /** 畫面座標 → 黑影畫布的像素（canvas 是 object-fit: contain、靠下置中）。 */
  function toCanvas(ev) {
    const r = canvas.getBoundingClientRect(), k = Math.min(r.width / canvas.width, r.height / canvas.height);
    return [(ev.clientX - (r.left + (r.width - canvas.width * k) / 2)) / k, (ev.clientY - (r.bottom - canvas.height * k)) / k];   // object-position: bottom center
  }
  /** 按在她的頭上嗎：畫布最上面有東西的那一列往下約 16% 身高、附近有像素。 */
  function onHead(x, y) {
    const img = cur && cur.sets[mode] && cur.sets[mode].find(Boolean); if (!img) return false;
    const { width: w, height: h, data } = img, A = (xx, yy) => xx >= 0 && yy >= 0 && xx < w && yy < h && data[(yy * w + xx) * 4 + 3] > 0;
    let top = -1; for (let yy = 0; yy < h && top < 0; yy++) for (let xx = 0; xx < w; xx++) if (A(xx, yy)) { top = yy; break; }
    const tol = 4 * SCALE;   // 容許範圍照倍率（2× 時 8 格）
    if (top < 0 || y < top - tol || y > top + ((cur.cv || CV).ay * SCALE - top) * .16) return false;
    for (let dy = -tol; dy <= tol; dy += SCALE) for (let dx = -tol; dx <= tol; dx += SCALE) if (A(Math.round(x + dx), Math.round(y + dy))) return true;
    return false;
  }
  /** 畫布像素 → 摸到哪一區（照她的身體比例 P：S 肩線、C 胯下、T 軀幹長；droom 橫向拉寬 1.1）。 */
  function zoneAt(px, py) {
    const P = cur && cur.P; if (!P || cur.cv !== CV) return null;   // 只有站著時摸得到（脫衣對話坐著時本來就不能調戲）
    const x = Math.abs((px / SCALE - CV.ax) / 1.1), z = CV.ay - py / SCALE, S = P.S, C = P.C, T = P.T;
    if (z <= C + 4.5 && z >= C - 5 && x <= 5) return 'groin';
    if (z <= S - .06 * T && z >= S - .52 * T && x <= 11) return 'breast';
    if (z < S - .52 * T && z >= C - 9 && x <= 13) return 'waist';
    return null;
  }
  function longPress(el, test, fire) {
    let t = 0, x0 = 0, y0 = 0;
    const cancel = () => { clearTimeout(t); t = 0; };
    el.addEventListener('pointerdown', (ev) => { if (!test(ev)) return; x0 = ev.clientX; y0 = ev.clientY; cancel(); t = setTimeout(() => { t = 0; fire(); }, LONG_MS); });
    el.addEventListener('pointermove', (ev) => { if (t && Math.hypot(ev.clientX - x0, ev.clientY - y0) > SLOP) cancel(); });
    for (const k of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(k, cancel);
    el.addEventListener('contextmenu', (ev) => ev.preventDefault());
  }
  function bindSwitch() {
    longPress(canvas, (ev) => { const [x, y] = toCanvas(ev); return onHead(x, y); }, () => {
      const img = document.getElementById('portrait-img');
      if (!img || !img.getAttribute('src')) { tip('她還沒有立繪'); return; }
      portraitMode = true; sync();
    });
    const img = document.getElementById('portrait-img');
    if (img) longPress(img, () => portraitMode, () => { portraitMode = false; sync(); });
    // 使用者：立繪時按空白 → 回到黑影（不關聊天）；黑影時按空白 → 回房間（原本的關聊天）。捕獲階段先攔，蓋過 summon 的關閉
    document.addEventListener('click', (ev) => {
      if (!portraitMode || ev.target?.id !== 'portrait-backdrop') return;
      ev.stopImmediatePropagation(); ev.preventDefault();
      portraitMode = false; sync();
    }, true);
    // 黑影畫布蓋住畫面中間：點到她旁邊透明的地方＝點背景（關掉聊天，跟原本一樣）；
    // 點在她身上＝摸她（使用者：調戲不用按鈕）：胸部／下體／腰部臀部 → test_room_summon.js 的 RoomTouch.zone 挑一個已解鎖的動作
    fingerBind();
    canvas.addEventListener('click', (ev) => {
      if (FG.eatClick) { FG.eatClick = false; return; }   // 按住下體（手指插入）放開時的那一下不算摸
      if (performance.now() - openedAt < 450) return;   // 點房間的她打開聊天、手機緊接著補的那一下 click：不算摸她、也不算點背景（不然聊天一開就被關掉）
      if (COL.st !== 'none') {   // 2026-11-25 使用者：癱軟在地上也能繼續摸（上半身胸部、下半身下體）；坐下去／站起來那幾格不算
        const [cx0, cy0] = toCanvas(ev), d = COL.disp, img = d && cur && cur.sets[d.k] && cur.sets[d.k][d.i];
        const xi0 = Math.round(cx0), yi0 = Math.round(cy0), z = colZoneAt(img, xi0, yi0);
        if (!img || !(img.data[(yi0 * img.width + xi0) * 4 + 3] > 0)) { if (img && xi0 >= 0 && yi0 >= 0 && xi0 < img.width && yi0 < img.height) document.getElementById('portrait-backdrop')?.click(); return; }
        if ((COL.st === 'sit' || COL.st === 'hold') && z && window.RoomTouch?.zone(z)) {
          COL.until = performance.now() + COL_SIT;
          // 遮不遮看態度（拒絕、無奈拒絕＝遮；無奈順從、迎合＝不遮、往後仰一顫）
          const sp2 = spec(), cover = !sp2 || sp2.react === 'stranger' || sp2.react === 'friend';
          const rk = 'col_' + (cover ? 'c' : 'y') + (z === 'groin' ? 'g' : 'b');
          if (cur.sets[rk] && full(cur.sets[rk], nOf(rk))) COL.react = { k: rk, t0: 0, wait: performance.now() };
          else { ensureSet(cur, rk); bump(cur, rk); colPoke(); }
        }
        return;
      }
      const [x, y] = toCanvas(ev), f = cur && cur.sets[mode] && (cur.sets[mode].find(Boolean));
      if (!f) return;
      const xi = Math.round(x), yi = Math.round(y);
      const solid = xi >= 0 && yi >= 0 && xi < f.width && yi < f.height && f.data[(yi * f.width + xi) * 4 + 3] > 0;
      if (!solid) { document.getElementById('portrait-backdrop')?.click(); return; }
      const zone = zoneAt(x, y);
      // 摸到就有反應（使用者：摸她沒動作）；還沒解鎖的地方一樣會反抗／遮，只是不算動作、她不說話
      if (zone) {
        window.RoomTouch?.zone(zone);
        let k = reactKey(zone, spec());
        if (cur && !cur.sets[k]) ensureSet(cur, k);   // 這個態度的反應還沒排（態度剛變）：插隊先算
        if (cur && cur.sets[k]) { if (!full(cur.sets[k], nOf(k))) bump(cur, k); reactPlay = { kind: k, t0: 0, wait: performance.now() }; play(); }
      }
    });
  }

  // ---------------------------------------------------------------- 手指插入（2026-11-22 使用者，第三版）
  //   按住陰唇：可以玩弄（RoomTouch.finger.can()＝插入手指解鎖沒）才靠近——鏡頭以胸口為中心慢慢放大，到陰唇在對話框上緣上面一點點停；
  //   不行＝她馬上反抗（摸下體的反應＋罵你），不靠近。靠近後玩家的手從畫面右下伸過來、越過褲頭從上面伸進去（不是從下面）。
  //   一直按著：往左滑＝摸陰唇、往右滑＝扣子宮（揉子宮口）；按著的時候一輪一輪做（一輪＝一個動作，結算一次狀態，動作圖＋一句約一秒）；
  //   放開＝結束（手拿出來）回到原來畫面。她的反應一直循環（fg_r0～r2 抗拒、fg_w0～w2 迎合；熱戀以前抗拒、程度照她的感覺）。
  //   噴水不是常態：某一輪做完她到了最高那段才噴一次——往畫面前方、微微往上噴開（像開香檳）。
  const FG = { st: 'idle', p: 0, t: 0, S: 1, O: null, box0: null, holdT: 0, eatClick: false, mode: 'idle', roundAt: 0, loop: 0, last: 0, zoom: null, hand: null, geo: null, ui: null, pose: '', shown: '', clock: 0, pid: null, x0: 0, choice: null, squirtAt: 0, squirtCheck: 0, wasIn: false };
  const FG_APPROACH = 1500, FG_REACH = 1700, FG_OUT = 700, FG_BACK = 700, FG_HOLD = 220, FG_FPS = 8, FG_ROUND = 1000, FG_SWIPE = 26, FG_SQUIRT = 720, FG_SP_MS = 70;
  const fgEase = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  /** 畫布像素 → zoom 層（沒放大時）的座標。畫布是 object-fit: contain、靠下置中。 */
  function fgLocal(px, py) {
    const cw = canvas.offsetWidth, ch = canvas.offsetHeight, k = Math.min(cw / canvas.width, ch / canvas.height);
    return [canvas.offsetLeft + (cw - canvas.width * k) / 2 + px * k, canvas.offsetTop + (ch - canvas.height * k) + py * k];
  }
  const fgPx = (x, z) => [(CV.ax + x * 1.1) * SCALE, (CV.ay - z) * SCALE];   // 人偶座標 → 畫布像素（跟 zoneAt 反過來）
  /** 這一次的幾何：身體中線、陰唇、胸口、褲頭高度（沒有褲頭＝全裸）。 */
  function fgGeo() {
    const P = cur && cur.P; if (!P) return null;
    let doll = null; try { doll = JSON.parse(cur.key); } catch { doll = null; }
    const S = P.S, C = P.C, T = P.T, zW = S - .6 * T;
    let cx = .9;   // 身體中線：照這一格的像素量（站姿重心偏一邊）
    const img = cur.sets.breathe && cur.sets.breathe.find(Boolean);
    if (img) {
      const [gx, gy] = fgPx(.9, C + 4), y = Math.round(gy), A = (x) => x >= 0 && x < img.width && img.data[(y * img.width + x) * 4 + 3] > 0;
      let l = Math.round(gx), r = l; if (A(l)) { while (A(l - 1)) l--; while (A(r + 1)) r++; cx = ((l + r) / 2 / SCALE - CV.ax) / 1.1; }
    }
    const w = doll && doll.wear, bot = w && w.bottom;
    let band = null;
    if (w && (w.dress || ['pants', 'shorts', 'short', 'long', 'pencil', 'pleat', 'qipao'].includes(bot))) band = zW + .3;
    else if (bot === 'bikini') band = C + 6.2;
    else if (doll && doll.pants === 'tie_thong') band = C + 7.4;
    else if (doll && doll.pants) band = C + 9;
    return { cx, C, S, T, gz: C + 1.4, chestZ: S - .3 * T, band, arm: fgArmPts(cx, band, C + 1.4) };
  }
  /** 放大：直接把 zoom 層的版面放大（不用 CSS transform——transform 縮放會被瀏覽器糊掉，像素要清楚），以胸口 O 為中心。 */
  function fgApply(scale) {
    const z = FG.zoom; if (!z) return;
    if (scale <= 1.0001 || !FG.O) { z.style.position = 'relative'; z.style.left = z.style.top = ''; z.style.width = z.style.height = '100%'; return; }
    const [w0, h0] = FG.box0, [ox, oy] = FG.O;
    z.style.position = 'absolute'; z.style.width = (w0 * scale) + 'px'; z.style.height = (h0 * scale) + 'px';
    // 她腿軟往下沉（反應的 drop）：鏡頭跟著往下，陰唇還是停在對話框上面
    const fi = fgFrame(), dr = fi >= 0 ? (motion(FG.disp.k, fi, nOf(FG.disp.k)).fg || {}).drop || 0 : 0;
    const k = Math.min(canvas.offsetWidth / canvas.width, canvas.offsetHeight / canvas.height) || 1;
    // 噴水／痙攣那一下：整個畫面跟著抖（越來越小）
    const sq = FG.squirtAt ? (performance.now() - FG.squirtAt) / FG_SQUIRT : 9, shk = sq < 1 ? (1 - sq) * 5 : 0, tt = performance.now() / 1000;
    z.style.left = (ox - ox * scale + shk * Math.sin(tt * 97)) + 'px'; z.style.top = (oy - oy * scale - dr * SCALE * k + shk * .7 * Math.cos(tt * 83)) + 'px';
  }
  function fgStart() {
    const g = fgGeo(); if (!g) return false;
    FG.geo = g;
    const O = fgLocal(...fgPx(g.cx, g.chestZ)), Gl = fgLocal(...fgPx(g.cx, g.gz));
    const wr = FG.zoom.getBoundingClientRect(), box = document.getElementById('talk-box'), top = box ? box.getBoundingClientRect().top : innerHeight * .7;
    const chestY = wr.top + O[1], groinY = wr.top + Gl[1];
    FG.box0 = [FG.zoom.offsetWidth, FG.zoom.offsetHeight];
    FG.O = O; FG.S = Math.max(1.15, Math.min(5, (top - 10 - chestY) / Math.max(4, groinY - chestY)));   // 陰唇停在對話框上緣上面一點點
    FG.st = 'approach'; FG.p = 0; FG.t = 0; FG.mode = 'idle'; FG.choice = null; FG.pose = ''; FG.squirtAt = 0; FG.squirted = false; FG.colQ = false;
    FG.seq = Number(spec()?.squirtSeq) || 0;
    fgRun();
    return true;
  }
  function fingerReset() {
    if (FG.wasIn) document.dispatchEvent(new CustomEvent('chat-shadow-finger', { detail: { on: false } }));   // 手收回來了：對話框、插入圖照舊
    FG.wasIn = false;
    FG.st = 'idle'; FG.p = 0; FG.t = 0; FG.geo = null; FG.pose = ''; FG.shown = ''; FG.disp = null; FG.mode = 'idle';
    fgApply(1); fgSwipe(false);
    if (FG.hand) { FG.hand.hidden = true; FG.hand.getContext('2d').clearRect(0, 0, FG.hand.width, FG.hand.height); }
    if (FG.loop) cancelAnimationFrame(FG.loop); FG.loop = 0;
    placeFeet();
  }
  /** 現在她該做哪一個反應（fg_r0…fg_w2）。 */
  function fgPoseOf(sp) { return 'fg_' + (sp && sp.fgWelcome ? 'w' : 'r') + Math.max(0, Math.min(2, Number(sp && sp.fgLevel) || 0)); }
  /** 噴水粒子（像開香檳：往畫面前方、微微往上噴開；正面看＝往外一圈散開、整團往上衝再落一點，越飛越近水珠越大越淡）。
   *  src＝人偶座標（陰唇）；el＝從開始噴過了幾毫秒；wins＝哪幾段時間在噴 [[開始, 結束], …]；每顆飛 life 毫秒。 */
  //   2026-11-22 使用者：噴出去要快、有速度感，水滴落下正常 → 噴出去很快（前 0.1 秒就飛到大半、拉出一條殘影），之後慢下來、照重力落下
  function fgSpray(od, Wd, Hd, src, el, wins, life = 900) {
    const G = 70;   // 重力（人偶單位／秒²）
    const pos = (j, tau, ang, spread) => { const k = 1 - Math.exp(-tau / .06); return [src[0] + Math.cos(ang) * spread * k, src[1] + (Math.sin(ang) * spread * .55 + 12) * k - .5 * G * tau * tau]; };
    const put = (X, Y, al, hi) => { if (X < 0 || Y < 0 || X >= Wd || Y >= Hd) return; const k = (Y * Wd + X) * 4; od[k] = hi ? 248 : 206; od[k + 1] = hi ? 252 : 228; od[k + 2] = 255; od[k + 3] = Math.max(od[k + 3], al); };
    for (const [a, b] of wins) {
      if (el < a || el > b + life) continue;
      const N = Math.max(12, Math.round((b - a) / 6));
      for (let j = 0; j < N; j++) {
        const born = a + (b - a) * j / N, ms = el - born; if (ms <= 0 || ms >= life) continue;
        const tau = ms / 1000, u = ms / life;
        const h1 = Math.sin(j * 12.9898 + a * .013) * 43758.5453, r1 = h1 - Math.floor(h1), h2 = Math.sin(j * 78.233 + a * .07) * 12345.678, r2 = h2 - Math.floor(h2);
        const core = j % 3 === 0, ang = r1 * 2 * Math.PI, spread = (core ? 8 : 22) * (0.35 + .65 * r2);
        const [x, z] = pos(j, tau, ang, spread), [px, py] = fgPx(x, z);
        const k = 1 - Math.exp(-tau / .06), sz = Math.max(1, Math.round((1 + 3 * Math.min(1, k * 1.2)) * SCALE / 2)), al = Math.round(235 * (1 - Math.max(0, (u - .55) / .45)));
        // 剛噴出去（很快）：往回拉一條殘影
        if (tau < .14) {
          const [x0, z0] = pos(j, Math.max(0, tau - .03), ang, spread), [qx, qy] = fgPx(x0, z0), n = Math.max(1, Math.ceil(Math.hypot(px - qx, py - qy)));
          for (let s2 = 0; s2 <= n; s2++) put(Math.round(qx + (px - qx) * s2 / n), Math.round(qy + (py - qy) * s2 / n), Math.round(al * (.35 + .5 * s2 / n)), false);
        }
        for (let oy = 0; oy < sz; oy++) for (let ox = 0; ox < sz; ox++) put(Math.round(px) + ox, Math.round(py) + oy, al, ox === 0 && oy === 0 && sz > 1);
      }
    }
  }
  // ---------------------------------------------------------------- 癱坐（2026-11-22 使用者）
  //   被摸到噴水以後，手收回去她不會站著：腿軟、雙腿打開成 M 字、癱坐在地上；屁股著地那一下忍不住又噴（每個妹子不一樣：
  //   once 噴一下／faucet 像水龍頭噴三秒／double 噴一下又再噴一下，summon 的 fgSquirt）。坐一陣子（40 秒）或關掉聊天才起來。
  const COL = { st: 'none', t0: 0, impactAt: 0, until: 0, style: 'once', disp: null, loop: 0, react: null, finger: null };
  /** 2026-11-25 癱坐中會用到的動作（被摸遮／不遮、坐著被手指插入、失神抽動）。 */
  const COL_PLAY = ['col_cb', 'col_cg', 'col_yb', 'col_yg', 'col_f', 'col_x'];
  const COL_REACT_SEQ = [0, 1, 2, 3, 4, 5, 6, 7, 6, 4, 2, 0], COL_REACT_MS = 80;
  // 2026-11-25 使用者：癱軟不會自己很快站起來——一直被摸就一直坐著，60 秒沒人碰才起來（COL_SIT 每摸一下重算）
  const COL_FPS = 16, COL_SIT = 60000, COL_IMPACT = 4, COL_Q_FPS = 14;
  const SPRAY = { once: [[0, 300]], faucet: [[0, 3000]], double: [[0, 260], [800, 1060]] };
  function colStart() {
    if (!cur || cur.cv !== CV) return;
    const sp = spec(); COL.style = (sp && SPRAY[sp.fgSquirt]) ? sp.fgSquirt : 'once';
    // 2026-11-29 修：以前先排坐下去、再 ensureSet 坐著被玩弄的六組——ensureSet 會插到最前面，坐下去反而要等那 48 格（3× 時要等快一分鐘才倒下）
    //   → 先排坐著被玩弄的，最後才把 坐下去 → 癱坐循環 → 再噴 依序拉到最前面（bump 最後一個在最前）
    for (const c of COL_PLAY) ensureSet(cur, c);
    for (const c of ['col_s', 'col_q', 'col_d']) { ensureSet(cur, c); bump(cur, c); }
    COL.st = 'wait'; COL.t0 = 0; COL.impactAt = 0; COL.until = 0; COL.react = null; COL.finger = null;
    colTell(true);
    play(); colRun();
  }
  function colReset() { const was = COL.st !== 'none'; COL.st = 'none'; COL.disp = null; COL.impactAt = 0; COL.react = null; if (COL.finger) { COL.finger = null; window.RoomTouch?.finger?.end?.(); } if (FG.hand && FG.st === 'idle') FG.hand.hidden = true; if (was) colTell(false); }
  /** 2026-11-25：癱軟／起來告訴 summon（只有失神＋癱軟才准唉唉叫，見 stun_speech moanAllowed）。 */
  function colTell(on) { try { document.dispatchEvent(new CustomEvent('chat-shadow-collapse', { detail: { on: !!on } })); } catch { /* 舊瀏覽器 */ } }
  /** 2026-11-25：手指插入以外（站著點下面、癱坐時再弄）噴了 → 站著就噴＋癱坐；已經癱坐就坐著再噴一次。 */
  let seenSeq = null;
  function squirtWatch() {
    const sp = spec(), seq = Number(sp && sp.squirtSeq) || 0;
    if (seenSeq == null || !cur || seq < seenSeq) { seenSeq = seq; return; }
    if (seq === seenSeq) return;
    seenSeq = seq;
    if (FG.st !== 'idle') return;   // 手指插入那段自己處理（放開以後癱坐）
    if (COL.st === 'none') { if (cur.cv === CV) colStart(); return; }
    if (COL.st === 'sit' || COL.st === 'hold') { const t = performance.now(); COL.st = 'hold'; COL.impactAt = t; COL.until = t + COL_SIT; play(); colRun(); }
  }
  /** 癱坐時點她：上半身＝胸部、下半身＝下體（照這一格看得到的身體上下範圍分）。 */
  function colZoneAt(img, x, y) {
    if (!img) return '';
    const { width: w, height: h, data } = img;
    if (x < 0 || y < 0 || x >= w || y >= h || !data[(y * w + x) * 4 + 3]) return '';
    let top = -1, bot = -1;
    for (let yy = 0; yy < h && top < 0; yy++) for (let xx = 0; xx < w; xx++) if (data[(yy * w + xx) * 4 + 3]) { top = yy; break; }
    for (let yy = h - 1; yy >= 0 && bot < 0; yy--) for (let xx = 0; xx < w; xx++) if (data[(yy * w + xx) * 4 + 3]) { bot = yy; break; }
    if (top < 0) return '';
    const u = (y - top) / Math.max(1, bot - top);
    return u < .22 ? '' : u < .5 ? 'breast' : 'groin';   // 最上面是頭
  }
  /** 坐著被手指插入：按著的時候每 1.1 秒一輪（上一輪她那句出來了才下一輪）。 */
  function colFingerRound() {
    const C = COL.finger;
    if (!C || COL.st === 'none') return;
    const F2 = window.RoomTouch && window.RoomTouch.finger, now = performance.now();
    if (F2 && !F2.busy() && now - C.roundAt >= 1100) { if (F2.seat()) C.roundAt = now; }
    setTimeout(colFingerRound, 250);
  }
  /** 癱坐時被摸一下：身體輕輕一顫。 */
  function colPoke() { try { canvas.animate([{ transform: 'translate(0,0)' }, { transform: 'translate(-1.5px,1px)' }, { transform: 'translate(1.5px,0)' }, { transform: 'translate(0,0)' }], { duration: 240 }); } catch { /* 舊瀏覽器 */ } }
  function colRun() { if (!COL.loop) COL.loop = requestAnimationFrame(colTick); }
  /** 癱坐時手那一層只畫噴水（屁股著地那一下）；撞地「碰！」那一下整個畫面震一下。 */
  function colTick(now) {
    COL.loop = 0;
    if (COL.st === 'none' || !wrap || wrap.hidden) { if (COL.st !== 'none') colReset(); return; }
    if (FG.zoom && FG.st === 'idle') {
      const ie = COL.impactAt ? now - COL.impactAt : -1, sprayMs = Math.max(...SPRAY[COL.style].map((w) => w[1])) + 250;
      // 撞地「碰！」大震一下；之後噴水的那段身體一直小小地抖（抖的那段動畫還沒算好也看得到在抖）
      const amp = ie >= 0 && ie < 420 ? Math.max(9 * Math.pow(1 - ie / 420, 1.6), 2.2) : ie >= 0 && ie < sprayMs ? 2.2 : 0;
      if (amp > .3) { FG.zoom.style.left = (amp * Math.sin(ie * .09)).toFixed(1) + 'px'; FG.zoom.style.top = (amp * .9 * Math.abs(Math.cos(ie * .07))).toFixed(1) + 'px'; FG.shaking = true; }
      else if (FG.shaking) { FG.zoom.style.left = FG.zoom.style.top = ''; FG.shaking = false; }
    }
    const H = FG.hand;
    if (H && FG.st === 'idle') {
      const el = COL.impactAt ? now - COL.impactAt : -1, wins = SPRAY[COL.style], end = Math.max(...wins.map((w) => w[1])) + 950;
      if (el >= 0 && el < end && COL.disp) {
        H.style.left = canvas.offsetLeft + 'px'; H.style.top = canvas.offsetTop + 'px'; H.style.width = canvas.offsetWidth + 'px'; H.style.height = canvas.offsetHeight + 'px';
        const g = FG.geo || fgGeo(), P = cur && cur.P;
        if (g && P) {
          const mf = motion(COL.disp.k, COL.disp.i, nOf(COL.disp.k)), d = (mf.fg.dropFrac || 0) * Math.max(0, (P.hipz - .9) - P.ankle - 7);
          const c2 = H.getContext('2d'), out = c2.createImageData(H.width, H.height);
          fgSpray(out.data, H.width, H.height, [g.cx + .2, g.gz - d - .2], el, wins);
          c2.putImageData(out, 0, 0); H.hidden = false;
        }
      } else if (!H.hidden) { H.getContext('2d').clearRect(0, 0, H.width, H.height); H.hidden = true; }
    }
    COL.loop = requestAnimationFrame(colTick);
  }
  /** 左右滑的提示（左摸陰唇、右扣子宮）：不能按（手指一直按在她身上），只是告訴你往哪滑、現在在做哪個。 */
  function fgSwipe(show) {
    if (!FG.ui) {
      if (!show) return;
      const box = document.createElement('div'); box.id = 'fg-swipe';
      box.style.cssText = 'position:fixed;left:0;right:0;z-index:90;pointer-events:none;display:flex;justify-content:space-between;align-items:flex-end;padding:0 8px;box-sizing:border-box';
      const mk = (id, label) => { const b = document.createElement('div'); b.dataset.fg = id; b.textContent = label;
        b.style.cssText = 'font-size:1.02em;padding:.55em .9em;border-radius:10px;border:2px solid rgba(255,255,255,.55);background:rgba(20,18,36,.6);color:#fff6fb;transition:transform .12s,background .12s,opacity .12s'; return b; };
      box.append(mk('labia', '◀ 摸陰唇'), mk('cervix_rub', '扣子宮 ▶'));
      document.getElementById('portrait-sheet')?.appendChild(box);
      FG.ui = box;
    }
    FG.ui.style.display = show ? 'flex' : 'none';
    if (!show) return;
    // 放在畫面下面：互動鍵列在的話放在它上面；對話框在下半部（還沒移到最上面）就放在對話框上面
    const tb = document.getElementById('talk-box'), ta = document.getElementById('talk-acts');
    let top = innerHeight - 14;
    if (tb) { const r = tb.getBoundingClientRect(); if (r.height > 0 && r.top > innerHeight * .5) top = r.top; }
    if (ta && !ta.hidden) { const r = ta.getBoundingClientRect(); if (r.height > 0 && r.top < top + 4 && r.bottom > top - 80) top = Math.min(top, r.top); }
    FG.ui.style.bottom = Math.max(0, innerHeight - top + 10) + 'px';
    const F = window.RoomTouch && window.RoomTouch.finger;
    for (const b of FG.ui.children) {
      const on = FG.choice === b.dataset.fg, ok = !F || F.can(b.dataset.fg) || on;
      b.style.background = on ? 'rgba(160,40,96,.9)' : 'rgba(20,18,36,.6)';
      b.style.transform = on ? 'scale(1.12)' : '';
      b.style.opacity = ok || F.busy() ? '' : '.4';
    }
  }
  /** 放開：結束（手拿出來、回到原來畫面）。 */
  function fgEnd() {
    if (FG.pid != null) { try { canvas.releasePointerCapture(FG.pid); } catch { /* 已經放了 */ } }
    FG.pid = null; FG.choice = null; fgSwipe(false);
    clearTimeout(FG.holdT); FG.holdT = 0;
    if (FG.st === 'approach') FG.st = 'back';
    else if (FG.st === 'reach' || FG.st === 'in') { const wasReach = FG.st === 'reach'; FG.st = 'out'; FG.t = wasReach ? FG.t : 1; window.RoomTouch?.finger?.end?.(); }
  }
  /** 每一輪（2026-11-22 使用者）：半身立繪在畫面中央淡入淡出、半透明，整段大約一秒。 */
  function fgPulse() {
    const src = document.getElementById('portrait-img')?.getAttribute('src');
    if (!src) return;
    let el = document.getElementById('fg-pulse');
    if (!el) {
      el = document.createElement('img'); el.id = 'fg-pulse'; el.alt = '';
      el.style.cssText = 'position:fixed;left:50%;top:40%;transform:translate(-50%,-50%);height:min(70svh,640px);width:auto;max-width:96vw;object-fit:contain;pointer-events:none;z-index:85;opacity:0';
      document.getElementById('portrait-sheet')?.appendChild(el);
    }
    if (el.getAttribute('src') !== src) el.src = src;
    try { el.getAnimations().forEach((a) => a.cancel()); el.animate([{ opacity: 0 }, { opacity: .5, offset: .4 }, { opacity: .5, offset: .6 }, { opacity: 0 }], { duration: 1000, easing: 'ease-in-out' }); } catch { /* 舊瀏覽器：不做 */ }
  }
  function fgRun() { if (!FG.loop) { FG.last = 0; FG.loop = requestAnimationFrame(fgTick); } }
  function fgTick(now) {
    FG.loop = 0;
    if (FG.st === 'idle' || !wrap || wrap.hidden) { if (FG.st !== 'idle') fingerReset(); return; }
    const dt = FG.last ? Math.min(100, now - FG.last) : 16; FG.last = now;
    const sp = (!fgTick.spAt || now - fgTick.spAt > 300) ? (fgTick.sp = spec(), fgTick.spAt = now, fgTick.sp) : fgTick.sp;
    const F = window.RoomTouch && window.RoomTouch.finger;
    if (FG.st === 'reach' || FG.st === 'in') {
      const k = fgPoseOf(sp); if (k !== FG.pose || !cur.sets[k]) { FG.pose = k; ensureSet(cur, k); bump(cur, k); }
      // 到了最高那段：癱坐排到最前面先算（每次按著只排一次；順序：現在這段 → 噴水痙攣 → 坐下去 → 癱坐），噴了以後放開才坐得下去
      if (k.slice(-1) === '2' && !FG.colQ) { FG.colQ = true; for (const c of ['col_s', 'col_q', 'col_d', 'fg_' + k.charAt(3) + 'x', k]) { ensureSet(cur, c); bump(cur, c); } }
    }
    if (FG.st === 'approach') { FG.p = Math.min(1, FG.p + dt / FG_APPROACH); if (FG.p >= 1) { FG.st = 'reach'; FG.t = 0; } }
    else if (FG.st === 'back') { FG.p = Math.max(0, FG.p - dt / FG_BACK); if (FG.p <= 0) { const sq = FG.squirted; FG.squirted = false; fingerReset(); if (sq) colStart(); return; } }   // 噴過：手收回去以後癱坐
    else if (FG.st === 'reach') { FG.t = Math.min(1, FG.t + dt / FG_REACH); if (FG.t >= 1) { FG.st = 'in'; FG.mode = 'idle'; fgSwipe(true); } }
    else if (FG.st === 'in') {
      // 按著往左右滑：選哪個；有選、上一輪做完（她那句出來了）、而且過了一秒 → 下一輪
      const want = FG.choice, busy = F ? F.busy() : false;
      if (want && !busy && now - FG.roundAt >= FG_ROUND) {
        if (F && F.round(want)) { FG.mode = want === 'labia' ? 'rub' : 'dig'; FG.roundAt = now; FG.squirtCheck = now + 700; fgPulse(); }
        else FG.mode = 'idle';
      } else if (!want && !busy && now - FG.roundAt >= FG_ROUND) FG.mode = 'idle';
      // 這一輪做完她到了最高那段 → 噴一次（不是一直噴）
      // 2026-11-25：噴不噴由 summon 決定（下面被弄到高潮、高潮中再弄 3 下＝噴；squirtSeq 加一），不再看到了最高那段就每輪噴
      if (FG.squirtCheck && now >= FG.squirtCheck && !busy) { FG.squirtCheck = 0; const s2 = spec(), q2 = Number(s2 && s2.squirtSeq) || 0; if (q2 > (FG.seq || 0)) { FG.seq = q2; FG.squirtAt = now; if (!FG.squirted) { FG.squirted = true; for (const c of ['col_s', 'col_q', 'col_d']) { ensureSet(cur, c); bump(cur, c); } } } }   // 噴過：放開以後會癱坐——坐下去的格子馬上排到最前面算
      if (!fgTick.uiAt || now - fgTick.uiAt > 250) { fgTick.uiAt = now; fgSwipe(true); }
    } else if (FG.st === 'out') { FG.t = Math.max(0, FG.t - dt / FG_OUT); if (FG.t <= 0) FG.st = 'back'; }
    const zp = FG.st === 'approach' || FG.st === 'back' ? fgEase(FG.p) : 1;
    fgApply(1 + (FG.S - 1) * zp);
    fgDraw(now);
    FG.loop = requestAnimationFrame(fgTick);
  }
  /** 她現在畫的是反應的哪一格（手那一層要跟著她腿軟往下）。 */
  function fgFrame() { return FG.st === 'in' && FG.disp && cur && cur.sets[FG.disp.k] ? FG.disp.i : -1; }   // 現在畫的是哪一段的哪一格（FG.disp，tick 畫的時候記下）
  const FG_GRIP = { r0: [.8, .2], r2: [.4], rx: [.4], w0: [.35], w1: [.35] };   // 她抓玩家手腕（M→E 那一節）的地方（跟 deform 一樣）   // 她抓玩家前臂的地方（跟 deform 一樣）：那裡她的手蓋在上面
  /** 玩家的手（像素風，比她的身體深一點的暖灰、深色描邊）。整條手臂沿一條路走：畫面右下（畫面外）→ 褲頭右上方 → 從褲頭往下伸進去 → 陰唇。
   *  過了褲頭的那一段藏在布裡（淡淡的鼓起來）；全裸＝指尖過了陰唇就看不到（進去了）。摸陰唇＝指尖在陰唇上上下摸；扣子宮＝整根伸到最裡面、一下一下往裡扣。 */
  function fgDraw(now) {
    const H = FG.hand, g = FG.geo; if (!H || !g) return;
    const showHand = FG.st === 'reach' || FG.st === 'in' || FG.st === 'out';
    H.style.left = canvas.offsetLeft + 'px'; H.style.top = canvas.offsetTop + 'px'; H.style.width = canvas.offsetWidth + 'px'; H.style.height = canvas.offsetHeight + 'px';
    const c2 = H.getContext('2d'); c2.clearRect(0, 0, H.width, H.height);
    H.hidden = !showHand; if (!showHand) return;
    const fi = fgFrame(), mf = fi >= 0 ? motion(FG.disp.k, fi, nOf(FG.disp.k)) : null, drop = mf && mf.fg ? mf.fg.drop : 0;
    const A = g.arm, nude = g.band == null, sh0 = (q) => [q[0], q[1] - drop];
    const E = sh0(A.E), M = sh0(A.M), L = sh0(A.L), A0 = A.A0, Lz = g.gz - drop;
    const Q = [A0, M, E, L], seg = [], cum = [0];
    for (let i = 0; i + 1 < Q.length; i++) { const l = Math.hypot(Q[i + 1][0] - Q[i][0], Q[i + 1][1] - Q[i][1]); seg.push(l); cum.push(cum[i] + l); }
    const end = cum[cum.length - 1];
    const at = (d) => { if (d > end) { const v = [L[0] - E[0], L[1] - E[1]], l = Math.hypot(v[0], v[1]) || 1; return [L[0] + v[0] / l * (d - end), L[1] + v[1] / l * (d - end)]; } d = Math.max(-40, d); let i = 0; while (i < seg.length - 1 && d > cum[i + 1]) i++; const u = (d - cum[i]) / seg[i]; return [Q[i][0] + (Q[i + 1][0] - Q[i][0]) * u, Q[i][1] + (Q[i + 1][1] - Q[i][1]) * u]; };
    const dE = cum[2], dLip = nude ? dE + Math.hypot(E[0] - L[0], E[1] - (Lz - .2)) : dE, dRest = dE + Math.max(0, Math.hypot(E[0] - L[0], E[1] - (Lz + .4)));   // dRest：指尖停在陰唇上（還沒進去）
    const t = FG.st === 'in' ? 1 : FG.t, sec = now / 1000;
    let dTip;
    if (t < .5) dTip = (dE - .3) * fgEase(t / .5);
    else dTip = dE - .3 + (dRest - dE + .3) * fgEase((t - .5) / .5);
    if (FG.st === 'in') {
      if (FG.mode === 'rub') dTip = dRest - .4 + 1.2 * Math.sin(sec * 2 * Math.PI / .55);            // 摸陰唇：指尖在陰唇上上下摸（不進去）
      else if (FG.mode === 'dig') dTip = end + 1.2 + 1.0 * Math.sin(sec * 2 * Math.PI / .45);       // 扣子宮：整根伸到最裡面、一下一下往裡扣
      else dTip = dRest + .15 * Math.sin(sec * 2 * Math.PI / 1.6);                                    // 停著：輕輕放在陰唇上
    }
    const FL = 3.4, PL = 3.2, ARM = 60;
    const W = (d) => { const back = dTip - d; return back < FL ? 2.1 : back < FL + PL ? 3.4 : back < FL + PL + 1.2 ? 3.0 : 3.6 + Math.min(1, (back - FL - PL) / 10) * .8; };
    const tmp = fgDraw.tmp || (fgDraw.tmp = [document.createElement('canvas'), document.createElement('canvas')]);
    const layers = tmp.map((cv) => { cv.width = H.width; cv.height = H.height; const c = cv.getContext('2d', { willReadFrequently: true }); c.clearRect(0, 0, cv.width, cv.height); c.fillStyle = '#000'; return c; });
    const disc = (c, q, r) => { const [x, y] = fgPx(q[0], q[1]); c.beginPath(); c.arc(x, y, r * 1.1 * SCALE / 2 + .6, 0, 2 * Math.PI); c.fill(); };
    for (let d = dTip; d > dTip - ARM; d -= .25) disc(d > dLip ? layers[1] : layers[0], at(d), W(d));
    const tipQ = at(dTip), b0 = at(dTip - FL), b1 = at(dTip - FL - .8), dv = [b0[0] - b1[0], b0[1] - b1[1]], dl = Math.hypot(dv[0], dv[1]) || 1, nrmv = [dv[1] / dl, -dv[0] / dl];
    disc(dTip > dLip ? layers[1] : layers[0], tipQ, 2.0);
    disc(dTip - FL > dLip ? layers[1] : layers[0], [b0[0] + nrmv[0] * 1.6, b0[1] + nrmv[1] * 1.6], 1.6);
    // 她的手抓在前臂上：那裡挖掉，讓她的手看起來蓋在上面
    // 她的手抓在前臂上：抓的地方附近，她那一格是皮膚（手）的像素就讓她的手蓋在上面
    const grips = ((fi >= 0 && FG_GRIP[FG.disp.k.slice(3)]) || []).map((v) => fgPx(...sh0(A.wr(v)))), fr = fi >= 0 ? cur.sets[FG.disp.k][fi] : null, GR = 5.5 * SCALE;
    const herHand = (x, y) => { if (!fr || !grips.some(([gx, gy]) => (x - gx) ** 2 + (y - gy) ** 2 < GR * GR)) return false; const j = (y * fr.width + x) * 4; if (!fr.data[j + 3]) return false; return fr.data[j] + fr.data[j + 1] + fr.data[j + 2] < 330; };
    const Wd = H.width, Hd = H.height, out = c2.createImageData(Wd, Hd), od = out.data;
    const srcs = layers.map((c) => c.getImageData(0, 0, Wd, Hd).data);
    const on = (sd, x, y) => x >= 0 && y >= 0 && x < Wd && y < Hd && sd[(y * Wd + x) * 4 + 3] >= 128;
    for (let L2 = 1; L2 >= 0; L2--) {
      const sd = srcs[L2], alpha = L2 === 0 ? 255 : nude ? 0 : 80; if (!alpha) continue;
      for (let y = 0; y < Hd; y++) for (let x = 0; x < Wd; x++) {
        if (!on(sd, x, y)) continue;
        if (L2 === 1 && on(srcs[0], x, y)) continue;
        if (L2 === 0 && herHand(x, y)) continue;
        const i = (y * Wd + x) * 4, edge = !on(sd, x - 1, y) || !on(sd, x + 1, y) || !on(sd, x, y - 1) || !on(sd, x, y + 1);
        const c = edge ? [26, 20, 30] : [74, 60, 70];
        od[i] = c[0]; od[i + 1] = c[1]; od[i + 2] = c[2]; od[i + 3] = alpha;
      }
    }
    // 噴水（某一輪做完她到了最高那段才噴一次）：像開香檳——往畫面前方、微微往上噴開（fgSpray）
    if (FG.squirtAt && now - FG.squirtAt < FG_SQUIRT + 950) fgSpray(od, Wd, Hd, [g.cx + .2, Lz - .3], now - FG.squirtAt, [[0, 260]]);
    c2.putImageData(out, 0, 0);
  }
  function fingerBind() {
    // 按住下體 0.22 秒：可以玩弄才靠近（不行＝她馬上反抗）；點一下照舊是摸陰唇。按著不放：往左右滑選、放開＝結束
    canvas.addEventListener('pointerdown', (ev) => {
      // 2026-11-25 癱坐時按住下面：坐著被手指插入（每一輪一個動作；放開就停、手拿出來）
      if (FG.st === 'idle' && (COL.st === 'sit' || COL.st === 'hold') && cur) {
        const [cx1, cy1] = toCanvas(ev), d = COL.disp, img = d && cur.sets[d.k] && cur.sets[d.k][d.i];
        if (colZoneAt(img, Math.round(cx1), Math.round(cy1)) !== 'groin') return;
        clearTimeout(FG.holdT);
        const pid = ev.pointerId;
        FG.holdT = setTimeout(() => {
          FG.holdT = 0; FG.eatClick = true;
          const F2 = window.RoomTouch && window.RoomTouch.finger;
          if (!(F2 && F2.seatCan && F2.seatCan())) { colPoke(); return; }
          COL.finger = { pid, roundAt: 0 };
          if (!full(cur.sets.col_f, nOf('col_f'))) { ensureSet(cur, 'col_f'); bump(cur, 'col_f'); }
          colFingerRound();
        }, FG_HOLD);
        return;
      }
      if (FG.st !== 'idle' || COL.st !== 'none' || !cur || cur.cv !== CV) return;
      const [x, y] = toCanvas(ev); if (zoneAt(x, y) !== 'groin') return;
      clearTimeout(FG.holdT);
      const pid = ev.pointerId, x0 = ev.clientX;
      FG.holdT = setTimeout(() => {
        FG.holdT = 0; FG.eatClick = true;
        const F = window.RoomTouch && window.RoomTouch.finger;
        if (!(F && F.can())) {   // 不能玩弄：不靠近，她馬上反抗
          window.RoomTouch?.zone('groin');
          const kg = reactKey('groin', spec());
          if (cur && !cur.sets[kg]) ensureSet(cur, kg);
          if (cur && cur.sets[kg]) { if (!full(cur.sets[kg], nOf(kg))) bump(cur, kg); reactPlay = { kind: kg, t0: 0, wait: performance.now() }; play(); }
          return;
        }
        if (!fgStart()) return;
        FG.pid = pid; FG.x0 = x0; FG.choice = null;
        try { canvas.setPointerCapture(pid); } catch { /* 已經放開了 */ }
        // 手伸進去：通知 summon（對話框字出完一秒收、圖只閃一秒）；三段反應先算
        FG.wasIn = true; document.dispatchEvent(new CustomEvent('chat-shadow-finger', { detail: { on: true } }));
        const sp = spec(), ty = fgPoseOf(sp).slice(3, 4), now0 = fgPoseOf(sp);
        for (const k of ['fg_' + ty + '0', 'fg_' + ty + '1', 'fg_' + ty + '2', 'fg_' + ty + 'x', now0]) { ensureSet(cur, k); bump(cur, k); }   // 算的順序：現在這段 → 痙攣 → 高潮 → 有感 → 普通
      }, FG_HOLD);
    });
    canvas.addEventListener('pointermove', (ev) => {
      if (FG.pid == null || ev.pointerId !== FG.pid) return;
      if (FG.st !== 'in') { FG.x0 = ev.clientX; return; }   // 手還沒伸進去：起點跟著手指（伸進去以後才算滑）
      const dx = ev.clientX - FG.x0;
      FG.choice = dx <= -FG_SWIPE ? 'labia' : dx >= FG_SWIPE ? 'cervix_rub' : null;
    });
    const up = (ev) => {
      if (FG.holdT) { clearTimeout(FG.holdT); FG.holdT = 0; }
      if (COL.finger && ev.pointerId === COL.finger.pid) { COL.finger = null; window.RoomTouch?.finger?.end?.(); return; }   // 坐著的手指：放開就拿出來
      if (FG.pid != null && ev.pointerId === FG.pid) fgEnd();
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
  }

  // 生氣／開心也看她說的話（2026-11-21 使用者：話裡有「哼」「討厭」「生氣」「變態」這類字也算生氣）；「不生氣」「別生氣」不算
  const ANGRY_RE = /哼|討厭|讨厌|(?<![不沒没別别])生氣|(?<![不沒没別别])生气|變態|变态|色狼|走開|滾開|閉嘴|氣死|可惡|混蛋|笨蛋/;
  const HAPPY_RE = /哈哈|呵呵|嘻嘻|嘿嘿|噗哧|噗嗤|笑死|好好笑|開心|开心|太好了/;
  let talkMood = null;   // 這句開口時 summon 給的情緒（angry／happy／null）
  /** 她的字一個一個出來 → 說話動作；停下來 0.9 秒後回到呼吸。開口那一刻看 summon 的情緒；之後每出一個字看話裡有沒有生氣／笑的字。 */
  function talking() {
    const now = performance.now(), fresh = now > talkUntil;
    talkUntil = now + 900;
    const who = (document.getElementById('portrait-name')?.textContent || '').trim();
    if (!who || who === '你' || who === '旁白') return;
    if (fresh) { const sp = spec(); talkMood = sp && sp.angry ? 'angry' : sp && sp.happy ? 'happy' : null; }
    if (angPlay) return;
    const text = document.getElementById('portrait-meta')?.textContent || '';
    const kind = talkMood === 'angry' || ANGRY_RE.test(text) ? 'angry' : talkMood === 'happy' || HAPPY_RE.test(text) ? 'happy' : null;
    if (kind) maybeEmote(now, kind);
  }
  /** 生氣＝叉腰／抱胸，開心＝笑彎腰／摀嘴仰頭笑（同一種情緒 30 秒內用同一個）；還沒算好就插隊先算，這次照一般說話。 */
  function maybeEmote(now, kind) {
    if (angPlay || !cur || !cur.sets.ang_akimbo) return;
    if (!angPick || angPick.kind !== kind || now - angPick.at > 30000) { const L = EMO_OF[kind]; angPick = { kind, pose: L[Math.random() < .5 ? 0 : 1], at: now }; }
    angPick.at = now;
    const k = angPick.pose;
    if (!full(cur.sets[k], nOf(k))) { bump(cur, k); return; }
    angPlay = { kind: k, at: 0 }; play();
  }

  function boot() {
    const sheet = document.getElementById('portrait-sheet');
    if (!sheet) return;
    if (ensureEl()) bindSwitch();
    const mo = new MutationObserver(sync);
    mo.observe(sheet, { attributes: true, attributeFilter: ['hidden', 'class'] });
    const img = document.getElementById('portrait-img');
    if (img) mo.observe(img, { attributes: true, attributeFilter: ['data-sex-step'] });
    const scene = document.getElementById('room-scene-overlay');
    if (scene) mo.observe(scene, { attributes: true, attributeFilter: ['hidden'] });
    const meta = document.getElementById('portrait-meta');   // 她說的話
    if (meta) new MutationObserver(talking).observe(meta, { childList: true, subtree: true, characterData: true });
    // 換衣服、脫衣、懷孕肚子變了：開著的時候每 2 秒對一次（同一個身形不重算）
    setInterval(() => { if (!sheet.hidden) sync(); }, 2000);
    setInterval(() => { if (!sheet.hidden) squirtWatch(); else seenSeq = null; }, 300);   // 2026-11-25：summon 記到新的一次噴水
    // 有空先算（2026-11-24）：魅子在房間裡就先把她的黑影交給 RP5；樣子變了（脫衣、換衣服、關係）才再送
    setTimeout(prewarm, 4000);
    setInterval(prewarm, 30000);
    // 對話框高度、螢幕大小變了：重新對齊腳底
    window.addEventListener('resize', () => placeFeet());
    if (window.visualViewport) window.visualViewport.addEventListener('resize', () => placeFeet());
    document.addEventListener('focusin', () => { if (!sheet.hidden) placeFeet(); }, true);   // 點輸入框那一刻（鍵盤還沒出來）先記下立繪／黑影的位置   // iOS：鍵盤出來畫面高度不變，只有 visualViewport 變
    const tb = document.getElementById('talk-box');
    if (tb && typeof ResizeObserver === 'function') new ResizeObserver(() => placeFeet()).observe(tb);
    sync();
  }

  // 2026-11-22 後台算圖（server/shadow_render.mjs 用 Node 跑這個檔）：不碰畫面，只把算圖的函式交出去
  if (globalThis.__CHAT_SHADOW_HEADLESS) { Object.assign(globalThis.__CHAT_SHADOW_HEADLESS, { setF: (f) => { F = f; }, dollOf, wearOf, motion, drawFrame, nOf, playSeq, cvOf, CV, SCALE, N }); return; }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  // ---------------------------------------------------------------- testword 測試台（2026-11-21 使用者：黑影人動作測試，選體型、參數、衣著、動作，按播放）
  /** 這個動作怎麼播：[[第幾格, 停多久 ms], …]。 */
  function playSeq(pose) {
    const n = nOf(pose);
    if (pose === 'breathe' || pose === 'talk') return Array.from({ length: n }, (_, i) => [i, 1000 / FPS[pose]]);
    if (reactOf(pose)) return REACT_SEQ.map((i, k) => [i, REACT_MS[k]]);
    if (ANG[pose]) {
      const A = ANG[pose], out = [];
      for (let i = 0; i < A.enter; i++) out.push([i, A.ms(i)]);
      for (let r = 0; r < 3; r++) for (let i = A.loop[0]; i <= A.loop[1]; i++) out.push([i, A.ms(i)]);
      for (const i of A.exit) out.push([i, A.ms(i)]);
      return out;
    }
    if (BEAT[pose]) return Array.from({ length: n }, (_, i) => [i, BEAT[pose](i / (n - 1))]);
    return Array.from({ length: n }, (_, i) => [i, 150]);
  }
  /** spec：{look, undressStage, wife, tier, mode}；pose：動作。算好全部格子（有存過的直接拿）→ {frames, seq, doll}。 */
  async function testRender(spec, pose, onProgress) {
    await loadDroom();
    const UND = { shirt: 0, bra: 1, panties: 2 };
    // 2026-11-22 使用者：測試時比基尼還是舊的脫法 → 身上那套是比基尼時，脫衣動作一律照遊戲裡的脫法：先上面（手伸到背後解開，胸罩那段）、再下面（解開兩側的結）
    const bik = (wearOf(spec.outfit) || {}).top === 'bikini';
    if (bik && (pose in UND || pose === 'bikini')) pose = 'bikini';
    const parts = pose === 'bikini' ? [['bra', 0], ['panties', 2]] : [[pose, null]];
    const frames = [], seq = []; let doll = null, total = 0, done = 0;
    for (const [ps] of parts) total += nOf(ps);
    for (const [ps, st0] of parts) {
      let st = Math.max(0, Math.min(3, Number(spec.undressStage) || 0)), undressing = false, mode = spec.mode || null;
      if (st0 != null) { st = st0; undressing = true; }
      else if (ps in UND) { st = UND[ps]; undressing = true; }
      if (ps === 'peak') { st = 3; mode = 'touch'; }
      const d = dollOf(spec, st, undressing, mode), job = { key: JSON.stringify(d) }, n = nOf(ps), base = frames.length, part = [];
      doll = doll || d;
      let next = 0;
      const worker1 = async () => {
        while (next < n) {
          const f = next++, k = fkey(job, ps, f);
          let img = await cacheGet(k);
          if (!img) {
            const r = await renderFrame(d, ps, f);
            if (r.err) throw new Error(r.err);
            img = new ImageData(new Uint8ClampedArray(r.px), r.w, r.h);
            void cachePut(k, img);
          }
          part[f] = img;
          if (onProgress) onProgress(++done, total);
        }
      };
      await Promise.all(Array.from({ length: Math.max(1, workers.length) }, worker1));
      frames.push(...part);
      for (const [i, ms] of playSeq(ps)) seq.push([base + i, ms]);
    }
    return { frames, seq, doll, pose };
  }

  window.ChatShadow = { SCALE, prewarm: (sp) => { try { prewarm(sp || null); } catch (e) { console.warn('chat_shadow prewarm', e); } }, sync, undress, shapeOf, areolaOf, motion, deform, shade, ready: (k) => !!(cur && full(cur.sets[k], nOf(k))), P: () => cur && cur.P,
    test: { render: testRender, poses: () => ['breathe', 'talk', ...REACTS, ...ANGS, ...ANIMS, 'bikini', 'peak', 'fg_r0', 'fg_r1', 'fg_r2', 'fg_w0', 'fg_w1', 'fg_w2', 'fg_rx', 'fg_wx', 'col_d', 'col_q', 'col_s'] } };
})();
