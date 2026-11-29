/* 聊天畫面中間下方的陰莖（2026-11-29 使用者：畫面中間下方畫一隻陰莖，會根據興奮度勃起）。
   玩家第一人稱往下看自己：一個小 3D 模型（兩段膠囊的莖＋龜頭＋陰囊＋一撮陰毛），每格沿視線 ray march，
   肉色＋一階陰影（光從左上前方，跟聊天人偶同一個方向），外框深一階（疊在她身上才看得出來）。
   勃起＝RoomLookProvider().excite（玩家興奮／上限，0～1）：0 軟軟垂著、包皮蓋住龜頭；越高越往前抬、變長變粗；
   全勃起往上翹、龜頭整個露出來、偶爾一跳。興奮會自己慢慢掉（player_state decayPlayerIdle），陰莖也跟著慢慢軟。
   只在一般聊天顯示人偶（#chat-shadow）時出現；立繪模式、做愛畫面（有自己的陰莖）不畫。不擋觸控。 */
(function () {
  'use strict';
  // 2026-11-29 第二版（使用者：在螢幕底端、半透明；由上往下看自己的陰莖——軟的朝下垂、接著勃起伸直、最後往上翹）：
  //   透視鏡頭＝玩家的眼睛（根部正上方 34 單位、稍微後面），往前下方看；根部壓在畫布最下緣（陰囊在螢幕外）。
  //   世界：x 右、y 往前（往她那邊）、z 往上。
  const W = 180, H = 150, FOV = 34 * Math.PI / 180, ASP = W / H;
  const E = [0, -3, 34];
  const F = (() => { const a = -Math.atan2(34, 3) + Math.atan(.94 * Math.tan(FOV / 2)); return [0, Math.cos(a), Math.sin(a)]; })();   // 根部落在畫面下緣往上一點（sy＝−0.94）
  const R = [1, 0, 0], U = [0, -F[2], F[1]];
  const TV = Math.tan(FOV / 2), TH = TV * ASP;
  const L = norm([-.45, -.3, .85]);                   // 光（世界）：左上、從玩家這一側
  const SK = [222, 170, 140], GL = [214, 126, 132], SC = [204, 148, 124], HAIR = [46, 36, 44];
  const SH = shadeOf(SK), SH2 = shadeOf(SH, .84, -8, 1.1), GL_SH = shadeOf(GL), SC_SH = shadeOf(SC), OUT = [112, 70, 66], MEAT = [150, 70, 84];

  function norm(v) { const m = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / m, v[1] / m, v[2] / m]; }
  /** 陰影色：色相往紅紫偏、明度降、彩度稍高（跟 chat_shadow 的 skinShadow 同一套）。 */
  function shadeOf(c, dv = .82, dh = -12, ds = 1.25) {
    const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = !d ? 0 : mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360;
    const v = mx * dv, sat = Math.min(.85, Math.max(.08, (mx ? d / mx : 0) * ds)), hh = ((h + dh) % 360 + 360) % 360;
    const C = v * sat, X = C * (1 - Math.abs((hh / 60) % 2 - 1)), m = v - C, sx = Math.floor(hh / 60);
    const [r1, g1, b1] = [[C, X, 0], [X, C, 0], [0, C, X], [0, X, C], [X, 0, C], [C, 0, X]][sx % 6];
    return [Math.round((r1 + m) * 255), Math.round((g1 + m) * 255), Math.round((b1 + m) * 255)];
  }
  const lerp = (a, b, t) => a + (b - a) * t, ease = (t) => t * t * (3 - 2 * t), clamp01 = (t) => Math.max(0, Math.min(1, t));
  function capsule(p, a, b, r) {
    const ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], pa = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    const h = clamp01((pa[0] * ba[0] + pa[1] * ba[1] + pa[2] * ba[2]) / (ba[0] * ba[0] + ba[1] * ba[1] + ba[2] * ba[2]));
    return [Math.hypot(pa[0] - ba[0] * h, pa[1] - ba[1] * h, pa[2] - ba[2] * h) - r, h];
  }
  /** 兩端粗細不同的膠囊（iq 的 round cone）：a 端半徑 r1、b 端 r2。 */
  function roundCone(p, a, b, r1, r2) {
    const ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], pa = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    const l2 = ba[0] * ba[0] + ba[1] * ba[1] + ba[2] * ba[2], rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
    const y = pa[0] * ba[0] + pa[1] * ba[1] + pa[2] * ba[2], z = y - l2;
    const xv = [pa[0] * l2 - ba[0] * y, pa[1] * l2 - ba[1] * y, pa[2] * l2 - ba[2] * y], x2 = xv[0] * xv[0] + xv[1] * xv[1] + xv[2] * xv[2], y2 = y * y * l2, z2 = z * z * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
    if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
    return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
  }
  const sphere = (p, c, r) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) - r;
  const ellip = (p, c, rr) => { const q = [(p[0] - c[0]) / rr[0], (p[1] - c[1]) / rr[1], (p[2] - c[2]) / rr[2]]; const k = Math.hypot(q[0], q[1], q[2]); return (k - 1) * Math.min(rr[0], rr[1], rr[2]); };
  const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
  const dirOf = (deg) => { const a = deg * Math.PI / 180; return [0, Math.sin(a), -Math.cos(a)]; };   // 0°＝直直往下垂、90°＝往前、>90° 往上翹

  /** 這個勃起度的形狀。e：0～1；th：一跳（0～1）。 */
  function shape(e, th) {
    // 0～0.7：從往下垂（4°）抬到往前伸直（90°），同時變長變粗；0.7～1：往上翹到 128°
    const k = ease(clamp01(e / .7)), up = ease(clamp01((e - .7) / .3));
    const a2 = lerp(4, 90, k) + 38 * up + th * 6, a1 = Math.min(a2 + lerp(26, 0, k), lerp(30, 90, k) + 38 * up);
    const len = lerp(5.2, 12.4, k), r = lerp(1.32, 1.72, k) * (1 + th * .03), d1 = dirOf(a1), d2 = dirOf(a2);
    const base = [0, .15, 0], mid = [base[0] + d1[0] * len * .45, base[1] + d1[1] * len * .45, base[2] + d1[2] * len * .45];
    const tip = [mid[0] + d2[0] * len * .55, mid[1] + d2[1] * len * .55, mid[2] + d2[2] * len * .55];
    const bare = ease(clamp01((e - .3) / .4));    // 龜頭露出來多少（包皮往後退）
    const gl = r * 1.55, gc = [tip[0] - d2[0] * gl * .45, tip[1] - d2[1] * gl * .45, tip[2] - d2[2] * gl * .45];
    const sag = lerp(.75, .15, k);
    // aoK：根部陰影的範圍——很軟（從上面只看得到接身體那個圓頭）不畫，開始勃起才出現
    const rb = r * lerp(.92, .7, up);   // 根部比較細；往上翹時更細（使用者 2026-11-29）
    return { base, mid, tip, r, rb, len, d1, d2, bare, aoK: clamp01((k - .1) / .4), gl, gc, gr: r * lerp(1.0, 1.14, bare),
      balls: [[-1.05, -.6, -1.7 - sag], [1.05, -.6, -1.8 - sag]], br: lerp(1.6, 1.45, k) };
  }
  /** 三層分開算（陰莖永遠畫在最前面：從上往下看，垂下來的陰莖蓋在陰囊前面）：回傳 [距離, 部位]，1 莖、2 龜頭、3 陰囊、4 陰毛。 */
  function sdfPenis(p, S) {
    const s1 = roundCone(p, S.base, S.mid, S.rb, S.r), s2 = capsule(p, S.mid, S.tip, S.r);
    let d = Math.min(s1, s2[0]);   // 兩段直接接（smin 會在接縫撐出一圈凸起）
    const gd = capsule(p, S.gc, S.tip, S.gr * .92)[0];   // 龜頭：前端稍微寬一點（冠狀溝那圈凸起）；包皮蓋著時跟莖差不多粗
    if (s2[1] > .55) d = Math.min(d, gd);
    const segL = Math.max(.01, Math.hypot(S.tip[0] - S.mid[0], S.tip[1] - S.mid[1], S.tip[2] - S.mid[2]));
    return [d, s2[1] > 1 - (S.gl / segL) * (.22 + .78 * S.bare) ? 2 : 1];
  }
  const sdfBalls = (p, S) => [smin(sphere(p, S.balls[0], S.br), sphere(p, S.balls[1], S.br), .9), 3];
  const sdfHair = (p) => [ellip(p, [0, -.45, .75], [1.9, .55, 1.0]), 4];
  const LAYERS = [sdfPenis, sdfBalls];   // 陰毛（sdfHair）試過：只露出兩側幾個黑點像雜點，先不畫
  function render(e, th) {
    const S = shape(e, th), img = new ImageData(W, H), px = img.data, dep = new Float32Array(W * H).fill(-1e9), prt = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const sx = ((x + .5) / W * 2 - 1) * TH, sy = (1 - (y + .5) / H * 2) * TV;
      const dir = norm([F[0] + R[0] * sx + U[0] * sy, F[1] + R[1] * sx + U[1] * sy, F[2] + R[2] * sx + U[2] * sy]), o = E;
      let t = 0, hit = false, part = 0, fn = null;
      for (const sdf of LAYERS) {   // 前面那層打到就不看後面的
        t = 0;
        for (let i = 0; i < 90 && t < 80; i++) {
          const p = [o[0] + dir[0] * t, o[1] + dir[1] * t, o[2] + dir[2] * t], [d, pt] = sdf(p, S);
          if (d < .02) { hit = true; part = pt; break; }
          t += Math.max(d, .02);
        }
        if (hit) { fn = sdf; break; }
      }
      if (!hit) continue;
      const sdf = fn, p = [o[0] + dir[0] * t, o[1] + dir[1] * t, o[2] + dir[2] * t], h = .03;
      const n = norm([sdf([p[0] + h, p[1], p[2]], S)[0] - sdf([p[0] - h, p[1], p[2]], S)[0], sdf([p[0], p[1] + h, p[2]], S)[0] - sdf([p[0], p[1] - h, p[2]], S)[0], sdf([p[0], p[1], p[2] + h], S)[0] - sdf([p[0], p[1], p[2] - h], S)[0]]);
      const lit = n[0] * L[0] + n[1] * L[1] + n[2] * L[2] > .28;
      let c = part === 2 ? (lit ? GL : GL_SH) : part === 3 ? (lit ? SC : SC_SH) : part === 4 ? HAIR : lit ? SK : SH;
      if (part === 1 && S.aoK > 0) {   // 2026-11-29 使用者：根部要有陰影——接進身體那一段塗陰影色，最貼近的地方再深一階
        const along = (p[0] - S.base[0]) * S.d1[0] + (p[1] - S.base[1]) * S.d1[1] + (p[2] - S.base[2]) * S.d1[2];
        if (along < Math.min(S.rb * .9, S.len * .1) * S.aoK) c = SH2; else if (along < Math.min(S.rb * 2.2, S.len * .26) * S.aoK) c = SH;   // 範圍跟著長度（軟的時候很短，不要整根都暗）
      }
      if (part === 2 && S.bare > .5) {   // 尿道口：龜頭最前端一小點
        const q = [p[0] - S.tip[0], p[1] - S.tip[1], p[2] - S.tip[2]], along = q[0] * S.d2[0] + q[1] * S.d2[1] + q[2] * S.d2[2];
        if (along > -S.r * .35 && Math.abs(p[0] - S.tip[0]) < .22) c = MEAT;
      }
      const k = (y * W + x) * 4; px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; px[k + 3] = 255;
      dep[y * W + x] = -t; prt[y * W + x] = part;
    }
    // 外框：旁邊是空的、或是更遠的別的部位（陰莖疊在陰囊前面）→ 深一階的線（陰毛不描）
    const out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (!px[i * 4 + 3] || prt[i] === 4) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy, j = yy * W + xx;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H || !px[j * 4 + 3]) { out[i] = 1; break; }
        if ((prt[i] <= 2) !== (prt[j] <= 2) && prt[j] !== 4 && prt[i] <= 2) { out[i] = 1; break; }   // 陰莖疊在陰囊前面：陰莖那一邊描線
      }
    }
    for (let i = 0; i < W * H; i++) if (out[i]) { px[i * 4] = OUT[0]; px[i * 4 + 1] = OUT[1]; px[i * 4 + 2] = OUT[2]; }
    return img;
  }

  // ---------------------------------------------------------------- 畫面
  // 勃起度分 21 階（0、0.05…1），每階算一次存起來（一階 0.2～0.4 秒）；全硬時那一跳用 CSS 縮放，不重算
  const STEPS = 20, frames = new Map();
  let el = null, ctx = null, shownQ = -1, cur = -1, raf = 0, lastT = 0, busyUntil = 0;
  function ensureEl() {
    if (el) return el;
    const sheet = document.getElementById('portrait-sheet'), cs = document.getElementById('chat-shadow'); if (!sheet || !cs) return null;   // 聊天人偶還沒建好就等下一輪
    el = document.createElement('canvas'); el.id = 'pov-penis'; el.width = W; el.height = H; el.hidden = true;
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;left:50%;bottom:0;transform:translateX(-50%);transform-origin:50% 100%;z-index:10;pointer-events:none;image-rendering:pixelated;opacity:.55';
    sheet.appendChild(el); ctx = el.getContext('2d');   // 螢幕最底端、半透明、疊在對話框上面（不擋點擊）
    return el;
  }
  function want() {
    const sheet = document.getElementById('portrait-sheet'), cs = document.getElementById('chat-shadow');
    if (!sheet || sheet.hidden || !cs || cs.hidden || cs.classList.contains('cs-out') || sheet.classList.contains('portrait-mode')) return null;
    if (document.getElementById('portrait-img')?.dataset.sexStep) return null;
    let s = null; try { s = typeof window.RoomLookProvider === 'function' ? window.RoomLookProvider() : null; } catch { s = null; }
    return s && typeof s.excite === 'number' ? s : null;
  }
  /** 螢幕最底端正中間；寬度約螢幕寬的 70%（最多 520px），像素放大倍數取整數的一半單位（看起來方方正正）。 */
  function place() {
    const k = Math.max(1, Math.round(Math.min(520, window.innerWidth * .7) / W * 2) / 2);
    el.style.width = W * k + 'px'; el.style.height = H * k + 'px';
  }
  function frameOf(q) {
    let f = frames.get(q);
    if (!f && performance.now() >= busyUntil) { const t0 = performance.now(); f = render(q / STEPS, 0); frames.set(q, f); busyUntil = performance.now() + (performance.now() - t0) * .5; }   // 一階一階算，中間讓主執行緒喘口氣
    return f;
  }
  function tick(t) {
    raf = 0;
    const s = want();
    if (!s) { if (!el.hidden) el.hidden = true; return; }
    const now = performance.now(), ejOn = EJ && now < EJ.holdUntil;
    const target = ejOn ? 1 : clamp01(s.excite);   // 射精中：撐在全硬（射完興奮歸零才慢慢軟）
    if (cur < 0) cur = target;
    const dt = lastT ? Math.min(.25, (t - lastT) / 1000) : 0; lastT = t;
    cur += Math.sign(target - cur) * Math.min(Math.abs(target - cur), dt * (target > cur ? .8 : .35));   // 硬得快、軟得慢
    const q = Math.round(cur * STEPS);
    if (q !== shownQ) { const f = frameOf(q); if (f) { ctx.putImageData(f, 0, 0); shownQ = q; } }
    if (el.hidden && shownQ >= 0) el.hidden = false;
    let th = cur > .72 ? Math.max(0, Math.sin(t / 1000 * 2 * Math.PI / 1.3) - .86) / .14 : 0;   // 全硬時偶爾一跳
    if (ejOn) { th = 0; for (const sp of EJ.spurts) { const u = (now - EJ.t0 - sp.at) / 150; if (u >= 0 && u < 1) th = Math.max(th, Math.sin(u * Math.PI) * (1.2 + sp.s * 1.6)); } }   // 每一股抽一下
    el.style.transform = 'translateX(-50%)' + (th > 0 ? ` scale(${1 + th * .025},${1 + th * .05})` : '');
    place();
    raf = requestAnimationFrame(tick);
  }
  // ---------------------------------------------------------------- 射精（2026-11-29 使用者：精液噴在對話框上，慢慢流下去）
  //   test_room_summon 射精時發 'player-ejaculate'（detail.cc＝射了幾 cc；0＝空包彈只抽不噴）。
  //   陰莖撐在全硬、一股一股抽；每一股從龜頭頂噴出一條弧線落在對話框上 → 一攤＋旁邊幾滴 → 往下流成一條條（走走停停、越流越細），
  //   全部流完停 4 秒再慢慢淡掉；關掉聊天就清掉。另外一張全螢幕畫布（像素跟陰莖一樣大，不擋點擊）。
  let EJ = null, fx = null;
  const tipCache = new Map();
  /** 這一階畫面上龜頭頂在哪（畫布格）。 */
  function tipOf(q) {
    if (tipCache.has(q)) return tipCache.get(q);
    const f = frames.get(q); if (!f) return null;
    for (let y = 0; y < H; y++) { let sx = 0, n = 0; for (let x = 0; x < W; x++) if (f.data[(y * W + x) * 4 + 3]) { sx += x; n++; } if (n) { const r = [sx / n, y + 1]; tipCache.set(q, r); return r; } }
    return null;
  }
  function fxEnsure() {
    const k = Math.max(1, Math.round(Math.min(520, window.innerWidth * .7) / W * 2) / 2), cw = Math.ceil(window.innerWidth / k), ch = Math.ceil(window.innerHeight / k);
    if (!fx) {
      const c = document.createElement('canvas'); c.id = 'cum-fx'; c.setAttribute('aria-hidden', 'true');
      c.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:11;pointer-events:none;image-rendering:pixelated';
      document.getElementById('portrait-sheet').appendChild(c);
      fx = { c, g: c.getContext('2d'), k: 0, w: 0, h: 0, a: null, fly: [], drips: [], doneAt: 0, raf: 0, last: 0 };
    }
    if (fx.w !== cw || fx.h !== ch) { fx.k = k; fx.w = fx.c.width = cw; fx.h = fx.c.height = ch; fx.a = new Float32Array(cw * ch); fx.fly = []; fx.drips = []; }
    return fx;
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  function stamp(x, y, r, a) {   // 一坨（圓）疊進精液那層
    const { w, h } = fx, A = fx.a;
    for (let yy = Math.floor(y - r); yy <= Math.ceil(y + r); yy++) for (let xx = Math.floor(x - r); xx <= Math.ceil(x + r); xx++) {
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const d = Math.hypot(xx + .5 - x, yy + .5 - y); if (d > r) continue;
      const i = yy * w + xx; A[i] = Math.max(A[i], a);
    }
  }
  function land(f) {   // 落在對話框上：一攤＋濺開的小滴＋順著飛的方向拖一下，再分出幾條往下流
    const r0 = 2.2 + 2.6 * f.s;
    stamp(f.x1, f.y1, r0, 1);
    for (let i = 0; i < 3 + Math.round(4 * f.s); i++) { const a = rnd(0, 2 * Math.PI), d = rnd(r0 * 1.2, r0 * 2.8); stamp(f.x1 + Math.cos(a) * d, f.y1 + Math.sin(a) * d * .7, rnd(.7, 1.6), 1); }
    for (let i = 0; i < 4; i++) stamp(f.x1 + f.vx * i * .8, f.y1 + f.vy * i * .8, r0 * (1 - i * .2), 1);
    const n = 1 + (f.s > .55 ? 1 : 0) + (Math.random() < .5 ? 1 : 0);
    for (let i = 0; i < n; i++) fx.drips.push({ x: Math.round(f.x1 + rnd(-r0 * .7, r0 * .7)), y: f.y1 + r0 * .6, vol: rnd(25, 55) * (.5 + f.s), w: r0 > 3.6 && i === 0 ? 2 : 1, v: rnd(5, 11), stop: 0, ph: rnd(0, 9) });
  }
  function fxTick(t) {
    fx.raf = 0;
    const sheet = document.getElementById('portrait-sheet');
    if (!sheet || sheet.hidden) { fx.a.fill(0); fx.fly = []; fx.drips = []; EJ = null; fx.g.clearRect(0, 0, fx.w, fx.h); return; }   // 關掉聊天就清掉
    const dt = fx.last ? Math.min(.1, (t - fx.last) / 1000) : 0; fx.last = t;
    const now = performance.now();
    // 該噴的那一股：從龜頭頂飛出去
    if (EJ) for (const sp of EJ.spurts) {
      if (sp.fired || now - EJ.t0 < sp.at || !sp.wet) continue;
      sp.fired = true;
      const tp = tipOf(shownQ), r = el.getBoundingClientRect(), box = document.getElementById('talk-box')?.getBoundingClientRect();
      if (!tp || !r.width || !box) continue;
      const x0 = (r.left + tp[0] * r.width / W) / fx.k, y0 = (r.top + tp[1] * r.height / H) / fx.k;
      const LX = [0, -.2, .22, -.32, .3, -.1], LY = [.14, .26, .34, .46, .56, .64], j = EJ.spurts.indexOf(sp);   // 左右交錯：第一股最強落在中間偏上，越後面越弱、越低
      const x1 = (box.left + box.width * (.5 + LX[j] + rnd(-.05, .05))) / fx.k, y1 = (box.top + box.height * (LY[j] + rnd(-.05, .05))) / fx.k;
      const dur = 230 + 120 * sp.s, len = Math.hypot(x1 - x0, y1 - y0) || 1;
      fx.fly.push({ x0, y0, x1, y1, t0: now, dur, arc: (14 + 26 * sp.s), s: sp.s, vx: (x1 - x0) / len, vy: (y1 - y0) / len, px: x0, py: y0 });
    }
    // 飛行中：拋物線＋一小段拖尾；到了就落地
    const live = [];
    for (const f of fx.fly) {
      const u = Math.min(1, (now - f.t0) / f.dur);
      const x = f.x0 + (f.x1 - f.x0) * u, y = f.y0 + (f.y1 - f.y0) * u - f.arc * 4 * u * (1 - u);
      f.trail = [[f.px, f.py], [x, y]]; f.px = x; f.py = y;
      if (u >= 1) land(f); else live.push(f);
    }
    fx.fly = live;
    // 往下流：走走停停（偶爾卡住一下）、越流越細，流完留一顆小水滴
    let moving = 0;
    for (const d of fx.drips) {
      if (d.vol <= 0 || d.y >= fx.h - 1) continue;
      moving++;
      if (d.stop > 0) { d.stop -= dt; continue; }
      if (Math.random() < dt * .35) { d.stop = rnd(.3, 1.2); continue; }
      const sp = d.v * (.55 + .45 * Math.sin(now / 1000 * 1.7 + d.ph) + .3), dy = sp * dt, y2 = d.y + dy;
      for (let yy = Math.floor(d.y); yy <= Math.floor(y2); yy++) for (let k = 0; k < d.w; k++) { const xx = d.x + k; if (xx >= 0 && xx < fx.w && yy >= 0 && yy < fx.h) { const i = yy * fx.w + xx; fx.a[i] = Math.max(fx.a[i], .85); } }
      d.y = y2; d.vol -= dy; if (d.vol < 12 && d.w > 1) d.w = 1;
      if (Math.random() < dt * .25) d.x += Math.random() < .5 ? -1 : 1;
    }
    const busy = fx.fly.length || moving || (EJ && EJ.spurts.some((sp) => sp.wet && !sp.fired));
    if (busy) fx.doneAt = 0; else if (!fx.doneAt) fx.doneAt = now;
    const fade = fx.doneAt ? 1 - clamp01((now - fx.doneAt - 4000) / 3000) : 1;   // 流完停 4 秒再淡掉
    // 畫：乳白、下緣一圈淡灰（厚度）、上緣一點亮白；流的那條前端一顆水滴
    const img = fx.g.createImageData(fx.w, fx.h), px = img.data, A = fx.a, w = fx.w;
    const heads = new Map(); for (const d of fx.drips) if (d.y < fx.h) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= d.w; dx++) { if (Math.abs(dx - (d.w - 1) / 2) + Math.abs(dy) > (d.w > 1 ? 2 : 1.5)) continue; const xx = d.x + dx, yy = Math.round(d.y) + dy; if (xx >= 0 && xx < w && yy >= 0 && yy < fx.h) heads.set(yy * w + xx, 1); }
    for (const f of fx.fly) if (f.trail) for (let i = 0; i <= 6; i++) { const u = i / 6, x = f.trail[0][0] + (f.trail[1][0] - f.trail[0][0]) * u, y = f.trail[0][1] + (f.trail[1][1] - f.trail[0][1]) * u, rr = 1 + u * (.6 + f.s); for (let yy = Math.floor(y - rr); yy <= y + rr; yy++) for (let xx = Math.floor(x - rr); xx <= x + rr; xx++) if (xx >= 0 && xx < w && yy >= 0 && yy < fx.h && Math.hypot(xx + .5 - x, yy + .5 - y) <= rr) heads.set(yy * w + xx, 1); }
    const at = (i) => (A[i] > .3 || heads.has(i));
    for (let y = 0; y < fx.h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!at(i)) continue;
      const below = y + 1 < fx.h && at(i + w), above = y > 0 && at(i - w);
      const c = !below ? [196, 192, 202] : !above ? [255, 255, 252] : [244, 242, 236], j = i * 4;
      px[j] = c[0]; px[j + 1] = c[1]; px[j + 2] = c[2]; px[j + 3] = Math.round(232 * fade * Math.min(1, heads.has(i) ? 1 : A[i]));
    }
    fx.g.putImageData(img, 0, 0);
    if (fade <= 0) { A.fill(0); fx.drips = []; fx.doneAt = 0; EJ = null; return; }
    fx.raf = requestAnimationFrame(fxTick);
  }
  document.addEventListener('player-ejaculate', (ev) => {
    if (!ensureEl() || !want()) return;
    const cc = Math.max(0, Number(ev.detail && ev.detail.cc) || 0), n = cc <= 0 ? 4 : Math.min(6, 2 + Math.round(cc / 4));
    const at = [0, 380, 720, 1040, 1340, 1620], st = [1, .85, .7, .55, .42, .32];
    EJ = { t0: performance.now() + 120, holdUntil: 0, spurts: Array.from({ length: n }, (_, i) => ({ at: at[i], s: st[i] * (cc <= 0 ? .4 : 1), wet: cc > 0, fired: false })) };
    EJ.holdUntil = EJ.t0 + at[n - 1] + 900;
    cur = Math.max(cur, .95);   // 馬上撐到全硬
    poll();
    fxEnsure(); if (!fx.raf) { fx.last = 0; fx.raf = requestAnimationFrame(fxTick); }
  });
  function poll() { if (!ensureEl()) return; if (!raf && want()) { lastT = 0; raf = requestAnimationFrame(tick); } }
  if (globalThis.__POV_PENIS_HEADLESS) { Object.assign(globalThis.__POV_PENIS_HEADLESS, { render, W, H }); return; }
  setInterval(poll, 250);
  window.PovPenis = { render, ejaculate: (cc = 14) => document.dispatchEvent(new CustomEvent('player-ejaculate', { detail: { cc } })) };   // 除錯：PovPenis.ejaculate()
})();
