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
  const SH = shadeOf(SK), SH2 = shadeOf(SH, .84, -8, 1.1), GL_SH = shadeOf(GL), SC_SH = shadeOf(SC), INNER = [218, 150, 140], INNER_SH = shadeOf(INNER), OUT = [112, 70, 66], MEAT = [150, 70, 84];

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

  /** 這個勃起度的形狀。e：0～1；th：一跳（0～1）。
      2026-12-04 第三版（使用者：龜頭沒做出來）：莖分三段——根部、中段直、後段往上勾（越硬勾越多）；
      龜頭是一顆前端收尖的「頭盔」，後緣是一圈龜頭冠（越硬越比莖粗、背側比腹側長）、冠後面的冠狀溝比莖細一點；
      包皮＝把龜頭整個往外包一層皮：軟的時候包住、前端收一個小皺口，勃起時往後推開，推到冠狀溝後面堆成一圈。 */
  function shape(e, th) {
    // 0～0.7：從往下垂（4°）抬到往前伸直（90°），同時變長變粗；0.7～1：往上翹到 128°
    const k = ease(clamp01(e / .7)), up = ease(clamp01((e - .7) / .3));
    const a2 = lerp(4, 90, k) + 38 * up + th * 6, a1 = Math.min(a2 + lerp(26, 0, k), lerp(30, 90, k) + 38 * up);
    const a3 = a2 + 24 * ease(clamp01((e - .35) / .65));   // 後段往上勾（往背側＝肚子那邊）
    const len = lerp(5.2, 12.4, k), r = lerp(1.32, 1.72, k) * (1 + th * .03), d1 = dirOf(a1), d2 = dirOf(a2), d3 = dirOf(a3), dors = dirOf(a3 + 90);
    const add = (a, d, t) => [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
    const base = [0, .15, 0], mid = add(base, d1, len * .3), knee = add(mid, d2, len * .42);
    const bare = ease(clamp01((e - .3) / .4));          // 包皮推開多少
    const cr = ease(clamp01((e - .25) / .75));          // 龜頭冠凸出來多少
    const gl = r * lerp(1.35, 1.6, k), rc = r * (.98 + .18 * cr), rs = r * (1 - .1 * cr);
    const gc = add(knee, d3, Math.max(r * .25, len * .28 - gl)), tip = add(gc, d3, gl);   // gc：龜頭冠那一圈的中心
    const thk = r * .13, fpos = lerp(gl + thk * .6, -r * .25, bare);   // 包皮厚度、包皮前緣（從龜頭冠量）
    const rgAt = (x) => x <= 0 ? rs : rc * Math.sqrt(Math.max(0, 1 - (x / gl) ** 2));
    const sag = lerp(.75, .15, k);
    // aoK：根部陰影的範圍——很軟（從上面只看得到接身體那個圓頭）不畫，開始勃起才出現
    const rb = r * lerp(.92, .7, up);   // 根部比較細；往上翹時更細（使用者 2026-11-29）
    return { base, mid, knee, tip, r, rb, rs, rc, len, d1, d2, d3, dors, bare, aoK: clamp01((k - .1) / .4), gl, gc, thk,
      fp: add(gc, d3, fpos), fR: Math.max(thk * .4, rgAt(fpos) + thk * .5), fm: thk * lerp(.8, 1.4, bare) * lerp(1, .6, up), back: add(gc, d3, -r),
      balls: [[-1.05, -.6, -1.7 - sag], [1.05, -.6, -1.8 - sag]], br: lerp(1.6, 1.45, k) };
  }
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  /** 龜頭：頭盔形＝半個橢圓球（往前長、背腹稍扁），後緣切平＝龜頭冠；切面斜一點（背側往後、腹側往前）。 */
  function glans(p, S) {
    const q = sub3(p, S.gc), b = dot3(q, S.dors), a = dot3(q, S.d3) + .12 * b, c = q[0];
    const bb = b + S.r * .06, ra = S.gl, rb = S.rc * (bb < 0 ? .8 : .95), rcx = S.rc;   // 中心稍微偏腹側（尿道口在前端偏下）；腹側扁一點（冠在腹側比較不凸，接繫帶）
    const k0 = Math.hypot(a / ra, bb / rb, c / rcx), k1 = Math.hypot(a / (ra * ra), bb / (rb * rb), c / (rcx * rcx));
    return Math.max(k0 * (k0 - 1) / Math.max(k1, 1e-6), -a);
  }
  /** 三層分開算（陰莖永遠畫在最前面：從上往下看，垂下來的陰莖蓋在陰囊前面）：回傳 [距離, 部位]，1 莖／包皮、2 龜頭、5 包皮內側（推開後那一圈）、3 陰囊、4 陰毛。 */
  function sdfPenis(p, S) {
    let d = Math.min(roundCone(p, S.base, S.mid, S.rb, S.r), capsule(p, S.mid, S.knee, S.r)[0]), part = 1;
    d = Math.min(d, roundCone(p, S.knee, S.gc, S.r, S.rs));   // 後段（冠狀溝比莖細一點）
    const g = glans(p, S);
    if (S.bare < 1) {   // 包皮：龜頭往外包一層，前緣切掉；前緣一圈捲起來
      let sl = smin(g - S.thk, capsule(p, S.back, S.gc, S.rs + S.thk)[0], S.r * .5);
      sl = Math.max(sl, dot3(sub3(p, S.fp), S.d3));
      if (S.bare < .15) {   // 完全包住：前端收一個小皺口（跟包皮融在一起）
        const f = 1 - S.bare / .15, e2 = [S.fp[0] + S.d3[0] * S.r * .16 * f, S.fp[1] + S.d3[1] * S.r * .16 * f, S.fp[2] + S.d3[2] * S.r * .16 * f];
        sl = smin(sl, roundCone(p, [S.fp[0] - S.d3[0] * S.r * .1, S.fp[1] - S.d3[1] * S.r * .1, S.fp[2] - S.d3[2] * S.r * .1], e2, S.r * .26, S.r * .13), S.r * .25);
      }
      d = Math.min(d, sl);
      const q = sub3(p, S.fp), ax = dot3(q, S.d3), rad = Math.hypot(q[0] - S.d3[0] * ax, q[1] - S.d3[1] * ax, q[2] - S.d3[2] * ax);
      const rim = Math.hypot(rad - S.fR, ax) - S.fm;
      if (S.bare > .15 && rim < d) { d = rim; part = 5; }
    }
    if (g < d) { d = g; part = 2; }
    return [d, part];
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
      let c = part === 2 ? (lit ? GL : GL_SH) : part === 5 ? (lit ? INNER : INNER_SH) : part === 3 ? (lit ? SC : SC_SH) : part === 4 ? HAIR : lit ? SK : SH;
      if (part === 1 && S.aoK > 0) {   // 2026-11-29 使用者：根部要有陰影——接進身體那一段塗陰影色，最貼近的地方再深一階
        const along = (p[0] - S.base[0]) * S.d1[0] + (p[1] - S.base[1]) * S.d1[1] + (p[2] - S.base[2]) * S.d1[2];
        if (along < Math.min(S.rb * .9, S.len * .1) * S.aoK) c = SH2; else if (along < Math.min(S.rb * 2.2, S.len * .26) * S.aoK) c = SH;   // 範圍跟著長度（軟的時候很短，不要整根都暗）
      }
      if (part === 2 && S.bare > .5) {   // 尿道口：龜頭最前端一條小縫
        const along = dot3(sub3(p, S.tip), S.d3);
        if (along > -S.r * .3 && Math.abs(p[0] - S.tip[0]) < .22) c = MEAT;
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
        if (prt[j] === 3 && prt[i] !== 3) { out[i] = 1; break; }   // 陰莖疊在陰囊前面：陰莖那一邊描線
      }
    }
    // 冠狀溝：莖／包皮緊貼著龜頭的那一格塗深（龜頭冠那一圈的陰影）
    const groove = new Uint8Array(W * H);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (prt[i] !== 1 && prt[i] !== 5) continue; if (prt[i - 1] === 2 || prt[i + 1] === 2 || prt[i - W] === 2 || prt[i + W] === 2) groove[i] = 1; }
    for (let i = 0; i < W * H; i++) if (groove[i] && !out[i]) { px[i * 4] = SH2[0]; px[i * 4 + 1] = SH2[1]; px[i * 4 + 2] = SH2[2]; }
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
    const now = performance.now(), ejOn = EJ && (!EJ.t0 || now < EJ.holdUntil);   // 射精：先硬到最高、射完才放
    const target = ejOn ? 1 : clamp01(s.excite);   // 射精中：撐在全硬（射完興奮歸零才慢慢軟）
    if (cur < 0) cur = target;
    const dt = lastT ? Math.min(.25, (t - lastT) / 1000) : 0; lastT = t;
    cur += Math.sign(target - cur) * Math.min(Math.abs(target - cur), dt * (target > cur ? .8 : .35));   // 硬得快、軟得慢
    const q = Math.round(cur * STEPS);
    if (q !== shownQ) { const f = frameOf(q); if (f) { ctx.putImageData(f, 0, 0); shownQ = q; } }
    if (el.hidden && shownQ >= 0) el.hidden = false;
    let th = cur > .72 ? Math.max(0, Math.sin(t / 1000 * 2 * Math.PI / 1.3) - .86) / .14 : 0;   // 全硬時偶爾一跳
    if (ejOn && EJ.t0) { th = 0; for (const sp of EJ.spurts) { const u = (now - EJ.t0 - sp.at) / 150; if (u >= 0 && u < 1) th = Math.max(th, Math.sin(u * Math.PI) * (1.2 + sp.s * 1.6)); } }   // 每一股抽一下
    el.style.transform = 'translateX(-50%)' + (th > 0 ? ` scale(${1 + th * .025},${1 + th * .05})` : '');
    place();
    raf = requestAnimationFrame(tick);
  }
  // ---------------------------------------------------------------- 射精
  // 2026-11-29 第二版（使用者：噴在對話框上流下去不對——完全勃起才射，往前射，但射不到她）：
  //   test_room_summon 射精時發 'player-ejaculate'（detail.cc＝射了幾 cc；0＝空包彈只抽不噴）。
  //   先撐到完全勃起（翹到最高）才開始；一股一股抽，每股從龜頭頂往前（畫面上方、往她那邊）噴出一條（一串小滴、帶拖尾），
  //   拋物線最高到她膝蓋上下，落在她腳前面的地板上（她腳底那條線、腳的前面）積成一小灘；不噴到她身上、不在對話框上流。
  //   最後一滴落地停 6 秒再淡掉；關掉聊天就清掉。另一張全螢幕畫布（像素跟陰莖一樣大，不擋點擊）。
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
      fx = { c, g: c.getContext('2d'), k: 0, w: 0, h: 0, a: null, drops: [], doneAt: 0, raf: 0, last: 0 };
    }
    if (fx.w !== cw || fx.h !== ch) { fx.k = k; fx.w = fx.c.width = cw; fx.h = fx.c.height = ch; fx.a = new Float32Array(cw * ch); fx.drops = []; }
    return fx;
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  function puddle(x, y, rx, ry) {   // 地上一小灘（扁的橢圓）
    const { w, h } = fx, A = fx.a;
    for (let yy = Math.floor(y - ry); yy <= Math.ceil(y + ry); yy++) for (let xx = Math.floor(x - rx); xx <= Math.ceil(x + rx); xx++) {
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const q = ((xx + .5 - x) / rx) ** 2 + ((yy + .5 - y) / ry) ** 2; if (q > 1) continue;
      A[yy * w + xx] = 1;
    }
  }
  /** 一股：從龜頭頂往前噴一串小滴，算好初速讓它最高到 peak、落在地上 (x1, floorY)。 */
  function spurt(sp, j) {
    const tp = tipOf(shownQ), r = el.getBoundingClientRect(), box = document.getElementById('talk-box')?.getBoundingClientRect(), dc = document.querySelector('#chat-shadow canvas')?.getBoundingClientRect();
    if (!tp || !r.width) return;
    const k = fx.k, x0 = (r.left + tp[0] * r.width / W) / k, y0 = (r.top + tp[1] * r.height / H) / k;
    const floorY = ((box ? box.top : window.innerHeight * .8) - 3) / k;              // 她腳底那條線（聊天人偶的腳踩在對話框上緣上面 2px）
    const dollH = dc && dc.height ? dc.height / k : 280;
    // 弧線壓低：最高只到她腳踝～小腿下緣（再高在畫面上就疊到她腿上，看起來像射到她）；落在她腳前面一點的地板上
    const peak = Math.min(y0 - 5, floorY - dollH * (.035 + .055 * sp.s)), g = 620;
    const LX = [-.05, .07, -.11, .12, -.03, .05], x1 = x0 + (window.innerWidth / k) * (LX[j] + rnd(-.015, .015));
    const vy0 = -Math.sqrt(2 * g * Math.max(4, y0 - peak)), land = floorY + rnd(-1.5, 1.5);
    const T = (-vy0 + Math.sqrt(vy0 * vy0 + 2 * g * (land - y0))) / g, vx = (x1 - x0) / T;
    const n = 6 + Math.round(10 * sp.s), now = performance.now();
    for (let i = 0; i < n; i++) {   // 一串：前面的粗、後面的細，速度一點點不同（拉成一條）
      const u = i / n, f = 1 - u * .16 + rnd(-.03, .03);
      fx.drops.push({ x: x0, y: y0, px: x0, py: y0, vx: vx * f, vy: vy0 * f, g, born: now + u * 110, r: (1.3 + 1.3 * sp.s) * (1 - u * .5), floorY: land, s: sp.s, T, t0: now + u * 110 });
    }
  }
  function fxTick(t) {
    fx.raf = 0;
    const sheet = document.getElementById('portrait-sheet');
    if (!sheet || sheet.hidden) { fx.a.fill(0); fx.drops = []; EJ = null; fx.g.clearRect(0, 0, fx.w, fx.h); return; }   // 關掉聊天就清掉
    const now = performance.now(), dt = fx.last ? Math.min(.05, (t - fx.last) / 1000) : 0; fx.last = t;
    // 完全勃起（翹到最高）才開始噴
    if (EJ && !EJ.t0 && cur >= .985 && shownQ === STEPS) { EJ.t0 = now; EJ.holdUntil = now + EJ.spurts[EJ.spurts.length - 1].at + 900; }
    if (EJ && EJ.t0) EJ.spurts.forEach((sp, j) => { if (!sp.fired && now - EJ.t0 >= sp.at) { sp.fired = true; if (sp.wet) spurt(sp, j); } });
    // 飛：拋物線，落到地上那條線就積成一小灘
    const live = [];
    for (const d of fx.drops) {
      if (now < d.born) { live.push(d); continue; }
      d.px = d.x; d.py = d.y; d.x += d.vx * dt; d.vy += d.g * dt; d.y += d.vy * dt;
      d.far = 1 - .55 * clamp01((now - d.t0) / 1000 / d.T);   // 越往前飛越遠、看起來越小
      if (d.vy > 0 && d.y >= d.floorY) { const rr = d.r * .75; puddle(d.x + rnd(-1, 1), d.floorY, rr * rnd(1.8, 2.8), Math.max(1, rr * .6)); continue; }
      live.push(d);
    }
    fx.drops = live;
    const busy = fx.drops.length || (EJ && (!EJ.t0 || EJ.spurts.some((sp) => !sp.fired)));
    if (busy) fx.doneAt = 0; else if (!fx.doneAt) fx.doneAt = now;
    const fade = fx.doneAt ? 1 - clamp01((now - fx.doneAt - 6000) / 3000) : 1;   // 最後一滴落地停 6 秒再淡掉
    // 畫：地上的小灘（乳白、下緣淡灰）＋飛在空中的小滴（帶一段拖尾）
    const img = fx.g.createImageData(fx.w, fx.h), px = img.data, A = fx.a, w = fx.w, air = new Uint8Array(w * fx.h);
    for (const d of fx.drops) {
      if (now < d.born) continue;
      for (let i = 0; i <= 4; i++) {
        const u = i / 4, x = d.px + (d.x - d.px) * u, y = d.py + (d.y - d.py) * u, rr = Math.max(.6, d.r * (d.far || 1) * (.55 + .45 * u));
        for (let yy = Math.floor(y - rr); yy <= y + rr; yy++) for (let xx = Math.floor(x - rr); xx <= x + rr; xx++) if (xx >= 0 && xx < w && yy >= 0 && yy < fx.h && Math.hypot(xx + .5 - x, yy + .5 - y) <= rr) air[yy * w + xx] = 1;
      }
    }
    const on = (i) => A[i] > 0 || air[i];
    for (let y = 0; y < fx.h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!on(i)) continue;
      const below = y + 1 < fx.h && on(i + w), above = y > 0 && on(i - w);
      const c = !below ? [196, 192, 202] : !above ? [255, 255, 252] : [244, 242, 236], j = i * 4;
      px[j] = c[0]; px[j + 1] = c[1]; px[j + 2] = c[2]; px[j + 3] = Math.round(235 * (air[i] ? 1 : fade));
    }
    fx.g.putImageData(img, 0, 0);
    if (fade <= 0) { A.fill(0); fx.doneAt = 0; EJ = null; return; }
    fx.raf = requestAnimationFrame(fxTick);
  }
  document.addEventListener('player-ejaculate', (ev) => {
    if (!ensureEl() || !want()) return;
    const cc = Math.max(0, Number(ev.detail && ev.detail.cc) || 0), n = cc <= 0 ? 4 : Math.min(6, 2 + Math.round(cc / 4));
    const at = [0, 420, 800, 1150, 1470, 1760], st = [1, .85, .7, .56, .44, .34];
    EJ = { t0: 0, holdUntil: performance.now() + 4000, spurts: Array.from({ length: n }, (_, i) => ({ at: at[i], s: st[i] * (cc <= 0 ? .4 : 1), wet: cc > 0, fired: false })) };   // t0：完全勃起那一刻才定
    poll();
    fxEnsure(); if (!fx.raf) { fx.last = 0; fx.raf = requestAnimationFrame(fxTick); }
  });
  function poll() { if (!ensureEl()) return; if (!raf && want()) { lastT = 0; raf = requestAnimationFrame(tick); } }
  if (globalThis.__POV_PENIS_HEADLESS) { Object.assign(globalThis.__POV_PENIS_HEADLESS, { render, shape, W, H }); return; }
  setInterval(poll, 250);
  window.PovPenis = { render, ejaculate: (cc = 14) => document.dispatchEvent(new CustomEvent('player-ejaculate', { detail: { cc } })) };   // 除錯：PovPenis.ejaculate()
})();
