/* 2026-11-19 聊天黑影專用（chat_shadow.js）：droom-chest-model 分支（58a7451b）的 room_doll_full.js——新的 3D 乳房
   （bustPost／bustCleave、perky／teardrop／heavy／木瓜重做、gap／splay／副乳／E 以上會垂／小罩杯起伏），外加 render 的 opts.cv／opts.deform。
   使用者：只換聊天黑影，接客偷看照舊用 room_doll_full.js。分支再改乳房時，這個檔要跟著同步。 */
/* 房間魅子剪影（v4 doll）：依 girl.look 程序化生成的半透明像素剪影。
   一個小 3D 人偶（圓錐／橢球 SDF），每個像素沿房間投影（64×32 等角菱形）做 ray march，
   所以站／走／坐、各方向都出自同一個模型，逐像素深度與家具同一套 (gy+z)/32。
   純計算、不碰 DOM：主執行緒、Web Worker（見 room_character.js）、node 測試共用。
   來源：mockups/tools/doll.py＋doll3.py（v3 罩杯曲線＋乳搖）＋make_v4（不透明度 80%）。 */
(function (root) {
  'use strict';
  function factory() {
    const W = 64, H_CANVAS = 140, ANCHOR = { x: 32, y: 126 };
    const BODY_RGB = [51, 45, 64], HAIR_RGB = [31, 24, 42], HAIR_HI_RGB = [78, 66, 98];
    const LINE_RGB = [30, 24, 40], MARK_RGB = [33, 27, 45];
    // 2026-10-13：乳房弧線（疊在身體前面時描一條淺色線，不然黑影疊黑影看不出胸型）
    const BUST_RGB = [134, 112, 152], BUST_DEPTH = 1.0;
    const AREOLA_RGB = [150, 100, 128], NIP_RGB = [205, 150, 175], AREOLA_R = { small: 1.15, medium: 1.75, large: 2.5, huge: 3.6 };
    const BODY_A = 204, HAIR_A = 220;
    // 2026-10-31：白邊 1px——手腳擋在身體（或另一隻腳）前面的邊緣標 EDGE_RGB，前端上成白色。
    // HAIR_BACK_A：頭髮圖層裡「可能被身體擋住」的像素（前端只畫在身體以外），一般頭髮仍是 HAIR_A。
    const EDGE_RGB = [240, 240, 240], EDGE_DEPTH = 2.5, HAIR_BACK_A = 214;
    const FAINT_RGB = [110, 75, 75];
    // 2026-11-05 使用者：眼睛要凹進去（身體平塗看不出凹）→ 眼窩挖進去的表面照深度上比較暗的身體色（前端照亮度上膚色：越深越暗）
    const SOCK_RGB = [[45, 39, 58], [40, 34, 52], [35, 29, 46]];   // 2026-11-03：若隱若現的淡線（背部中線），前端上成很淡的膚色線
    const CREASE_RGB = [90, 60, 60];
    const NAVEL_RGB = [70, 44, 52];   // 2026-11-26 肚臍（crease 4；聊天黑影肉色模式畫成深一階的肉色）   // 2026-10-31：鼠蹊部摺線（比一般線條深），前端上成深膚色
    const GIRTH = 1.1;
    const TRUNK_SM = 2.6, UB_SLOPE = .5;   // 2026-11-03 軀幹疊層沿高度的平滑量（越大腰背越順）
    const SHJ_DZ = 3.4;   // 2026-11-03 肩關節在肩線下多少（原 2.6；使用者：斜肩往下、脖子明顯 → 肩膀外側壓低）
    const CUP_R = { A: 1.0, B: 1.85, C: 2.85, D: 4.15, E: 5.0, F: 5.7, G: 6.2, H: 6.75, I: 7.2 };  // 2026-10-31：A≈只剩乳暈、B/C 收小；D～H 階梯拉開
    const CUP_BOUNCE = { A: .04, B: .18, C: .4, D: .8, E: 1.05, F: 1.25, G: 1.42, H: 1.58, I: 1.75 };
    const BASE = { frame: 1, sh: 1, chest: 1, waist: 1, hip: 1, butt: 1, thigh: 1, calf: 1, arm: 1, bust: 1,
      belly: 0, perk: 0, soft: 0, muscle: 0, bone: 0, leg: 0, head: 1, neck: 0 };
    const BUILDS = {
      '勻稱有致': { butt: 1.05, perk: 1 },   // pt34u 臀部翹
      '骨感清瘦': { sh: .98, chest: .9, waist: .84, hip: .84, butt: .66, thigh: .72, calf: .78, arm: .74, bust: .8, bone: 1 },
      '纖細苗條': { sh: .95, chest: .93, waist: .86, hip: .85, butt: .78, thigh: .76, calf: .78, arm: .86, bust: .95, leg: .008 },
      '嬌小玲瓏': { frame: .88, sh: .94, waist: .94, hip: .94, butt: .94, thigh: .92, calf: .9, arm: .92, bust: .95, head: 1.06, leg: -.012 },
      '微肉圓潤': { sh: 1.04, chest: 1.1, waist: 1.24, hip: 1.24, butt: 1.28, thigh: 1.4, calf: 1.26, arm: 1.26, bust: 1.12, belly: 1, soft: 1 },
      '結實緊緻': { sh: 1.05, chest: 1.0, waist: .94, hip: 1.03, butt: 1.1, thigh: 1.08, calf: 1.1, arm: 1.04, muscle: .55 },
      '運動健美': { sh: 1.13, chest: 1.06, waist: .98, hip: 1.0, butt: 1.1, thigh: 1.14, calf: 1.18, arm: 1.14, bust: .95, muscle: 1 },
      '軟肉感有腰': { chest: 1.04, waist: .95, hip: 1.16, butt: 1.22, thigh: 1.2, calf: 1.06, arm: 1.12, bust: 1.08, belly: .45, soft: .7 },
      '高挑纖長': { frame: .97, sh: .98, waist: .9, hip: .95, thigh: .9, calf: .9, arm: .9, leg: .035, neck: 1.2, head: .97 },
      '豐滿火辣': { sh: 1.04, chest: 1.08, waist: .98, hip: 1.2, butt: 1.28, thigh: 1.18, calf: 1.06, arm: 1.06, bust: 1.28, soft: .3 },
      '細腰寬臀': { sh: .97, chest: .98, waist: .8, hip: 1.24, butt: 1.24, thigh: 1.14, calf: 1.0, bust: 1.0 },
      '凹凸有致的沙漏身材': { sh: 1.06, chest: 1.05, waist: .78, hip: 1.18, butt: 1.2, thigh: 1.1, bust: 1.22 },
      '極端腰臀比的漫畫比例': { sh: 1.04, chest: 1.02, waist: .64, hip: 1.34, butt: 1.38, thigh: 1.22, calf: .98, bust: 1.38, leg: .02 },
    };
    const SPRING = { soft: [2.6, .16, 1.25], normal: [3.2, .24, 1.0], firm: [4.4, .4, .6] };
    const BUILD_SPRING = { '微肉圓潤': 'soft', '軟肉感有腰': 'soft', '豐滿火辣': 'soft', '極端腰臀比的漫畫比例': 'soft',
      '運動健美': 'firm', '結實緊緻': 'firm', '骨感清瘦': 'firm' };
    const HAIRS = ['short', 'bob', 'medium', 'long', 'waist', 'pony_hi', 'pony_lo', 'bun', 'buns', 'braid', 'twin'];
    const HAIR_MAP = {
      '俏麗短髮': 'short', '俐落短鮑伯': 'bob', '及肩微捲': 'medium', '鎖骨長度的內彎髮': 'medium',
      '中分長髮': 'long', '旁分無瀏海': 'long', '空氣瀏海長髮': 'long', '大波浪捲': 'long', '齊瀏海公主切': 'long',
      '兩側編辮的長髮': 'long', '妖媚側分長捲': 'long', '及腰長直髮': 'waist', '及腰大波浪': 'waist',
      '高馬尾': 'pony_hi', '低馬尾': 'pony_lo', '丸子頭': 'bun', '隨手綁起的亂丸子': 'bun', '雙丸子頭': 'buns',
      '一條麻花辮': 'braid', '雙馬尾': 'twin',
    };
    const WALK_FRAMES = 8, WALK_FPS = 14, WALK_CYCLE_S = WALK_FRAMES / WALK_FPS;
    const DEFAULT = { height_cm: 161, build: '勻稱有致', cup: 'D', hair: 'long', skirt: '' };

    // ------------------------------------------------------------ look → doll
    function hairStyle(text) {
      const s = String(text || '').trim();
      if (!s) return DEFAULT.hair;
      if (HAIR_MAP[s]) return HAIR_MAP[s];
      if (HAIRS.includes(s)) return s;
      if (s.includes('雙馬尾')) return 'twin';
      if (s.includes('馬尾')) return s.includes('低') ? 'pony_lo' : 'pony_hi';
      if (s.includes('雙丸子')) return 'buns';
      if (s.includes('丸子') || s.includes('盤髮')) return 'bun';
      if (s.includes('辮') && !s.includes('長髮')) return 'braid';
      if (s.includes('鮑伯')) return 'bob';
      if (s.includes('腰')) return 'waist';
      if (s.includes('短')) return 'short';
      if (s.includes('肩') || s.includes('鎖骨')) return 'medium';
      return 'long';
    }
    function skirtOf(outfit) {
      const s = String(outfit || '');
      if (!s) return '';
      if (/長裙|森林系|名媛|哥德|古著/.test(s)) return 'long';
      if (/裙|洋裝|JK|制服|旗袍/i.test(s)) return 'short';
      return '';
    }
    /** look：girl.look；opts.outfit：身上那套（wornOutfit）；opts.undressStage：0~3，≥2 沒有裙子。 */
    function lookToDoll(look, opts = {}) {
      const L = look && typeof look === 'object' ? look : null;
      const hc = Number(L?.height_cm);
      const build = L && BUILDS[String(L.build || '').trim()] ? String(L.build).trim() : DEFAULT.build;
      const letter = String(L?.cup || '').trim().charAt(0).toUpperCase();
      const stage = Number(opts.undressStage) || 0;
      const belly = Math.round(clamp(Number(opts.belly) || 0, 0, 1) * 5) / 5;   // 懷孕肚子 0～1（5 段，快取用）
      const out = {
        height_cm: Number.isFinite(hc) && hc > 0 ? Math.max(140, Math.min(185, hc)) : DEFAULT.height_cm,
        build,
        cup: CUP_R[letter] ? letter : (L ? 'D' : DEFAULT.cup),
        hair: L ? hairStyle(L.hair) : DEFAULT.hair,
        skirt: stage >= 2 ? '' : skirtOf(opts.outfit),
      };
      if (belly > 0) out.belly = belly;
      return out;
    }
    function dollKey(d) { return [d.height_cm, d.build, d.cup, d.hair, d.skirt || '-'].concat(d.belly ? [d.belly] : []).join('|'); }
    function bparams(name) { return Object.assign({}, BASE, BUILDS[name] || {}); }

    // ------------------------------------------------------------ SDF primitives
    const hypot3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
    const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
    function makeShape() {
      const prims = [];
      // xf：整組零件的剛體變換（world = R·local + t），躺／趴／側睡用；floor：把地板以下切掉。
      const sh = { prims, off: [0, 0, 0], xf: null, floor: false };
      const push = (p) => { p.off = sh.off.slice(); p.xf = sh.xf; p.floor = sh.floor; p.bust = !!(sh.bust || sh.buttEdge); p.nip = sh.nip || 0; p.cloth = sh.cloth || 0; p.flat = !!sh.flat; p.limb = sh.limb || 0; p.bside = sh.bside || 0; p.carve = sh.carve || 0; p.crease = sh.crease || 0; p.part = sh.bust || sh.nip ? 'breast' : sh.cloth ? 'over' : (sh.part || 'torso'); prims.push(p); };   // 2026-11-01 部位：head／chest／waist／hips／torso／breast／armL／armR／legs（拆圖層用；2026-11-03 軀幹再拆三塊；衣服／下身／臉部標記等 cloth 零件＝over）
      sh.ell = (mat, c, r, clip) => push({ k: 0, mat, c, r, clip: clip || null,
        bc: c, br: Math.max(r[0], r[1], r[2]) });
      sh.cone = (mat, a, b, ra, rb, clip) => {
        const ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const L2 = ba[0] * ba[0] + ba[1] * ba[1] + ba[2] * ba[2] || 1e-6;
        push({ k: 1, mat, a, ba, L2, ra, rb, clip: clip || null,
          bc: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], br: Math.sqrt(L2) / 2 + Math.max(ra, rb) });
      };
      // 2026-10-15：側臉輪廓——(y,z) 多邊形沿 x 擠出 ±hw、邊角圓 rr（偷看的側臉用，照使用者手稿）
      sh.prism = (mat, poly, hw, rr = .6) => {
        let cy = 0, cz = 0; for (const q of poly) { cy += q[0] / poly.length; cz += q[1] / poly.length; }
        let br = 0; for (const q of poly) br = Math.max(br, Math.hypot(q[0] - cy, q[1] - cz));
        push({ k: 3, mat, poly, hw, rr, clip: null, bc: [0, cy, cz], br: Math.hypot(br, hw) + rr });
      };
      // 2026-11-01：臉零件＝側面多邊形（y 往前, z 往上）與正面多邊形（x, z）的交集，邊角圓 rr
      sh.face = (mat, prof, front, top, rr = .4) => {
        let cy = 0, cz = 0; for (const q of prof) { cy += q[0] / prof.length; cz += q[1] / prof.length; }
        let br = 0; for (const q of prof) br = Math.max(br, Math.hypot(q[0] - cy, q[1] - cz)); for (const q of front) br = Math.max(br, Math.abs(q[0]));
        push({ k: 4, mat, prof, front, top, rr, clip: null, bc: [0, cy, cz], br: br * 1.5 + rr });
      };
      sh.loft = (mat, rows, rr = .25, flat = null) => {   // rows：[z, 半寬, 前緣 y, 後緣 y]，z 由上往下；flat＝{n, z0, z1}：z0～z1 之間前半圈改超橢圓（指數 n，前面比較平）
        let br = 0; const cz = (rows[0][0] + rows[rows.length - 1][0]) / 2, cy = (rows[0][2] + rows[0][3]) / 2;
        for (const [z, w, yf, yb] of rows) br = Math.max(br, Math.hypot(w, Math.max(Math.abs(yf - cy), Math.abs(yb - cy)), z - cz));
        push({ k: 5, mat, rows, rr, sup: flat, clip: null, bc: [0, cy, cz], br: br + rr + .5 });
      };
      sh.chain = (mat, pts, radii) => { for (let i = 0; i < pts.length - 1; i++) sh.cone(mat, pts[i], pts[i + 1], radii[i], radii[i + 1]); };
      sh.capped = (mat, c, h, rBottom, rTop, ysq, ycen) => {
        const rr = Math.max(rBottom, rTop) * Math.max(1, ysq);
        push({ k: 2, mat, c, h, rB: rBottom, rT: rTop, ysq, ycen, clip: null,
          k2x: rTop - rBottom, k2y: 2 * h, k2d: (rTop - rBottom) ** 2 + 4 * h * h,
          bc: [c[0], c[1] + ycen, c[2]], br: Math.sqrt(rr * rr + h * h) + 1 });
      };
      return sh;
    }
    // 2D 多邊形有號距離（裡面負）
    function poly2(v, u, w) {
      const N = v.length; let dd = (u - v[0][0]) ** 2 + (w - v[0][1]) ** 2, sg = 1;
      for (let a = 0, b = N - 1; a < N; b = a++) {
        const eu = v[b][0] - v[a][0], ew = v[b][1] - v[a][1], pu = u - v[a][0], pw = w - v[a][1];
        const t = clamp((pu * eu + pw * ew) / (eu * eu + ew * ew || 1e-9), 0, 1), bu = pu - eu * t, bw = pw - ew * t;
        dd = Math.min(dd, bu * bu + bw * bw);
        const c1 = w >= v[a][1], c2 = w < v[b][1], c3 = eu * pw > ew * pu;
        if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) sg = -sg;
      }
      return sg * Math.sqrt(dd);
    }
    function primDist(p, x, y, z) {
      const fz = z;
      if (p.xf) {
        const R = p.xf.R, t = p.xf.t, dx = x - t[0], dy = y - t[1], dz = z - t[2];
        x = R[0] * dx + R[3] * dy + R[6] * dz; y = R[1] * dx + R[4] * dy + R[7] * dz; z = R[2] * dx + R[5] * dy + R[8] * dz;
      }
      x -= p.off[0]; y -= p.off[1]; z -= p.off[2];
      // 2026-11-07 揉乳房：這顆乳房的零件先反推回揉之前的位置（越靠前面的肉被拉得越多，根部不動），再算距離；掐＝手指壓下去的凹痕
      const kw = p.kw;
      if (kw) {
        const w = kneadW(kw, x, y, z);
        x -= kw.o[0] * w; y -= kw.o[1] * w; z -= kw.o[2] * w;
        // 2026-11-22 上胸波浪（chat_shadow：穿胸罩／比基尼的大奶晃的時候，罩杯上面露出來的那段肉慢半拍晃一下）：只動上半段（根部 0 → 上胸中間最多 → 罩杯那段 0）
        if (kw.wv) { const g = waveW(kw, x, y, z); x -= kw.wv[0] * g; y -= kw.wv[1] * g; z -= kw.wv[2] * g; }
      }
      let d = primDistRaw(p, x, y, z, fz);
      if (kw) {
        if (kw.pinch > 0) for (const f of kw.fingers) { const dd = (x - f[0]) ** 2 + (y - f[1]) ** 2 + (z - f[2]) ** 2; d += kw.pinch * f[3] * Math.exp(-dd / f[4]); }
        d *= .8;   // 變形後距離不再精確，步子走小一點免得穿過去
      }
      return d;
    }
    // 平滑乳房：靠中線（乳溝）接得比較緊，兩顆內側才有摺痕、不會被胸口填成一團（使用者參考圖）
    function smKx(SM, X) { const u = Math.max(0, Math.min(1, (Math.abs(X) - SM.r * .25) / (SM.r * .9))); return .3 + .7 * u * u * (3 - 2 * u); }
    function smin(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; }
    // 揉乳房的權重：從根部（0）沿著根部→乳頭方向到乳頭（1），平滑往上
    function kneadW(kw, x, y, z) {
      const t = ((x - kw.root[0]) * kw.f[0] + (y - kw.root[1]) * kw.f[1] + (z - kw.root[2]) * kw.f[2]) / kw.L;
      const u = t <= 0 ? 0 : t >= 1 ? 1 : t;
      return u * u * (3 - 2 * u);
    }
    function waveW(kw, x, y, z) {
      const t = ((x - kw.root[0]) * kw.f[0] + (y - kw.root[1]) * kw.f[1] + (z - kw.root[2]) * kw.f[2]) / kw.L, u = t / (kw.wl || .55);   // wl：波浪那段多長（chat_shadow 給到罩杯上緣為止）
      return u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u);
    }
    function primDistRaw(p, x, y, z, fz) {
      let d;
      if (p.k === 0) {
        const c = p.c, r = p.r, dx = x - c[0], dy = y - c[1], dz = z - c[2];
        const k0 = hypot3(dx / r[0], dy / r[1], dz / r[2]);
        const k1 = hypot3(dx / (r[0] * r[0]), dy / (r[1] * r[1]), dz / (r[2] * r[2]));
        d = k0 * (k0 - 1) / Math.max(k1, 1e-6);
      } else if (p.k === 1) {
        const a = p.a, ba = p.ba, px = x - a[0], py = y - a[1], pz = z - a[2];
        const t = clamp((px * ba[0] + py * ba[1] + pz * ba[2]) / p.L2, 0, 1);
        d = hypot3(px - ba[0] * t, py - ba[1] * t, pz - ba[2] * t) - (p.ra + (p.rb - p.ra) * t);
      } else if (p.k === 5) {   // 2026-11-01 疊層：每個高度一個水平橢圓切面（前後半徑可不同），上下線性內插；下巴收成一點 → 斜看也是倒三角
        const R = p.rows, N = R.length, zt = R[0][0], zb = R[N - 1][0], zz = clamp(z, zb, zt);
        let i = 0; while (i < N - 2 && zz < R[i + 1][0]) i++;
        const a = R[i], b = R[i + 1], t = (a[0] - zz) / (a[0] - b[0] || 1e-9), L = j => a[j] + (b[j] - a[j]) * t;
        const w = Math.max(.05, L(1)), yf = L(2), yb = L(3), yw = yb + .42 * (yf - yb), bb = Math.max(.05, y > yw ? yf - yw : yw - yb);
        let nrm = Math.hypot(x / w, (y - yw) / bb);
        if (p.sup && y > yw) {   // 2026-11-05 前半圈超橢圓：臉前面是寬而平的面（兩眼都在上面），到外眼角後面才轉彎；z0（下）～z1（上）之間漸變
          const F = p.sup, s0 = clamp((zz - F.z0) / (F.z1 - F.z0), 0, 1), n = 2 + (F.n - 2) * s0 * s0 * (3 - 2 * s0);
          if (n > 2.01) nrm = Math.pow(Math.pow(Math.abs(x / w), n) + Math.pow(Math.abs((y - yw) / bb), n), 1 / n);
        }
        const dxy = (nrm - 1) * Math.min(w, bb) * .9, dz = Math.max(z - zt, zb - z);
        d = (dz > 0 ? Math.hypot(Math.max(dxy, 0), dz) : Math.max(dxy, dz)) - p.rr;
      } else if (p.k === 4) {   // 2026-11-01 臉：側面輪廓（y,z）∩ 正面輪廓（x,z），圓角 rr
        const [ea, eb, ec] = p.top, de = (Math.hypot(x / ea, (y - ec) / eb) - 1) * Math.min(ea, eb);   // 由上往下看：橢圓（臉的水平切面是圓弧，不是方的）
        d = Math.max(poly2(p.prof, y, z), poly2(p.front, x, z), de) - p.rr;
      } else if (p.k === 3) {
        const v = p.poly, N = v.length;
        let dd = (y - v[0][0]) ** 2 + (z - v[0][1]) ** 2, sg = 1;
        for (let a = 0, b = N - 1; a < N; b = a++) {
          const ey = v[b][0] - v[a][0], ez = v[b][1] - v[a][1], wy = y - v[a][0], wz = z - v[a][1];
          const t = clamp((wy * ey + wz * ez) / (ey * ey + ez * ez || 1e-9), 0, 1), by = wy - ey * t, bz = wz - ez * t;
          dd = Math.min(dd, by * by + bz * bz);
          const c1 = z >= v[a][1], c2 = z < v[b][1], c3 = ey * wz > ez * wy;
          if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) sg = -sg;
        }
        const d2 = sg * Math.sqrt(dd), dx = Math.abs(x) - p.hw;
        d = Math.hypot(Math.max(d2, 0), Math.max(dx, 0)) + Math.min(Math.max(d2, dx), 0) - p.rr;
      } else {
        const c = p.c, yy = (y - c[1] - p.ycen) / p.ysq;
        const qx = Math.sqrt((x - c[0]) ** 2 + yy * yy), qy = z - c[2];
        const cax = qx - Math.min(qx, qy < 0 ? p.rB : p.rT), cay = Math.abs(qy) - p.h;
        const tt = clamp(((p.rT - qx) * p.k2x + (p.h - qy) * p.k2y) / p.k2d, 0, 1);
        const cbx = qx - p.rT + p.k2x * tt, cby = qy - p.h + p.k2y * tt;
        const s = (cbx < 0 && cay < 0) ? -1 : 1;
        d = s * Math.sqrt(Math.min(cax * cax + cay * cay, cbx * cbx + cby * cby));
      }
      const cl = p.clip;
      if (cl) {
        let c = -Math.max(cl.y0 + 1 - y, z - (cl.zc + cl.bang));
        if (cl.bottom !== null) c = Math.max(c, cl.bottom - z);
        if (cl.cut !== null) c = Math.max(c, cl.cut - z);
        if (c > d) d = c;
      }
      if (p.pl) { const n = p.pl.n, c = p.pl.o - (x * n[0] + y * n[1] + z * n[2]); if (c > d) d = c; }   // 2026-10-30 pt24u：平面切（巨大乳暈殼）
      if (p.floor && -fz > d) d = -fz;
      return d;
    }
    // rigid transforms {R(row-major 3×3), t}
    function rotX(deg) { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; }
    function rotZ(deg) { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; }
    function rotY(deg) { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; }
    function mulR(A, B) {
      const o = new Array(9);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
      return o;
    }
    const mulV = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
    function compose(A, B) { const bt = mulV(A.R, B.t); return { R: mulR(A.R, B.R), t: [bt[0] + A.t[0], bt[1] + A.t[1], bt[2] + A.t[2]] }; }
    function about(R, pivot) { const rp = mulV(R, pivot); return { R, t: [pivot[0] - rp[0], pivot[1] - rp[1], pivot[2] - rp[2]] }; }
    /** 兩節骨 IK：從 A 到 B，長度 l1／l2，膝／肘往 pole 方向彎。 */
    function ik(A, B, l1, l2, pole) {
      const D = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], d = hypot3(D[0], D[1], D[2]) || 1e-6, u = D.map(v => v / d);
      if (d >= l1 + l2 - 1e-3) return A.map((a, i) => a + u[i] * d * l1 / (l1 + l2));
      const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
      const pu = pole[0] * u[0] + pole[1] * u[1] + pole[2] * u[2];
      let v = [pole[0] - pu * u[0], pole[1] - pu * u[1], pole[2] - pu * u[2]];
      const n = hypot3(v[0], v[1], v[2]) || 1; v = v.map(x => x / n);
      return A.map((x, i) => x + a * u[i] + h * v[i]);
    }
    // 2026-11-05 sock＝true：眼窩挖洞（carve＝2）當成挖掉（身體 − 洞），不是實心。眼睛標記用：原本把洞當實心，標記浮在眼窩前面 1 多單位，
    //   正面看不出來、45 度時遠眼浮在空中、貼在鼻樑旁（使用者：側面眼睛應該被山根擋住，不是印上去）。其他東西（眼罩布等）照舊。
    // 2026-11-07 揉乳房（droom 揉乳房視窗）：doll.knead＝{ side: ±1（哪一顆）, o: [左右, 前後, 上下]（乳頭被拉到哪，單位＝乳房半徑 r）, pinch: 0～1（手指掐進去）}
    //   這一顆的零件（kn0 之後）標上 kw：越靠乳頭被拉得越多、根部不動；掐＝乳頭周圍 5 個指尖（上外側 4 指＋下內側拇指）各壓一個凹痕。
    //   sh.knead 回傳拉過之後的乳頭／指尖位置（畫黑手用）。
    function kneadTag(sh, kn, s, root, r, kn0, ks0, front0) {
      const st = sh.areolaStamps || [], nip = st.length > ks0 ? st[st.length - 1].q : front0;
      const fv = [nip[0] - root[0], nip[1] - root[1], nip[2] - root[2]], L = Math.hypot(...fv) || 1;
      const o = (kn.o || [0, 0, 0]).map(v => v * r), pinch = Math.max(0, Math.min(1, kn.pinch || 0));
      // 2026-11-07 第 3 版（使用者：要像人的手掌）：手是真人大小（不跟罩杯放大；1 單位≈1.46 公分：手寬 8 公分≈5.5、手指 7 公分≈4.8、手掌 10 公分≈6.8），
      //   從右上方伸過來：手背蓋在乳房上外側，4 指併攏斜斜往內下（乳溝那側）壓下去，指尖掐進肉；拇指在下外側托著。
      const surfY = (x, z) => { for (let k = 0; k < 200; k++) { const y = nip[1] + 3 - k * .08; if (bodyDist(sh, x, y, z) < 0) return y; } return nip[1] - r * .5; };
      const U = [-.5 * s, -.866], V = [.866 * s, -.5];   // U＝手指方向（x, z）：往內下；V＝橫向（食指 → 小指）
      const tc = [nip[0] - s * (.35 * r + .6), nip[2] - .1 * r];   // 4 根指尖的中心：乳頭內側一點
      const SP = 1.35, FL = [3.8, 4.6, 4.9, 4.4], FR = .7;   // 指距、小指～食指長（i＝0 在上內側＝小指，i＝3 靠拇指＝食指）、指尖半徑
      const fingers = [], hand = { tips: [], knuck: [] };
      for (let i = 0; i < 4; i++) {
        const off = (i - 1.5) * SP, ext = [-.4, .2, .45, 0][i];   // 中指最前、小指最後
        const tx = tc[0] + V[0] * off + U[0] * ext, tz = tc[1] + V[1] * off + U[1] * ext;
        const kx = tx - U[0] * FL[i], kz = tz - U[1] * FL[i];
        fingers.push([tx, surfY(tx, tz) - .15, tz, .45 + .08 * r, FR * FR * 1.4, 0]);
        hand.tips.push([tx, 0, tz]); hand.knuck.push([kx, 0, kz]);
      }
      const th = [nip[0] + s * (.35 * r + .4), nip[2] - .72 * r - .2];   // 拇指尖：乳房下外側
      fingers.push([th[0], surfY(th[0], th[1]) - .15, th[1], .5 + .08 * r, FR * FR * 1.8, 1]);
      const kc = hand.knuck.reduce((a, q) => [a[0] + q[0] / 4, a[1] + q[2] / 4], [0, 0]);
      hand.wrist = [kc[0] - U[0] * 6.8, 0, kc[1] - U[1] * 6.8];
      const kI = hand.knuck[3];   // 拇指根：食指指根往手腕退 2.8、再往拇指那側 1.4（不要從手腕長出來）
      hand.thumbBase = [kI[0] - U[0] * 2.8 + V[0] * 1.4, 0, kI[2] - U[1] * 2.8 + V[1] * 1.4];
      hand.thumbTip = [th[0], 0, th[1]];
      for (const k of ['tips', 'knuck']) hand[k] = hand[k].map(q => [q[0], nip[1] + 1, q[2]]);
      for (const k of ['wrist', 'thumbBase', 'thumbTip']) hand[k] = [hand[k][0], nip[1] + 1, hand[k][2]];
      const kw = { root, f: fv.map(v => v / L), L, o, pinch, fingers };
      const grow = Math.hypot(...o) + pinch * r * .4 + .5;
      for (let i = kn0; i < sh.prims.length; i++) { const p = sh.prims[i]; p.kw = kw; p.br += grow; }
      const warp = (q) => { const w = kneadW(kw, q[0], q[1], q[2]); return [q[0] + o[0] * w, q[1] + o[1] * w, q[2] + o[2] * w]; };
      for (let j = ks0; j < st.length; j++) { st[j].q = warp(st[j].q); st[j].kn = true; }
      // 整隻手跟著指尖被拉到的位置平移（手抓著肉一起走）
      const tw = warp(fingers[1]), sh0 = [tw[0] - fingers[1][0], tw[1] - fingers[1][1], tw[2] - fingers[1][2]];
      const mv = (q) => [q[0] + sh0[0], q[1] + sh0[1], q[2] + sh0[2]];
      sh.knead = { side: s, r, nip: warp(nip), root, fingers: fingers.map(f => ({ q: warp(f), thumb: f[5] })),
        hand: { tips: fingers.slice(0, 4).map(f => warp(f)), knuck: hand.knuck.map(mv), wrist: mv(hand.wrist), thumbBase: mv(hand.thumbBase), thumbTip: warp(fingers[4]), fingerR: FR } };
    }
    function bodyDist(sh, x, y, z, sock = false) {
      let best = 1e3, hole = 1e3;
      for (const p of sh.prims) if (p.mat === 0 && !(sh.surfSkipBust && p.part === 'breast')) { const d = primDist(p, x, y, z); if (sock && p.carve === 2) { if (d < hole) hole = d; } else if (d < best) best = d; }
      return sock ? Math.max(best, -hole) : best;
    }
    const BODY = 0, HAIR = 1, MARK = 2;

    // ------------------------------------------------------------ skeleton
    const dollH = (d) => 110 + (d.height_cm - 161) * 0.85;
    function proportions(doll) {
      const H = dollH(doll), b = bparams(doll.build);
      const head_h = (17.6 + (H - 110) * 0.07) * b.head;
      const head_top = H - 1.2, zc = head_top - head_h / 2, chin = head_top - head_h;
      const S = chin - 4.6 - b.neck;
      const C = H * (0.468 + (H - 110) * 0.0011 + b.leg);
      return { H, b, head_h, zc, chin, S, C, T: S - C, knee: C * 0.6, hipz: C + 3.4, ankle: 3.3 };
    }
    const F = (b, k) => b[k] * b.frame;
    let FOOT_HD = false, TIPTOE = 0, ARM_K = 1, HEEL = 0;   // HEEL：高跟鞋跟高（人偶單位，2026-11-25 使用者；站著的姿勢才有）   // pt39u：赤腳走路微墊腳（腳跟抬高量）   // pt38u：build 時 opts.scale≥2 才開
    /** 2026-11-19 大腿模組（坐姿用；使用者參考圖「横座り」）：大腿從根部扭轉——給大腿「正面」朝哪（front），
     *  根部外鼓、股四頭肌、膝蓋骨、小腿肚都照這個方向放（不像 legRaw 假設站著、外側固定是 ±x）。膝關節跟著斜。
     *  side：−1 右腿／＋1 左腿；toe：腳尖方向。坐在地上時 sh.floor 會把貼地那面切平（大腿躺地被壓扁）。 */
    function sitLeg(sh, P, side, hip, knee, ankle, toe, front) {
      (sh._legs = sh._legs || []).push([hip, knee, ankle, side, sh.off]);   // 2026-11-21 褲子、裙子跟著腿走
      const b = P.b, wT = F(b, 'thigh'), wC = F(b, 'calf'), fr = b.frame, pl = sh.part; sh.limb = 1; sh.part = 'legs';
      const sub = (a, c) => [a[0] - c[0], a[1] - c[1], a[2] - c[2]], add = (a, c, k = 1) => [a[0] + c[0] * k, a[1] + c[1] * k, a[2] + c[2] * k];
      const dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2], nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
      const cross = (a, c) => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
      const Lt = Math.hypot(...sub(knee, hip)), d = nrm(sub(knee, hip));
      const f = nrm(sub(front, add([0, 0, 0], d, dot(front, d))));      // 大腿正面（跟大腿軸垂直）
      let o = nrm(cross(f, d)); if (o[0] * side < 0) o = o.map(v => -v);   // 外側
      const at = (u) => add(hip, d, Lt * u);
      const knee_r = b.bone ? 2.55 : 2.75 * Math.min(wT, 1.08) * fr ** .3, mid = at(.4);
      sh.cone(BODY, hip, mid, 4.7 * wT, 4.15 * wT);
      sh.cone(BODY, mid, knee, 4.15 * wT, knee_r);
      sh.cone(BODY, add(at(.08), o, 1.25 * wT), add(at(.42), o, .55 * wT), 4.45 * wT, 3.7 * wT);   // 大腿根部往外鼓（跟著扭轉的外側）
      sh.ell(BODY, add(at(.55), f, 1.1 * wT), [3.4 * wT, 3.4 * wT, 3.4 * wT]);                        // 股四頭肌：正面（朝內）
      // 膝蓋：膝蓋骨在正面、關節兩側的鼓包沿著斜的關節軸
      const s2 = nrm(sub(ankle, knee)), axis = nrm(cross(d, s2));
      sh.ell(BODY, add(knee, f, 1.3 * fr ** .3), [1.7, 1.7, 1.7]);
      sh.ell(BODY, add(knee, axis, 1.35 * fr ** .3), [1.45, 1.45, 1.5]);
      sh.ell(BODY, add(knee, axis, -1.35 * fr ** .3), [1.45, 1.45, 1.5]);
      // 小腿：小腿肚在背面（折起來的那一側，朝大腿）
      const Ls = Math.hypot(...sub(ankle, knee)), toThigh = sub(hip, knee), back = nrm(sub(toThigh, s2.map(v => v * dot(toThigh, s2))));
      const calf_r = 3.05 * wC * (1 + .08 * b.muscle), cpos = add(add(knee, s2, Ls * .26), back, .8);
      sh.cone(BODY, knee, cpos, knee_r * .95, calf_r);
      sh.cone(BODY, cpos, ankle, calf_r, 1.55 * Math.min(wC, 1.1) * fr ** .5);
      // 腳：腳跟＋腳掌（聊天黑影的大小不用畫腳趾）
      const t = nrm(toe), fl = 6.4 * fr ** .7 * 1.2;
      sh.ell(BODY, add(ankle, t, -.8), [1.6 * fr ** .5, 1.6 * fr ** .5, 1.5 * fr ** .5]);
      sh.cone(BODY, add(ankle, t, -.6), add(ankle, t, fl), 2.0 * fr ** .5, 1.3 * fr ** .5);
      sh.limb = 0; sh.part = pl;
    }
    function legRaw(sh, P, side, hip, knee, ankle, toe) {
      const b = P.b, wT = F(b, 'thigh'), wC = F(b, 'calf'), fr = b.frame;
      const [hx, hy, hz] = hip, [kx, ky, kz] = knee, [ax, ay, az] = ankle;
      const knee_r = b.bone ? 2.55 : 2.75 * Math.min(wT, 1.08) * fr ** .3;
      // Rounded muscle bellies taper into the joints, rather than two straight
      // cones plus a separate triangular bulge at the outer thigh.
      const contour = (a, c, stops, lateral, back) => {
        const points = stops.map(([t, r]) => [
          [a[0] + (c[0] - a[0]) * t + side * lateral * Math.sin(Math.PI * t),
           a[1] + (c[1] - a[1]) * t - back * Math.sin(Math.PI * t),
           a[2] + (c[2] - a[2]) * t], r]);
        for (let i = 1; i < points.length; i++) sh.cone(BODY, points[i - 1][0], points[i][0], points[i - 1][1], points[i][1]);
      };
      contour(hip, knee, [[0,4.7*wT],[.16,4.85*wT],[.35,4.55*wT],[.55,3.85*wT],[.76,3.12*wT],[1,knee_r]], .48*wT, .18);
      if (b.muscle) sh.ell(BODY, [hx + (kx - hx) * .62 + side * .9, hy + (ky - hy) * .62 + 1.0, hz + (kz - hz) * .62], [2.9 * wT, 3.0 * wT, 5.5]);
      const calf_r = 3.05 * wC * (1 + .08 * b.muscle);
      {   // 2026-10-31：膝蓋兩側鼓包高低不同（參考圖 Good 3）——內側（往中線）低、外側高
        const dl = Math.hypot(ax - kx, ay - ky, az - kz) || 1, d = [(ax - kx) / dl, (ay - ky) / dl, (az - kz) / dl];
        // 2026-11-28 腿改成收細的連續輪廓後，鼓包往內收（原本內側伸到軸心外 2.9、膝蓋半徑 2.75 → 凸出一兩格，膝蓋內側一撇、外側一個階梯）
        sh.ell(BODY, [kx - side * 1.05 * fr ** .3 + d[0] * 1.1, ky + d[1] * 1.1 + .2, kz + d[2] * 1.1], [1.5, 1.6, 1.7]);
        sh.ell(BODY, [kx + side * 1.15 * fr ** .3 - d[0] * .5, ky - d[1] * .5, kz - d[2] * .5], [1.3, 1.5, 1.6]);
      }
      contour(knee, ankle, [[0,knee_r*.95],[.18,calf_r*.97],[.32,calf_r],[.5,calf_r*.84],[.73,calf_r*.61],[1,1.55*Math.min(wC,1.1)*fr**.5]], .30, .75);
      const [tx, ty, tz] = toe, fl = 6.4 * fr ** .7;   // pt34u 腳掌加大
      if (HEEL > 0) return heelFoot(sh, P, side, ankle, toe);
      if (!FOOT_HD) { sh.cone(BODY, [ax - tx * .8, ay - .6 - ty * .8, az - 1.6], [ax + tx * fl, ay + ty * fl, Math.max(1.1, az - 2.4 + tz * fl)], 2.1 * fr ** .5, 1.5); return; }
      // 2026-10-30 pt38u：2× 才畫細腳——腳跟、足弓、蹠骨球、五根腳趾、內外踝骨
      // pt39u：2× 腳掌再加大（長 ×1.3、粗 ×1.2）；走路赤腳時腳跟微抬、前掌著地
      const q = fr ** .5 * 1.2, fl2 = fl * 1.3, heel = [ax - tx * 1.0, ay - .6 - ty * 1.0, az - 1.6 + TIPTOE];
      const tip = [ax + tx * fl2, ay + ty * fl2, Math.max(1.1, az - 2.4 + tz * fl2)];
      const at = (u, dz = 0) => [heel[0] + (tip[0] - heel[0]) * u, heel[1] + (tip[1] - heel[1]) * u, heel[2] + (tip[2] - heel[2]) * u + dz];
      let lx = ty, ly = -tx; const ln = Math.hypot(lx, ly); if (ln < .2) { lx = 1; ly = 0; } else { lx /= ln; ly /= ln; }
      if (lx * -side < 0) { lx = -lx; ly = -ly; }   // l＝往身體中線（內側）
      const L = (p, k, dz = 0) => [p[0] + lx * k, p[1] + ly * k, p[2] + dz];
      sh.ell(BODY, heel, [1.45 * q, 1.45 * q, 1.35 * q]);                                  // 腳跟
      sh.cone(BODY, heel, L(at(.45, 1.0), .5), 1.3 * q, 1.0 * q);                           // 足弓（內側抬高、底下留縫）
      sh.cone(BODY, L(at(.25, .3), -.9), L(at(.7, .05), -.9), 1.0 * q, 1.0 * q);           // 外側足緣（貼地）
      sh.cone(BODY, L(at(.3, 1.3), 0), at(.7, .2), 1.15 * q, 1.2 * q);                       // 腳背→蹠骨
      sh.cone(BODY, L(at(.7), .7), L(at(.7), -1.0), 1.0 * q, .9 * q);                         // 蹠骨球（橫寬）
      const toes = [[.95, 1.0, .62], [.4, .9, .48], [-.15, .82, .44], [-.65, .74, .4], [-1.1, .64, .36]];
      for (const [o, len, r] of toes) {
        const b0 = L(at(.72), o * 1.2), e = L(at(.72 + .3 * len), o * 1.45, -.15);
        sh.cone(BODY, b0, e, r * q, r * .85 * q);
      }
      for (let i = 0; i < 4; i++) {                                                           // 趾縫線
        const o = (toes[i][0] + toes[i + 1][0]) / 2, rr = (toes[i][2] + toes[i + 1][2]) / 2 * q;
        sh.cone(MARK, L(at(.76, rr * .9), o * 1.25), L(at(.72 + .3 * toes[i + 1][1], rr * .8), o * 1.45, -.15), .2, .2);
      }
      sh.ell(BODY, L(ankle, 1.25 * q, .4), [.85, .85, .9]);                                    // 內踝（較高）
      sh.ell(BODY, L(ankle, -1.3 * q, -.2), [.85, .85, .9]);                                   // 外踝（較低）
      sh.cone(BODY, [ax - tx * 1.0, ay - ty * 1.0 - .4, az + 3.5], [heel[0], heel[1], heel[2] + 1.0], .8 * q, 1.0 * q);   // 阿基里斯腱
    }
    /** 2026-11-25 使用者：魅魔都穿高跟鞋。第二版（使用者：第一版沒做好，去學一下）——照時裝畫的畫法：
     *  ① 腳＝腳跟圓＋足弓＋前掌三角，腳底是一條「腳跟→高足弓→前掌」的弧（不是直的楔形）；② 腳背是一條從腳踝斜下到腳趾的長線，
     *  包鞋只包腳趾和腳底邊，腳背露出來（正面看主要看到的就是這條斜的腳背）；③ 站姿腳尖往外開（idle 裡改方向），細跟才從側面露出來；
     *  ④ 腳小、腳踝細。鞋：cloth 8（聊天黑影畫成不透明黑）。整個人在 build 裡已經墊高 HEEL，這裡腳踝本來就在 3.3＋HEEL。 */
    function heelFoot(sh, P, side, ankle, toe) {
      const fr = P.b.frame, q = fr ** .5 * (FOOT_HD ? 1.25 : 1.05);
      const [ax, ay, az] = ankle;
      let ux = toe[0], uy = toe[1]; const un = Math.hypot(ux, uy) || 1; ux /= un; uy /= un;
      const U = (p, k, dz = 0) => [p[0] + ux * k, p[1] + uy * k, p[2] + dz];
      const lerp = (p, r, t) => [p[0] + (r[0] - p[0]) * t, p[1] + (r[1] - p[1]) * t, p[2] + (r[2] - p[2]) * t];
      const heel = U(ankle, -.9, -1.7);                                                   // 腳跟（圓）
      const ballZ = .95, run = Math.max(3.8, (heel[2] - ballZ) / Math.tan(48 * Math.PI / 180));
      const ball = [heel[0] + ux * run, heel[1] + uy * run, ballZ];                        // 前掌（貼地）
      const arch = lerp(heel, ball, .5); arch[2] += .55;                                   // 足弓往上拱
      const tip = U(ball, 2.4, -.1);
      // 腳（皮膚）
      sh.ell(BODY, heel, [1.05 * q, 1.05 * q, 1.0 * q]);
      sh.cone(BODY, heel, arch, 1.0 * q, .9 * q);
      sh.cone(BODY, arch, ball, .9 * q, 1.0 * q);
      sh.cone(BODY, U(ankle, .15, -.3), U(ball, -.2, .45), 1.1 * q, .8 * q);           // 腳背：從腳踝斜下到前掌的長線
      sh.cone(BODY, ball, tip, .9 * q, .4 * q);                                         // 腳趾（在鞋頭裡）
      let lx = uy, ly = -ux; if (lx * -side < 0) { lx = -lx; ly = -ly; }
      sh.ell(BODY, [ax + lx * 1.05 * q, ay + ly * 1.05 * q, az + .3], [.7, .7, .8]);    // 內踝
      sh.ell(BODY, [ax - lx * 1.1 * q, ay - ly * 1.1 * q, az - .3], [.7, .7, .8]);      // 外踝
      sh.cone(BODY, U(ankle, -.9, 3.2), U(heel, 0, .9), .7 * q, .9 * q);               // 阿基里斯腱
      // 鞋（黑）
      const c0 = sh.cloth, i0 = sh.prims.length; sh.cloth = 8;
      try {
        // 包鞋：後跟整個包住、兩側包到腳的下半（腳背上緣那條斜線露出皮膚）、尖頭鞋頭；細跟直接接在後跟下面（不要看起來像分開的棍子）
        sh.ell(BODY, U(heel, -.1, -.15), [1.3 * q, 1.3 * q, 1.15 * q]);                 // 後跟
        sh.cone(BODY, U(heel, .1, -.4), U(arch, 0, -.4), 1.12 * q, 1.0 * q);             // 鞋身（足弓那段）
        sh.cone(BODY, U(arch, 0, -.4), U(ball, 0, -.3), 1.0 * q, 1.1 * q);
        sh.cone(BODY, U(ball, -.6, .1), U(tip, 1.8, .3), 1.18 * q, .26 * q);             // 尖頭鞋頭
        const ht = U(heel, -.35, -.7), hb = [ht[0] - ux * .2, ht[1] - uy * .2, .1];
        sh.cone(BODY, ht, hb, .62 * q, .22 * q);                                         // 細跟：從後跟底下長出來、往下收細
        for (let i = i0; i < sh.prims.length; i++) { sh.prims[i].shoe = 1; sh.prims[i].part = 'legs'; }   // 算腿的一部分（聊天黑影癱坐、跪下時跟著腳走；也不會被當成上衣）
      } finally { sh.cloth = c0; }
    }
    // 2026-10-30 pt77u：手腳零件標 limb（上衣算軀幹表面時排除），手臂關節記下來給袖子用
    // 2026-11-23 聊天黑影（使用者選 C）：手臂縮短 ARM_K（build 的 opts.armK，黑影給 0.88；房間的人偶不傳＝1 不變）
    //   幾乎打直的手（垂下來）整條等比例縮；彎著、手放在某個地方的，搆得到就手腕留在原地、重算手肘，搆不到就整條等比例縮（arm 之後用 sh._arms 最後一筆拿新的手腕）
    function armShorten(shoulder, elbow, wrist) {
      const sub = (a, b2) => [a[0] - b2[0], a[1] - b2[1], a[2] - b2[2]], len = (v) => hypot3(v[0], v[1], v[2]);
      const l1 = len(sub(elbow, shoulder)), l2 = len(sub(wrist, elbow)), d = len(sub(wrist, shoulder)), k = ARM_K;
      const scaled = () => { const e = shoulder.map((s0, i) => s0 + (elbow[i] - s0) * k); return [e, e.map((e0, i) => e0 + (wrist[i] - elbow[i]) * k)]; };
      if (d > .9 * (l1 + l2)) return scaled();
      const L1 = l1 * k, L2 = l2 * k, mid = shoulder.map((s0, i) => (s0 + wrist[i]) / 2), pole = sub(elbow, mid);
      if (d <= L1 + L2 - .05) return [ik(shoulder, wrist, L1, L2, pole), wrist];
      return scaled();   // 搆不到（叉腰）：整條等比例縮，手肘一樣往外、手放到腰上高一點
    }
    function arm(sh, P, shoulder, elbow, wrist, hand = true) { if (ARM_K !== 1) [elbow, wrist] = armShorten(shoulder, elbow, wrist); (sh._arms = sh._arms || []).push([shoulder, elbow, wrist, sh.off]); sh.limb = 1; const pp = sh.part; sh.part = shoulder[0] < 0 ? 'armL' : 'armR'; try { return armRaw(sh, P, shoulder, elbow, wrist, hand); } finally { sh.limb = 0; sh.part = pp; } }
    function leg(sh, ...a) { (sh._legs = sh._legs || []).push([a[2], a[3], a[4], a[1], sh.off]); sh.limb = 1; const pp = sh.part; sh.part = 'legs'; try { return legRaw(sh, ...a); } finally { sh.limb = 0; sh.part = pp; } }
    function armRaw(sh, P, shoulder, elbow, wrist, hand = true) {
      const b = P.b, wA = F(b, 'arm'), fr = b.frame;
      const elbow_r = b.bone ? 1.8 : 1.85 * wA;
      sh.cone(BODY, shoulder, elbow, 2.8 * wA, elbow_r);
      if (b.muscle) sh.ell(BODY, shoulder.map((s, i) => s + (elbow[i] - s) * .4), [2.6 * wA, 2.6 * wA, 4.0]);
      sh.cone(BODY, elbow, wrist, elbow_r, 1.5 * Math.min(wA, 1.15));
      // Keep the full elbow→wrist cone as the animation rig's anchor. A small
      // proximal forearm belly supplies the organic curve without thick wrists.
      const fore = elbow.map((v, i) => v + (wrist[i] - v) * .28);
      const end = elbow.map((v, i) => v + (wrist[i] - v) * .68);
      sh.cone(BODY, elbow, fore, elbow_r, 2.25 * wA);
      sh.cone(BODY, fore, end, 2.25 * wA, 1.65 * wA);
      if (hand) {
        let d = [wrist[0] - elbow[0], wrist[1] - elbow[1], wrist[2] - elbow[2]];
        const n = hypot3(d[0], d[1], d[2]) || 1; d = d.map(v => v / n);
        const L = 3.8 * fr ** .7;
        if (!FOOT_HD) { sh.cone(BODY, wrist, wrist.map((w, i) => w + d[i] * L), 1.65 * fr ** .5, 1.1 * fr ** .5); sh.prims[sh.prims.length - 1].hand = 1; return; }   // hand：聊天黑影拿掉、改貼像素手
        // 2026-10-30 pt76u：2× 才畫細手——掌心肉墊、手背、四指＋拇指、指縫／掌紋 MARK
        const side = shoulder[0] >= 0 ? 1 : -1, q = fr ** .5;
        const orth = (v) => { const k = v[0] * d[0] + v[1] * d[1] + v[2] * d[2]; let o = v.map((x, i) => x - k * d[i]); const m = hypot3(o[0], o[1], o[2]) || 1; return o.map(x => x / m); };
        const f = orth([0, 1, 0]);                       // 往前（拇指側）
        const m = [d[1] * f[2] - d[2] * f[1], d[2] * f[0] - d[0] * f[2], d[0] * f[1] - d[1] * f[0]].map(x => x * -side);   // 掌心朝身體
        const at = (u, fw = 0, md = 0) => wrist.map((w, i) => w + d[i] * u + f[i] * fw + m[i] * md);
        const pl = 2.5 * fr ** .7;                       // 手掌長
        sh.cone(BODY, at(0), at(pl * .55), 1.05 * q, 1.0 * q);                                   // 掌根
        sh.cone(BODY, at(pl * .3, .55), at(pl * .3, -.55), .95 * q, .95 * q);                     // 掌心橫寬
        sh.cone(BODY, at(pl * .85, .7), at(pl * .85, -.7), .78 * q, .72 * q);                     // 指根關節
        sh.ell(BODY, at(pl * .35, .55, .45), [.75 * q, .75 * q, .9 * q]);                        // 大魚際（拇指根肉墊）
        const fing = [[.62, 1.0, .34], [.2, 1.08, .33], [-.22, 1.0, .31], [-.6, .82, .27]];      // 食、中、無名、小指
        for (const [o, len, r] of fing) {
          const b0 = at(pl * .88, o), k1 = at(pl * .88 + 1.25 * len * fr ** .7, o * 1.05, .18), e = at(pl * .88 + 2.3 * len * fr ** .7, o * 1.05, .42);
          sh.cone(BODY, b0, k1, r * q, r * .9 * q);
          sh.cone(BODY, k1, e, r * .9 * q, r * .72 * q);                                         // 指尖微彎向掌心
        }
        for (let i = 0; i < 3; i++) {                                                           // 指縫線
          const o = (fing[i][0] + fing[i + 1][0]) / 2;
          sh.cone(MARK, at(pl * .95, o, .1), at(pl * .88 + 1.9 * fr ** .7, o * 1.05, .35), .14, .14);
        }
        const t0 = at(pl * .25, .85, .3), t1 = at(pl * .6, 1.35, .75), t2 = at(pl * .95, 1.45, 1.05);
        sh.cone(BODY, t0, t1, .42 * q, .36 * q); sh.cone(BODY, t1, t2, .36 * q, .3 * q);          // 拇指
        sh.cone(MARK, at(pl * .2, .5, .95 * q), at(pl * .55, -.3, .9 * q), .12, .12);              // 生命線
        sh.cone(MARK, at(pl * .7, .7, .85 * q), at(pl * .62, -.75, .8 * q), .12, .12);             // 感情線
        sh.cone(MARK, at(pl * .02, .9, 0), at(pl * .02, -.9, 0), .12, .12);                        // 手腕摺
      }
    }
    function frontSurfaceY(sh, x, z) {
      for (let i = 0; i < 240; i++) {
        const y = 14 - i * .1;
        if (bodyDist(sh, x, y, z) < 0) return y;
      }
      return null;
    }
    function marks(sh, pts2, depth = .28, r = .55) {
      const pts = [];
      for (const [x, z] of pts2) { const y = frontSurfaceY(sh, x, z); if (y !== null) pts.push([x, y - r + depth, z]); }
      for (let i = 0; i + 1 < pts.length; i++) sh.cone(MARK, pts[i], pts[i + 1], r, r);
    }
    // pt75u：HD（scale≥2）背面線條——脊椎溝、腰窩、臀溝、臀下摺、側腰
    function backSurfaceY(sh, x, z) {
      for (let i = 0; i < 240; i++) { const y = -14 + i * .1; if (bodyDist(sh, x, y, z) < 0) return y; }
      return null;
    }
    function backMarks(sh, pts2, depth = .25, r = .42) {
      const pts = [];
      for (const [x, z] of pts2) { const y = backSurfaceY(sh, x, z); if (y !== null) pts.push([x, y + r - depth, z]); }
      for (let i = 0; i + 1 < pts.length; i++) sh.cone(MARK, pts[i], pts[i + 1], r, r);
    }
    function hdBackLines(sh, P, tor, mask = 63) {   // mask：1 脊椎溝 2 臀溝 4 腰窩 8 臀下摺 16 側背→腰→臀 32 肩胛→背闊
      const b = P.b, { S, C, T, zW } = tor, bb = F(b, 'butt'), hx = F(b, 'hip'), wx = F(b, 'waist');
      const lin = (a, z, n) => Array.from({ length: n }, (_, i) => a + (z - a) * i / (n - 1));
      const zt = C + .09 * T + 1.1 * b.perk;                       // 臀峰高度
      if (mask & 1) {   // 脊椎溝（2026-11-03 使用者：不要那麼粗，微微的一條 1px，中間斷掉若隱若現）→ 淡線色、細、分段（固定的斷點，每格一樣不閃）
        const zs = lin(S - 4, zt + 3.2 * bb, 22), on = [1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1];
        sh.crease = 2;
        for (let i = 0; i < zs.length;) { if (!on[i]) { i++; continue; } let j = i; while (j + 1 < zs.length && on[j + 1]) j++; if (j > i) backMarks(sh, zs.slice(i, j + 1).map(z => [0, z]), .26, .26); i = j + 1; }
        sh.crease = 0;
      }
      if (mask & 2) backMarks(sh, lin(zt + 2.6 * bb, C - 1.2, 5).map(z => [0, z]), .45, .5);        // 臀溝
      for (const s of [-1, 1]) {
        if (mask & 4) backMarks(sh, [[s * 2.2 * hx, zt + 3.4 * bb], [s * 2.6 * hx, zt + 3.0 * bb]], .4, .5);   // 腰窩
        const cx = s * 3.7 * hx, zb = zt - 3.9 * bb;                 // 臀下摺（弧線）
        if (mask & 8) backMarks(sh, [[s * .6, zb + 1.2], [cx - s * 1.6 * bb, zb - .1], [cx + s * .6 * bb, zb - .2], [cx + s * 2.8 * bb, zb + .9]]);
        if (mask & 16) backMarks(sh, [[s * 5.2 * wx, zW + 4], [s * 5.6 * wx, zW], [s * 6.6 * hx, zW - 4.5]], .3, .38);  // 側背→腰→臀的弧
        if (mask & 32) backMarks(sh, [[s * 3.6 * F(b, 'sh'), S - 3.5], [s * 4.8 * F(b, 'sh'), S - 8], [s * 4.4 * wx, zW + 5]], .25, .36);  // 肩胛→背闊
      }
    }
    function r0(P, doll) { return cupRadius(P, doll); }
    // 2026-11-15 試作（使用者：副乳要加；乳房朝兩邊外擴＋上胸無肉＝兩個參數；乳溝是兩顆很近才有；乳房間隔是獨立項目）
    //   doll.gap：'close' 靠近／'apart' 分開／沒給＝原本；doll.splay：外擴角度（度，沒給＝BUST_SPLAY 預設微微朝外）；
    //   doll.flatTop：上胸無肉（根部那一段變細、往下收）；doll.noTail：不要副乳。
    const BUST_SPLAY = 10, BUST_SPLAY_WIDE = 24, BUST_SPLAY_CLOSE = 20;
    function bustPost(sh, doll, s, root0, r, kn0, ks0, g) {
      const prims = sh.prims, st = sh.areolaStamps || [], root = root0.slice();
      const coneB = p => [p.a[0] + p.ba[0], p.a[1] + p.ba[1], p.a[2] + p.ba[2]];
      const setCone = (p, a, b) => { p.a = a; p.ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; p.L2 = p.ba[0] ** 2 + p.ba[1] ** 2 + p.ba[2] ** 2 || 1e-6; p.bc = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]; p.br = Math.sqrt(p.L2) / 2 + Math.max(p.ra, p.rb); };
      const each = (f) => {   // 對這一顆的每個點做 f
        for (let i = kn0; i < prims.length; i++) { const p = prims[i];
          if (p.k === 0) { p.c = f(p.c); p.bc = p.c; } else if (p.k === 1) setCone(p, f(p.a), f(coneB(p))); }
        for (let i = ks0; i < st.length; i++) st[i].q = f(st[i].q);
      };
      // 上胸無肉：接胸口那一段（第一個圓錐）根部變細、往下往後收，上面只剩一條斜坡
      if (doll.flatTop) for (let i = kn0; i < prims.length; i++) { const p = prims[i]; if (p.k !== 1 || p.nip) continue;
        const b = coneB(p); p.ra *= .38; setCone(p, [p.a[0], p.a[1] - r * .1, p.a[2] - r * .3], b); break; }
      // 太大一定會垂：E 以上從根部往下拉長，越大越多（半球型有撐住、只垂一點）
      const sag = Math.max(0, r - 4.3) * (doll.braSupport || doll.bikiniSupport ? .05 : doll.shape === 'pendulous' || doll.shape === 'heavy' || doll.shape === 'wide' ? .03 : .13);   // 木瓜本來就垂，長度寫在形狀裡，不再多拉
      if (sag) each(q => [q[0], q[1], root[2] + (q[2] - root[2]) * (1 + sag)]);
      // 間隔：整顆左右平移
      // 2026-11-17（使用者）：靠近＝兩顆又圓又挺、沒穿內衣互相推擠 → 不是疊在一起變一條直線，是各自微微往兩邊轉開、乳頭朝外，只在中間碰到的那一小段有乳溝
      const close = doll.gap === 'close';
      const dx = doll.gap === 'apart' ? (.9 + r * .12) : 0;
      if (dx) { each(q => [q[0] + s * dx, q[1], q[2]]); root[0] += s * dx; }
      // 外擴：繞著根部的垂直軸往外轉（乳頭、乳暈跟著轉）
      // 2026-11-21 外擴型（使用者：從乳根部慢慢、微微開始往外，到乳暈、下乳明顯往外）：不是整顆轉，是彎——
      //   先照一般的微微朝外轉，再照「離根部多遠（往前）」越遠越往外推（t^1.8），加上「越下面越往外」（u^1.6，下乳往外、兩顆底部分開）；根部、上胸幾乎不動
      const wide = doll.splay === 'wide';
      const deg = doll.splay == null || wide ? (close ? BUST_SPLAY_CLOSE : BUST_SPLAY) : +doll.splay, th = deg * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th);
      if (th) each(q => { const X = q[0] - root[0], Y = q[1] - root[1]; return [root[0] + X * c + s * Y * sn, root[1] - s * X * sn + Y * c, q[2]]; });
      if (wide) {
        let ymax = root[1] + 1, zmin = root[2] - 1;
        const look = (q) => { if (q[1] > ymax) ymax = q[1]; if (q[2] < zmin) zmin = q[2]; };
        for (let i = kn0; i < prims.length; i++) { const p = prims[i]; if (p.k === 0) look(p.c); else if (p.k === 1) { look(p.a); look(coneB(p)); } }
        const Ly = ymax - root[1], Lz = root[2] - zmin, cl = (v) => Math.max(0, Math.min(1, v));
        each(q => { const t = cl((q[1] - root[1]) / Ly), u = cl((root[2] - q[2]) / Lz), d = r * (.3 * t ** 1.8 + .36 * u ** 1.6);
          return [q[0] + s * d, q[1] - d * .18, q[2]]; });
      }
      if (close) {   // 轉開之後再整顆往中間推，推到兩顆在中線上互相壓進去一點點（碰到的那一段＝乳溝）
        let o = null; for (let i = kn0; i < prims.length; i++) if (prims[i].k === 0 && !prims[i].nip) { o = prims[i]; break; }
        if (o) { const inner = Math.abs(o.c[0]) - o.r[0], sh2 = -r * .035 - inner; each(q => [q[0] + s * sh2, q[1], q[2]]); root[0] += s * sh2; }
      }
      // 小起伏（平坦 B、饅頭 A／B）：隆起太矮、描不出輪廓，另外在表面畫弧線——饅頭 A 畫外側「( )」、平坦 B 畫下緣、饅頭 B 外側繞到下緣
      const SHP = doll.shape || 'round', arc = doll.braSupport ? (doll.cup === 'B' ? [-35, 215] : null) : (SHP === 'dome' ? (doll.cup === 'A' ? [-50, 50] : doll.cup === 'B' ? [-55, 150] : null) : SHP === 'flat' && doll.cup === 'B' ? [35, 145] : null);
      // 正側面看不到乳房外側、內側那兩段邊界（那裡是平滑的曲面，畫了會變成一條直直的黑線蓋住隆起）→ 側面只留下緣那一段
      if (arc && Math.abs(doll._yaw || 0) >= 60) { arc[0] = Math.max(arc[0], 50); arc[1] = Math.min(arc[1], 130); }
      if (arc && arc[1] - arc[0] < 24) arc.length = 0;
      if (arc && arc.length) { let o = null; for (let i = kn0; i < prims.length; i++) if (prims[i].k === 0 && !prims[i].nip) { o = prims[i]; break; }
        if (o) { const pts = []; for (let a = arc[0]; a <= arc[1]; a += 12) { const t = a * Math.PI / 180; const cr = o.capR || [o.r[0] * .97, o.r[2] * .97]; pts.push([o.c[0] + s * cr[0] * Math.cos(t), o.c[2] - cr[1] * Math.sin(t)]); }   // 角度：0＝外側、90＝正下、180＝內側
          const c0 = sh.crease; sh.crease = 1; marks(sh, pts, .18, .2); sh.crease = c0; } }
      // 副乳：腋下前緣往乳房外上方的一小條肉
      if (!doll.noTail && r > 1.6 && doll.shape !== 'pendulous' && doll.shape !== 'heavy' && doll.shape !== 'wide') {   // 木瓜根部要小，不接副乳
        const A = [s * (6.9 * g.cs + r * .06), g.yl(g.zA) + .9 * g.cs, g.zA - .5];
        let o = null; for (let i = kn0; i < prims.length; i++) if (prims[i].k === 0 && !prims[i].nip) { o = prims[i]; break; }
        if (o) sh.cone(0, A, [o.c[0] + s * o.r[0] * .6, o.c[1] - o.r[1] * .35, o.c[2] + o.r[2] * .35], .5 + r * .05, r * .36);
      }
    }
    function bustCleave(sh, doll, r, zA, zB) {
      if (doll._noBust || doll._press || doll.shape === 'wide') return;   // 八字：兩顆在上面碰一下就往兩邊分開，不畫直的乳溝線
      const bp = sh.prims.filter(p => p.bust && p.mat === 0 && !p.nip), pts = [];
      const dL = (x, y, z, sd) => { let d = 1e9; for (const p of bp) if (p.bside === sd) d = Math.min(d, primDist(p, x, y, z)); return d; };
      for (let z = zB + r * .75; z >= zB - r * 2.6; z -= .35) {   // 上限：乳房上半中段（不要一路畫到鎖骨）   // 中線上：兩顆的表面都蓋到中線＝擠在一起
        let y = null; for (let k = 0; k < 160; k++) { const yy = 14 - k * .1; if (dL(0, yy, z, -1) < 0 && dL(0, yy, z, 1) < 0) { y = yy; break; } }
        if (y !== null && bodyDist(sh, 0, y + .25, z) > -.35) pts.push([0, y + .3, z]);   // 乳溝是 V 形的谷，線要浮在谷底上面一點才看得到
      }
      if (pts.length >= 3) { const c0 = sh.crease; sh.crease = 3; /* 2026-11-21：乳溝縫用乳房輪廓線的顏色（聊天黑影看得到；摺線色在黑影裡會被換成身體色） */ for (let i = 0; i + 1 < pts.length; i++) sh.cone(MARK, pts[i], pts[i + 1], .28, .28); sh.crease = c0; }
    }
    // 2026-11-16 試作：小罩杯的階梯（使用者）——A 平坦＝平的；A 饅頭＝微微腫起，跟 B 平坦差不多大；B 饅頭更明顯
    // 凸出量要扣掉「胸口在乳房那個位置本來就比正中間往後縮」的幾格，不然正側面看不到隆起
    const SMALL_G = { flat: { A: [1.5, 1.4, .1], B: [2.5, 2.3, 1.15] }, dome: { A: [2.5, 2.3, 1.15], B: [3.0, 2.7, 1.95] },
      hemi: { B: [2.5, 2.5, 2.5, 1.1, .9], C: [3.2, 3.2, 3.1, 1.1, 1.0] } };   // 半球 B／C：小但是圓挺（凸出≈半徑的 3/4）；第 4 個＝球的深度倍率（小＝越接近半球）、第 5 個＝往上移   // [半寬, 半高, 往前凸]（模型格；1 格＝2×圖的 2 格）
    const SMALL_R = { flat: { A: .55, B: 1.7 }, dome: { A: 1.7, B: 2.35 } };
    function cupRadius(P, doll) { const b = P.b, sm = (SMALL_R[doll.shape] || {})[doll.cup]; return (sm || CUP_R[doll.cup] || 3.1) * b.bust ** .7 * b.frame ** .5; }
    function bustOuter(P, doll) { const b = P.b, r = cupRadius(P, doll); return (3.2 + r * .3) * F(b, 'chest') ** .5 + r * .95; }
    // 2026-11-01：動漫臉型（使用者參考圖；doll.face＝'anime' 才用，先做樣品）：
    //  上半＝圓頭骨（頭頂高度不變，頭髮照舊貼合）；下半＝V 字下巴：顴骨（眼睛高度）最寬，兩條下顎線從耳下斜斜往前下收到尖下巴；
    //  側面：臉前緣從額頭往下微微往後斜到下巴，下顎線從下巴斜往後上到耳下，脖子接在下顎後面。
    // 照參考圖側面量的（頭高 17.6＝頭頂 +8.8～下巴 −8.8；y 往前，額頭前緣 7.0）：眼睛 −1.9、鼻尖 −4.0（鼻子另外畫）、嘴 −5.8、下巴尖 −8.8；
    // 臉前緣從額頭往下幾乎垂直（下巴不往前凸，比鼻尖後面很多），下巴是尖點；下顎線從下巴斜往後上到耳下（約 27°）。
    // 正面：顴骨最寬（±6.6），往下到下顎角（±5.0, −6.1）再直線收到尖下巴。
    const EYE_Z = -.8;   // 2026-11-05 動漫臉眼睛中心高（相對頭中心，頭高 17.6 為準）
    const ANIME_HEAD = {
      crZ: 1.2, crRz: 7.6,
      // 側面（使用者圈的重點）：眉骨微凸 → 山根凹（鼻子從這裡開始）→ 鼻下 → 上唇微凸 → 嘴縫 → 下唇 → 唇下凹 → 下巴 → 尖下巴底 → 下顎線斜回耳下
      prof: [[6.6, 1.0], [7.0, -.5], [6.85, -1.9], [6.9, -4.4], [7.2, -5.0], [6.75, -5.55], [6.95, -6.0], [6.45, -6.8], [6.65, -7.6], [6.35, -8.4], [5.7, -8.85], [4.8, -8.8], [.4, -6.6], [-1.2, -5.4], [-3.2, -3.0], [-3.2, 1.0]],
      // 2026-11-05 使用者（給參考圖：臉、眼睛位置大小都錯）：眼睛在頭高 61% 太低、太小 → 眼睛中心 −1.95→−0.8（頭高約 55%，參考圖 54%），眼窩、眉骨跟著往上
      // 2026-11-05 使用者（第 2 組參考圖）：眼睛要在眼窩裡面 → 眼窩中心移到眼睛正後面（x 3.9→2.9），稍微大一點包住眼睛
      // 2026-11-05 使用者：45 度遠的那隻眼睛跑到鼻樑上 → 原因＝眼窩挖太深（臉在 x 2.9 的表面 y≈6.4，挖到 4.7，深 1.7），45 度時遠眼被眼窩邊擋到只剩靠鼻樑一角 → 改中等深（中心 y 6.6、深約 1）；太淺的話遠眼會凸出臉的輪廓
      //   眉骨、顴骨往前、往上一點（眉骨 y 4.95→5.6、顴骨 y 4.6→5.0、z −3.2→−2.7）：45 度時遠側由眉骨＋顴骨形成輪廓，遠眼夾在鼻樑和輪廓中間（參考圖 3/4 側臉）
      // 2026-11-05 第 6 版（使用者：認真研究鼻樑、眼窩；眼睛是凹進去的，不是凸眼）：眼窩加深（中心比臉表面低約 1.2）、坡緩一點（前後半徑 1.6），眼睛整個坐在凹槽裡，上面眉骨、下面顴骨都比眼睛前面
      // 2026-11-05 第 7 版：臉前面改平（flatN 4.5）後，眼窩中等深（中心比臉表面低約 0.8）就夠：45 度時遠眼在鼻樑和輪廓中間、凹在眼窩裡
      eye: [2.9, 7.1, -.8, 1.95, 1.5, 1.3],   // （第 9 版起不用，改 sock）
      sock: [[1.4, .5, 1.05, 1.3, 1.45], [2.1, .72, 1.05, 1.3, 1.6], [2.9, .82, 1.05, 1.3, 1.65], [3.7, .72, 1.05, 1.3, 1.6], [4.4, .5, 1.05, 1.3, 1.45]], sockDz: .1,   // 五顆重疊，凹得均勻
      // 2026-11-05 第 8 版（使用者：為什麼眼睛周圍會凸出來）：第 4 版把眉骨、顴骨加大往前，眼睛上下各黏一塊凸起 → 改回原本大小（只跟著眼睛高度移）
      // 2026-11-06 使用者（25 度圖上圈）：眉毛肉太凸、蘋果肌太凸 → 眉骨、顴骨往後收（y 4.95→4.2、4.6→3.6）
      brow: [3.7, 4.2, .55, 1.9, .9, .75],    // 眉骨：x, y, z, 半徑
      cheek: [3.8, 3.6, -2.4, 1.9, 1.2, 1.35],  // 顴骨   // 眼窩（挖掉）：x, y, z, 半徑 x/y/z
      front: [[-6.2, -.3], [6.2, -.3], [5.8, -3.0], [4.5, -6.0], [.6, -8.5], [-.6, -8.5], [-4.5, -6.0], [-5.8, -3.0]],   // ＋圓角 0.4；上緣收在頭骨裡面（不然臉會比頭寬）
      // 2026-11-01 使用者：45 度下巴太有稜角，要倒三角 → 臉改成疊層（每個高度一個橢圓切面）：[z, 半寬, 前緣 y, 後緣 y]
      loft: [[1.0, 6.3, 6.7, -3.2], [-.5, 6.3, 7.0, -3.2], [-1.9, 6.1, 6.85, -3.2], [-3.0, 5.8, 6.9, -3.0], [-4.4, 5.3, 6.9, -2.2], [-5.0, 5.0, 6.85, -1.6],
        [-5.55, 4.7, 6.8, -1.2], [-6.0, 4.3, 6.7, -.6], [-6.8, 3.4, 6.5, .6], [-7.2, 2.9, 6.35, 1.3], [-7.6, 2.3, 6.6, 1.9], [-8.3, 1.15, 6.5, 3.7], [-8.65, .5, 6.4, 5.0], [-8.8, .2, 6.2, 5.8]],   // 2026-11-01 使用者：側面下巴太圓 → 前緣撐到最底、尖角、下顎線直；嘴的地方平順（嘴唇另外做零件）
      top: [6.2, 7.6, -.5],
      flatN: 2, flatZ: [-5.0, -2.2],   // 第 9 版：改回圓（使用者：眼睛周圍凸出來）——2.8 時外眼角外側比鼻樑旁還前面（量切面：7.5 vs 7.3），眼睛像擺在往前鼓的板子上   // 第 8 版：4.5 太平，外眼角附近的臉比鼻子那排還前面、45 度從輪廓鼓出去 → 2.8   // 臉前面平的程度（超橢圓指數）、從哪個高度（下）漸變到哪個高度（上）完全平   // 前面圓弧（45 度時遠側眼窩剛好在輪廓上）   // 由上往下看的橢圓：半寬、前後半徑、中心 y
    };
    function animeHead(sh, P, yl, zc) {
      const hs = P.b.head, A = ANIME_HEAD, y0 = yl(zc) + .3, k = P.head_h / 17.6;
      sh.ell(BODY, [0, y0, zc + A.crZ * k], [6.9 * hs, 7.2 * hs, A.crRz * k]);                                   // 圓頭骨
      for (const sx of [-1, 1]) {   // 2026-11-01 眉骨、顴骨各微凸 → 45 度看外輪廓：額頭→眉骨→眼窩凹→顴骨→下巴（使用者圈的重點）
        sh.ell(BODY, [sx * A.brow[0] * hs, y0 + A.brow[1] * hs, zc + A.brow[2] * k], [A.brow[3] * hs, A.brow[4] * hs, A.brow[5] * k]);
        sh.ell(BODY, [sx * A.cheek[0] * hs, y0 + A.cheek[1] * hs, zc + A.cheek[2] * k], [A.cheek[3] * hs, A.cheek[4] * hs, A.cheek[5] * k]);
      }
      // 2026-11-05 使用者（3/4 參考圖疊圖）：臉的橫切面原本是圓的，45 度時遠側整個轉到後面、鼻樑變成輪廓、遠眼沒地方出現 → 眉毛到嘴巴這段前半圈改超橢圓（前面寬而平），下巴照舊
      sh.loft(BODY, A.loft.map(([z, w, yf, yb]) => [zc + z * k, w * hs, y0 + yf * hs, y0 + yb * hs]), .15, { n: A.flatN, z0: zc + A.flatZ[0] * k, z1: zc + A.flatZ[1] * k });   // 臉（疊層：側面輪廓＝前緣、正面＝半寬、下巴收成一點）
      // 2026-11-05 第 9 版 眼窩（使用者：眼睛不是貼在眼眶上，要凹進去）：原本一顆橢圓挖洞，臉往兩側往後彎，洞只咬到靠鼻子那半邊，外半隻眼睛貼在沒凹的臉上。
      //   改成沿著眼睛橫排三顆（內、中、外），每顆先找那裡的臉表面，再往裡挖固定深度 → 整隻眼睛加一圈邊都在均勻的凹槽裡。sock：[x, 深度, 半寬, 前後半徑, 上下半徑]
      const zs = zc + (EYE_Z + A.sockDz) * k, surfY = x => { for (let y = y0 + 12; y > y0 - 4; y -= .03) if (bodyDist(sh, x, y, zs) < 0) return y; return y0; };
      const holes = []; for (const sx of [-1, 1]) for (const [x, dep, rx, ry, rz] of A.sock) { const X = sx * x * hs, ys = surfY(X); holes.push([X, ys + ry * hs - dep * hs, rx * hs, ry * hs, rz * k]); }   // 先找好表面再挖（不然會找到剛挖的洞）
      sh.carve = 2; for (const [X, Y, rx, ry, rz] of holes) sh.ell(BODY, [X, Y, zs], [rx, ry, rz]); sh.carve = 0;
    }
    function headPart(sh, P, yl, zc, doll = {}) {
      const pp = sh.part; sh.part = 'head';
      try {
      if (doll.face === 'anime') return animeHead(sh, P, yl, zc);
      const hs = P.b.head, soft = P.b.soft;
      sh.ell(BODY, [0, yl(zc) + .3, zc], [6.9 * hs, 7.2 * hs, P.head_h / 2]);
      sh.ell(BODY, [0, yl(zc) + 2.2, zc - 6.0 * hs], [(4.6 + .8 * soft) * hs, 4.6 * hs, 3.6 * hs]);
      } finally { sh.part = pp; }
    }
    /** 側面頭（偷看，2026-10-15 v3，照使用者手稿）：只有輪廓、不畫五官。
     * 頭骨（橢圓）＋臉的側面輪廓（多邊形擠出）：額頭→眉→鼻樑凹→尖鼻子往前突→鼻下往內凹→上唇；
     * 下顎另一塊多邊形，繞耳下的轉軸張開，兩塊中間的缺口＝張開的嘴；下巴往下掉、下顎線斜回耳下。
     * 輪廓座標：(y 往臉前方, z 往上)，相對 (y0, zc)，以頭高 20 為準縮放。ex：{ mouth 0～1 }。 */
    const FACE_UP = [[0, 3.4], [6.5, 3.4], [7.0, 1.4], [6.5, -.4], [6.9, -1.6], [9.3, -3.9], [7.7, -4.3], [6.8, -4.6], [7.2, -5.6], [6.5, -6.1], [2.6, -6.0], [0, -4.2]];
    const FACE_JAW = [[2.6, -6.0], [6.3, -6.2], [6.8, -7.0], [6.1, -7.9], [6.5, -9.0], [5.4, -10.0], [1.6, -8.4], [-.6, -4.8]];
    const FACE_HINGE = [.4, -3.8];
    function sideHead(sh, P, yl, zc, ex = {}) {
      const hs = P.b.head, hh = P.head_h / 2, k = hh / 10, y0 = yl(zc) + .3, mouth = ex.mouth ?? .5;
      sh.flat = true;   // 整顆頭不打光、塗同一色：臉跟下巴之間不會出現接縫（使用者：臉應該是平的）
      sh.ell(BODY, [0, y0 - .6, zc + 1.8], [6.9 * hs, 7.0 * hs, hh - 1.6]);                     // 頭骨（後腦）
      const th = -(4 + 26 * mouth) * Math.PI / 180, c = Math.cos(th), sn = Math.sin(th);
      const at = (q) => [y0 + q[0] * k, zc + q[1] * k];
      const rot = (q) => { const dy = q[0] - FACE_HINGE[0], dz = q[1] - FACE_HINGE[1]; return [FACE_HINGE[0] + dy * c - dz * sn, FACE_HINGE[1] + dy * sn + dz * c]; };
      sh.prism(BODY, FACE_UP.map(at), 4.6 * hs, .7);
      sh.prism(BODY, FACE_JAW.map(q => at(rot(q))), 4.6 * hs, .7);
      sh.flat = false;
    }
    function torso(sh, P, doll, dy = 0, dz = 0, lean = 0, bounce = [0, 0, 0, 0], noHead = false, jig = null) {
      const b = P.b, zc = P.zc + dz, S = P.S + dz, C = P.C + dz, T = P.T;
      const yl = (z) => dy + (z - C) * lean;
      const soft = b.soft;
      if (!noHead) headPart(sh, P, yl, zc, doll);
      // 2026-11-03 拆部位：軀幹再分 chest（脖子＋肩＋胸廓）／waist（腰腹、懷孕肚）／hips（骨盆、胯下、臀）
      const _pp = sh.part; sh.part = 'chest';
      const neck_r = 2.7 * b.frame * (1 + .12 * soft + .06 * b.muscle);
      if (doll.face === 'anime') sh.cone(BODY, [0, yl(S) + .2, S - 1], [0, yl(zc) + .5, P.chin + dz + 2.6], neck_r * .8, neck_r * .66);   // 2026-11-01 動漫臉：脖子細一點、往前斜，從下顎中間接下去（參考圖）
      else sh.cone(BODY, [0, yl(S) - .4, S - 1], [0, yl(zc) - .6, P.chin + dz + 2], neck_r, neck_r * .85);
      const wS = F(b, 'sh');
      {   // 2026-11-03 肩頸背（使用者：肩膀、背膀到脖子的線條要刻畫，不然太假）：取代原本一條水平肩膀橫條
        //  斜方肌從脖子半高分兩段斜下到肩峰（正面／背面看到斜肩）；橫條壓低；肩頭三角肌圓帽；脖子根部外擴；背後兩片肩胛骨微凸
        const fr = b.frame, yb = yl(S) - 1.0;
        sh.cone(BODY, [-6.6 * wS, yl(S) - .5, S - 3.6], [6.6 * wS, yl(S) - .5, S - 3.6], 2.6 * fr, 2.6 * fr);   // 鎖骨～肩胛的橫條
        sh.cone(BODY, [0, yl(S) + .5, S - 1.6], [0, yl(S) + .3, S + .8], neck_r * 1.1, neck_r * .95);   // 2026-11-03 往前移：後面不再撐出去（使用者：上背像駝背）          // 脖子根部外擴
        for (const s of [-1, 1]) {
          sh.cone(BODY, [s * 1.7, yb + .2, S + 1.4], [s * 4.2 * wS, yb, S + .1], .7 * fr, 1.1 * fr);           // 斜方肌上段（頸側；2026-11-03 使用者：接在脖子低一點、坡度緩，脖子才明顯）
          sh.cone(BODY, [s * 4.2 * wS, yb, S + .1], [s * 7.5 * wS, yb + .1, S - 2.2], 1.1 * fr, 1.5 * fr);      // 斜方肌下段（→肩峰）
          sh.ell(BODY, [s * 8.7 * wS, yl(S) - .6, S - 4.3], [2.75 * fr + .35 * b.muscle, 2.7 * fr, 3.2 * fr + .5 * b.muscle]);   // 三角肌圓帽
          sh.ell(BODY, [s * 4.0 * wS, yl(S) - 2.05, S - 5.6], [2.6 * fr, 1.25, 3.0]);   // 2026-11-03 壓扁往前收（背的輪廓改淺後，原本的會凸出來）                              // 肩胛骨
        }
      }
      const zCh = S - .24 * T, zW = S - .6 * T, zP = C + .2 * T;
      const TRUNK = [[zCh, -.2, 7.7 * F(b, 'chest'), 4.9 * F(b, 'chest') ** .5, .27 * T], [zW, 0, 5.9 * F(b, 'waist'), 4.3 * F(b, 'waist') ** .7, .2 * T], [zP, -.2, 9.0 * F(b, 'hip'), 5.3 * F(b, 'hip') ** .6, .24 * T]];
      if (doll._oldTrunk) {   // 舊做法：胸廓／腰／骨盆三顆橢球（對照用）
        sh.ell(BODY, [0, yl(zCh) - .2, zCh], [TRUNK[0][2], TRUNK[0][3], TRUNK[0][4]]);
        sh.part = 'waist'; sh.ell(BODY, [0, yl(zW), zW], [TRUNK[1][2], TRUNK[1][3], TRUNK[1][4]]);
        sh.part = 'hips'; sh.ell(BODY, [0, yl(zP) - .2, zP], [TRUNK[2][2], TRUNK[2][3], TRUNK[2][4]]);
      } else {
        // 2026-11-03 軀幹改疊層（使用者：腰部跟背部要剛好連線重疊）：每個高度取三顆橢球的外框（寬、前緣、後緣），
        // 沿高度平滑（σ＝TRUNK_SM）抹掉胸→腰→骨盆的階梯 → 背從上背、腰的凹順到臀部；正面也是平滑的 V 字收腰再弧到髖。
        // 切成短段（每段 2 格、上下各多 .6 重疊），依高度分給 chest／waist／hips；趴跪等彎曲姿勢逐段轉也順。
        const zTop = zCh + TRUNK[0][4], zBot = zP - TRUNK[2][4], dzs = .5, Z = [];
        for (let z = zTop; z >= zBot - 1e-6; z -= dzs) Z.push(z);
        const env = Z.map(z => { let w = 0, yf = -1e9, yb = 1e9; for (const [cz, oy, rx, ry, rz] of TRUNK) { const u = (z - cz) / rz; if (Math.abs(u) >= 1) continue; const f = Math.sqrt(1 - u * u); w = Math.max(w, rx * f); yf = Math.max(yf, oy + ry * f); yb = Math.min(yb, oy - ry * f); } return w ? [w, yf, yb] : [.3, .3, -.3]; });
        // 平滑量分開：寬（正面腰身）輕輕抹、前緣中等、後緣（背）抹最多——背要順，腰身不能被撐粗
        const smooth = (j, sg) => { const ker = []; for (let k = -Math.ceil(3 * sg / dzs); k <= Math.ceil(3 * sg / dzs); k++) ker.push([k, Math.exp(-.5 * (k * dzs / sg) ** 2)]);
          return env.map((_, i) => { let s0 = 0, ws = 0; for (const [k, wgt] of ker) { const q = env[Math.max(0, Math.min(env.length - 1, i + k))]; s0 += q[j] * wgt; ws += wgt; } return s0 / ws; }); };
        const sg = TRUNK_SM, SW = smooth(0, sg * .45), SF = smooth(1, sg * .75), SB = smooth(2, sg);
        // 兩端別被平滑撐胖：頂／底各取原外框與平滑值的小者
        // 上背（使用者：肩胛骨下來要順順地下來，不要拱起來像駝背）：背的後緣限制在「脖子後緣往下的斜線」以內——
        // 從脖子根（S＋1，後緣約 −1.6）每往下 1 退 UB_SLOPE，到肩胛骨下緣才接上胸廓本來的背
        // 肩胛骨（S−5）以下背直直往下：不再比肩胛骨更往後（原本胸廓中段最凸＝拱背）
        // v2：直接給背的側面輪廓（脖子根 → 肩胛 → 胸廓 → 腰微凹 → 交給骨盆），各體型照胸／腰厚度縮放；骨盆以下不管（臀部另外有）
        const kc = TRUNK[0][3] / 4.9, kw = TRUNK[1][3] / 4.3;
        const BK = [[S + 1, -1.7], [S - 2, -2.7 * kc], [S - 5, -3.35 * kc], [zCh, -3.6 * kc], [zW + 3, -3.45 * kw], [zW, -3.3 * kw], [zP + 2, -4.2 * kw], [zP, -1e9]];
        const ubAt = z => { if (z >= BK[0][0]) return BK[0][1]; for (let i = 0; i < BK.length - 1; i++) if (z >= BK[i + 1][0]) { const [z0, a] = BK[i], [z1, c] = BK[i + 1]; if (c < -1e8) return -1e9; const u = sm((z0 - z) / (z0 - z1)); return a + (c - a) * u; } return -1e9; };
        const sm = u => u * u * (3 - 2 * u);
        const rows = Z.map((z, i) => { const e = env[i], end = Math.min(1, Math.min(zTop - z, z - zBot) / (2 * sg)); const L = (a, c) => c + (a - c) * end; return [z, L(SW[i], Math.min(SW[i], e[0])), yl(z) + L(SF[i], Math.min(SF[i], e[1])), yl(z) + Math.max(L(SB[i], Math.max(SB[i], e[2])), ubAt(z))]; });
        const per = 4;   // 每段 4 列（2 格）
        for (let i = 0; i < rows.length - 1; i += per) {
          const seg = rows.slice(Math.max(0, i - 1), Math.min(rows.length, i + per + 2));   // 上下各多一列重疊
          const zm = (seg[0][0] + seg[seg.length - 1][0]) / 2;
          sh.part = zm > zW + .1 * T ? 'chest' : zm < zW - .1 * T ? 'hips' : 'waist';
          sh.loft(BODY, seg, .2);
        }
        sh.part = 'hips';
      }
      sh.ell(BODY, [0, yl(C + 3) - .3, C + 3.5], [5.0 * F(b, 'hip'), 3.8, 4.2]);
      sh.part = 'waist';
      if (doll.belly > 0) {   // 懷孕（2026-10-10）：第 3 天起肚子往前圓起來，第 10 天最大
        const e = doll.belly, pz = zW - .3 * T - 1.2 * e;
        sh.ell(BODY, [0, yl(pz) + 1.4 + 6.2 * e, pz], [(5.6 + 2.6 * e) * F(b, 'waist') ** .5, 3.2 + 5.6 * e, 5.4 + 3.4 * e]);
      }
      if (b.belly) { const bz = zW - .32 * T; sh.ell(BODY, [0, yl(bz) + 1.6 + 1.2 * b.belly, bz], [5.4 * F(b, 'waist'), 3.6 + .6 * b.belly, 5.0]); }
      sh.part = 'hips';
      for (const s of [-1, 1]) {
        const bb = F(b, 'butt') * (doll._butt || 1), lift = 1.2 * b.muscle + 1.1 * b.perk, q = jig ? jig.sq : 0;
        // jig（偷看，2026-10-15）：被撞時臀肉往撞的方向推、前後壓扁、上下左右鼓出，再彈回來晃
        const [jx, jy, jz] = jig ? jig.d : [0, 0, 0];
        sh.buttEdge = !!doll._buttLines;   // 2026-11-03 趴跪翹臀：臀肉也描乳房那種邊線（臀肉跟大腿／腰交界的弧），部位仍是 hips
        sh.ell(BODY, [s * 3.7 * F(b, 'hip') + jx, yl(C + .09 * T) - 2.7 - .4 * (bb - 1) - .6 * b.perk + jy, C + .09 * T + lift + jz],
          [4.5 * bb * (1 + .45 * q), 4.2 * bb * (1 - q), 4.6 * bb * (1 + .35 * q)]);
      }
      sh.buttEdge = false;
      if (jig && jig.thigh) for (const s of [-1, 1]) {
        const q = jig.sq;   // 大腿根的肉跟著晃（晚一點、小一點）
        const [tx, ty, tz] = jig.thigh;
        sh.ell(BODY, [s * 4.6 * F(b, 'hip') + tx, yl(C - 2) - 1.2 + ty, C - 2.5 + tz], [3.9 * F(b, 'thigh'), 3.9 * F(b, 'thigh') * (1 - .6 * q), 3.6]);
      }
      sh.part = _pp;
      // 2026-10-31：乳暈改畫在乳房曲面像素上（不再用會被奶吃掉的圓盤／斜切殼）；乳頭沿指向往外凸小球
      const AR0 = (AREOLA_R[doll.areola] || 1.5) * (.35 + r0(P, doll) * .16)   /* 2026-10-29 pt11u：乳暈隨乳房大小放大（A≈0.72× → H≈1.4×） */;
      const nipAt = (q, fwd = [0, 1, 0], bod = null) => {
        if (doll.nipples === false) return;
        let ar = AR0;
        const fl = Math.hypot(...fwd) || 1, n = fwd.map(v => v / fl);
        if (doll.areola === 'huge' && bod) {
          const rf = Math.hypot(bod.r[0] * n[0], bod.r[1] * n[1], bod.r[2] * n[2]);
          ar = Math.max(ar, rf * .62);
        } else if (doll.areola === 'large') ar = Math.max(ar, AR0 * 1.15);
        (sh.areolaStamps = sh.areolaStamps || []).push({ q: [q[0], q[1], q[2]], ar, nip: Math.max(1.1, ar * .22) });
        sh.nip = 2;
        sh.ell(BODY, [q[0] + n[0] * .85, q[1] + n[1] * .85, q[2] + n[2] * .85], [1.15, 1.15, 1.15]);
        sh.nip = 0;
      };
      const SHP = doll.shape || 'round', r = cupRadius(P, doll), [bx, by, bz, sq, sy = 0, hang = 0, sw = null] = bounce, cs = F(b, 'chest') ** .5;
      const zA = S - .16 * T, zB = S - .35 * T - (r - 3.1) * .3 + bz;
      // 2026-11-07 平滑乳房（使用者附圖：從胸口很滑順地下來、下半飽滿、下緣有摺痕）：上半跟胸口平滑接（k 大）、下緣接得很緊（摺痕）
      if (doll.smoothBust) sh.smoothBust = { z0: zB - r * .15, z1: zB + r * .85, k: r * 1.1 + .6, kb: r * .95 + .4, kt: 1.6, r };
      sh.bust = true;   // 2026-10-13：乳房零件另外標記，render 才描得出跟身體重疊時的弧線
      for (const s of doll._noBust ? [] : [-1, 1]) { sh.bside = s;   // _noBust：乳房另外畫（趴跪翹臀：擺好姿勢後在世界座標往下垂、壓在地上）
        const kn0 = sh.prims.length, ks0 = (sh.areolaStamps || []).length;   // 2026-11-07 揉乳房：記下這一顆從哪個零件開始
        const root = [s * (2.6 + r * .22) * cs + bx * .3, yl(zA) + 2.6 * cs + r * .12 + by * .3, zA + bz * .3];
        const cx = s * (3.2 + r * .3) * cs + bx, cy = yl(zB) + 3.3 * cs + r * .5 + by;
        if (doll._press) {
          // 2026-11-03 趴跪翹臀（ass_up）：乳房壓在地上——往前（局部 +y＝地板方向）壓扁、往兩側和上下擠開，地板把貼地那面切平；
          // 外側再擠出一團肉（從背後、斜後方看，兩側腋下露出來）
          const q = doll._press, ry = r * (.95 - .42 * q);
          const c = [s * (3.0 + r * .4) * cs, yl(zB) + 3.0 * cs + r * .36, zB + r * .1], R = [r * (1.05 + .32 * q), ry, r * (1.0 + .24 * q)];
          sh.ell(BODY, c, R);
          sh.cone(BODY, root, c, r * .5, r * .8);
          sh.ell(BODY, [c[0] + s * r * (.8 + .35 * q), c[1] - r * .05, c[2] - r * .05], [r * (.6 + .25 * q), r * .62, r * .9]);
          nipAt([c[0], c[1] + ry * .97, c[2]], [0, 1, 0], { c, r: R });
          sh._pressFront = [0, c[1] + ry, c[2]]; sh._pressRy = ry;
        } else
        if (doll.bikiniSupport && !doll.braSupport && !SMALL_G.hemi[doll.cup] && r > 3.4) {
          // 2026-11-22 使用者：穿比基尼的巨乳不會那麼垂——被托高、像兩顆水球；托高時軟軟的肉往三角布兩邊溢出。
          //   不往中間集中（跟胸罩不同）；外擴的照樣外擴（bustPost 之後還是會彎）。
          // 2026-11-22 使用者：巨乳或下垂的乳房會壓在比基尼上面——看起來比較寬，軟肉微微往三角布兩邊溢出；外擴的一樣托高。
          //   wt＝有多重（越大、本來越垂越重）：越重越寬、上下微扁、往兩邊溢出越多。
          const heavyShp = SHP === 'pendulous' || SHP === 'teardrop' || SHP === 'heavy' || SHP === 'bell';
          const wt = Math.min(1.3, Math.max(0, (r - 4) / 3) + (heavyShp ? .4 : 0));
          const zS = zB + .5 + r * (.16 - .06 * wt) + (doll.splay === 'wide' ? r * .12 : 0), c = [cx + s * r * .04 * wt, cy - r * .05, zS], R = [r * (.95 + .12 * wt), r * (.93 - .04 * wt), r * (.9 - .07 * wt)];
          // 外擴也托高（使用者：雖然外擴但是有托高）——外擴往外彎時會顯得低，多抬一點
          sh.cone(BODY, root, c, r * .55, r * .8);
          sh.ell(BODY, c, R);
          sh.ell(BODY, [c[0], c[1] - r * .04, c[2] - r * .2], [R[0] * 1.02, r * .9, r * .74]);   // 水球：下半微微飽滿（重量在下面，但沒有垂）
          // 溢出：三角布兩邊各一片扁扁的軟肉，大半埋在乳房裡、只凸出一點點（越重凸越多），順著乳房的弧度（不是一顆顆的球）
          const ro = r * (.42 + .1 * wt), ri = r * (.34 + .08 * wt), xo = c[0] + s * R[0] * .66, xi = s * Math.max(.4 + ri, Math.abs(c[0]) - R[0] * .6);
          sh.ell(BODY, [xo, c[1] - r * .02, c[2] - r * .2], [ro, r * .5, r * .55]);   // 外側溢出
          sh.ell(BODY, [xi, c[1] + r * .02, c[2] - r * .22], [ri, r * .45, r * .48]);    // 內側溢出（不跨過中線）
          sh.supDrop = Math.max(sh.supDrop || 0, r * (.22 + .22 * wt) + (doll.splay === 'wide' ? r * .12 : 0));   // 解開帶子時往下掉多少（chat_shadow 脫比基尼的動畫用）
          nipAt([c[0], c[1] + R[1] * .97, c[2] - r * .02], [0, 1, 0], { c, r: R });
        } else
        if (doll.braSupport && !SMALL_G.hemi[doll.cup]) {
          // 2026-10-30 pt78u：穿胸罩＝托高＋往中間集中＋往前挺。不管原本圓／鐘／下垂，都收成被罩杯撐住的圓挺形（下垂型變化最大）
          const zS = zB + 1.4 + r * .3 + bz * .3, c = [s * (2.5 + r * .26) * cs + bx * .35, yl(zS) + 3.5 * cs + r * .62 + by * .4, zS];
          { const hv = SHP === 'pendulous' || SHP === 'teardrop' || SHP === 'heavy' || SHP === 'bell', wt = Math.min(1.3, Math.max(0, (r - 4) / 3) + (hv ? .4 : 0)); sh.supDrop = Math.max(sh.supDrop || 0, r > 3.4 ? r * (.3 + .22 * wt) : 0); }   // 2026-11-22 使用者：脫胸罩解開時也要垂落（掉多少）
          sh.cone(BODY, [s * (2.4 + r * .2) * cs, yl(zA) + 2.4 * cs + r * .1, zA], c, r * .55, r * .82);
          const R = [r * .9, r * .95, r * .86];
          sh.ell(BODY, c, R);
          nipAt([c[0], c[1] + R[1] * .97, c[2] + r * .05], [0, 1, 0], { c, r: R });
        } else
        if (SHP === 'bell' && hang <= .05) {
          // 鐘型（v8, front-view patch）：上緣窄、細細從胸口長出；下半部寬而飽滿、重心偏低（像鐘）。z 是高度（往下＝減 z）
          const top = [s * (2.9 + r * .2) * cs, yl(zA) + 2.2 * cs, zA - r * .1];
          const bot = [s * (3.3 + r * .4) * cs + bx, yl(zB) + 3.3 * cs + r * .55 + by, zB - r * .55];
          sh.cone(BODY, top, bot, r * .3, r * .95);
          sh.ell(BODY, bot, [r * 1.12, r * .9, r * .82]);
          nipAt([bot[0], bot[1] + r * .97, bot[2] - r * .05], [0, 1, 0], { c: bot, r: [r * 1.12, r * .9, r * .82] });
        } else if (SHP === 'pendulous' && hang <= .05) {
          // 下垂（v8）：根部在胸口高處，乳肉沿重力往下（−z）長長掛下來，最低點遠低於乳房下緣，底部像袋子最飽滿、乳頭朝下
          // 2026-10-31：巨乳外擴——根部靠近胸骨（兩顆果子同根），下緣／底部隨罩杯往左右拉開
          // 2026-11-17 試作（使用者附圖：木瓜）：根部小、越下面越大、最底是一顆大圓袋，底部往外開；乳頭在最底偏外、朝下。比原本短（原本像長條袋子）
          // 2026-11-17 第 6 版（使用者：不要用「()」一顆球硬套在最底——球和上面那段接起來會有一個段差；上胸＝根部微微凹入、再順著弧度出來）
          //   整顆是一條連續的曲線：沿著往下掛的軸，粗細照一條平滑的函數變化（根部細 → 先慢後快變粗＝凹進去再順出來 → 最粗在靠乳頭那端 → 圓順地收到乳頭），
          //   用很多小段接起來，沒有另外的球。軸在最底往前彎一點，乳頭在尖端、朝前下。
          const L = r * 1.7 + 1.4 + Math.max(0, r - 6) * 1.2;
          const flare = Math.max(0, (r - 3.5) * .3);
          const P0 = [s * (2.4 + r * .08) * cs, yl(zA) + 2.0 * cs + r * .14, zA - r * .1];
          const P1 = [s * (3.2 + r * .2 + flare) * cs + bx, yl(zA) + 2.4 * cs + r * .5 + by, zA - L * .98 + bz];
          const P2 = [P1[0] + s * r * .16, P1[1] + r * .46, P1[2] - r * .5];
          const ax = (t) => { const a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t; return [a * P0[0] + b * P1[0] + c * P2[0], a * P0[1] + b * P1[1] + c * P2[1], a * P0[2] + b * P1[2] + c * P2[2]]; };
          // 2026-11-17（使用者）：中間太薄、根部太少 → 根部加大、中段更早變粗；接近乳頭要慢慢收尖 → 最後 36% 不是半球，是一路慢慢收細到乳頭（木瓜的尖端）
          const RM = r * .8, R0 = r * .4, fc = .36;
          const rad = (t) => t <= 1 - fc ? R0 + (RM - R0) * Math.pow(t / (1 - fc), 1.15) : RM * (1 - .66 * Math.pow((t - (1 - fc)) / fc, 1.5));
          const N = 26; let pa = ax(0), ra = rad(0);
          for (let q = 1; q <= N; q++) { const t = q / N, pb2 = ax(t), rb = Math.max(.25, rad(t)); sh.cone(BODY, pa, pb2, ra, rb); pa = pb2; ra = rb; }
          {
            const e0 = ax(.94), e1 = ax(1), n = [e1[0] - e0[0], e1[1] - e0[1], e1[2] - e0[2]], nn = Math.hypot(...n), nu = n.map(v => v / nn);
            nipAt([pa[0] + nu[0] * ra * .9, pa[1] + nu[1] * ra * .9, pa[2] + nu[2] * ra * .9], nu, { c: pa, r: [ra * 1.6, ra * 1.6, ra * 1.6] });
          }
        } else if ((SMALL_G[doll.braSupport ? 'hemi' : SHP] || {})[doll.cup] && hang <= .05) {
          // 2026-11-16 小起伏：直接指定「寬、高、往前凸多少」，貼在胸口表面上的一片圓帽（不是把大乳房縮小）
          const [w, h, prot, kf = 2, up = 0] = SMALL_G[doll.braSupport ? 'hemi' : SHP][doll.cup], xc = s * (3.3 + w * .25) * cs + bx, zc = zB + .3 + up;
          const ys = frontSurfaceY(sh, xc, zc) ?? (yl(zB) + 3.3 * cs), R1 = prot * kf + .2, k = (R1 - prot) / R1, f = 1 / Math.sqrt(1 - k * k);
          const c = [xc, ys - R1 + prot, zc], R = [w * f, R1, h * f];
          sh.ell(BODY, c, R); sh.prims[sh.prims.length - 1].capR = [w, h];
          nipAt([xc, ys + prot * .98, zc - h * .08], [0, 1, 0], { c, r: R });
        } else if ((SHP === 'dome' || SHP === 'flat') && hang <= .05) {
          // 2026-11-07 饅頭（dome）：底很寬、隆起矮、往前凸得少，像倒扣的饅頭；A 幾乎只是一片微隆。
          // 中心貼近胸口（往前推得少）、左右上下鋪開，前面那面較平；乳頭在正前方偏下一點。
          const c = [s * (3.2 + r * .28) * cs + bx, yl(zB) + 3.1 * cs + r * .1 + by, zB + r * .12];
          const R = [r * 1.05, r * .6, r * .92];
          sh.cone(BODY, root, c, r * .45, r * .5);   // 根部接胸口；半徑要比前面那面小，不然會把饅頭撐成圓的
          sh.ell(BODY, c, R);
          nipAt([c[0], c[1] + R[1] * .97, c[2] - r * .06], [0, 1, 0], { c, r: R });
        } else if (SHP === 'perky' && hang <= .05) {
          // 2026-11-15 試作 挺俏上挺：位置高、比圓形小一點結實，乳頭朝前上約 20°
          const c = [cx, cy - r * .12, zB + r * .4], R = [r * .9, r * .95, r * .84];
          sh.cone(BODY, root, c, r * .5, r * .74);
          sh.ell(BODY, c, R);
          { const a = 20 * Math.PI / 180, nu = [0, Math.cos(a), Math.sin(a)]; nipAt([c[0], c[1] + R[1] * nu[1], c[2] + R[2] * nu[2]], nu, { c, r: R }); }
        } else if (SHP === 'teardrop' && hang <= .05) {
          // 2026-11-15 試作 水滴：上面細細從胸口斜下來、肉在下半，比圓形垂；乳頭朝前微微朝下
          const c = [cx, cy - r * .05, zB - r * .3], R = [r * .98, r * .9, r * .9];
          sh.cone(BODY, [root[0], root[1] - r * .05, root[2]], c, r * .34, r * .84);
          sh.ell(BODY, c, R);
          { const a = 12 * Math.PI / 180, nu = [0, Math.cos(a), -Math.sin(a)]; nipAt([c[0], c[1] + R[1] * nu[1], c[2] + R[2] * nu[2]], nu, { c, r: R }); }
        } else if (SHP === 'heavy' && hang <= .05) {
          // 2026-11-17 母乳型沉重下垂（使用者紅筆）：下胸飽滿渾圓、上胸沒什麼肉微微凹陷、乳頭上翹。
          //   跟木瓜同一種做法（沿一條軸、粗細平滑變化、沒有另外套球），差別：比木瓜短而胖；最粗在最底、收尾是圓的（不收尖）；軸在最底往前上彎 → 乳頭朝前上、微微朝外
          // 第 2 版：上一版軸往前彎太多，變成一顆球用細管頂在胸前。改成整包往下掛（軸幾乎直直往下、只微微往前），
          //   乳頭不放在軸的尖端，放在最底那一包的前面偏上、朝前上外＝上翹
          const L = r * 1.5 + 2.3, flare = Math.max(0, (r - 3.5) * .3);   // 第 3 版：E、F 也要垂（加長）；兩顆往中間靠一點（乳溝長一點）
          const P0 = [s * (2.4 + r * .08) * cs, yl(zA) + 2.0 * cs + r * .16, zA - r * .1];
          const P1 = [s * (2.9 + r * .17 + flare * .8) * cs + bx, yl(zA) + 2.4 * cs + r * .5 + by, zA - L * .9 + bz];
          const P2 = [P1[0] + s * r * .08, P1[1] + r * .16, P1[2] - r * .5];
          const ax = (t) => { const a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t; return [a * P0[0] + b * P1[0] + c * P2[0], a * P0[1] + b * P1[1] + c * P2[1], a * P0[2] + b * P1[2] + c * P2[2]]; };
          const RM = r * .9, R0 = r * .44, fc = .34;                      // 根部粗一點、變粗得平均一點 → 外緣是順的弧，不是一條直斜線
          const rad = (t) => t <= 1 - fc ? R0 + (RM - R0) * Math.pow(t / (1 - fc), 1.3) : RM * Math.sqrt(Math.max(0, 1 - Math.pow((t - (1 - fc)) / fc, 2)));
          const N = 26; let pa = ax(0), ra = rad(0);
          for (let q = 1; q <= N; q++) { const t = q / N * .97, pb2 = ax(t), rb = Math.max(.3, rad(t)); sh.cone(BODY, pa, pb2, ra, rb); pa = pb2; ra = rb; }
          {
            const cc = ax(1 - fc * .68), n = [s * .2, .9, .27], nn = Math.hypot(...n), nu = n.map(v => v / nn);   // 乳頭：往下、往中間收一點（上一版正面看偏高偏外），還是微微上翹
            nipAt([cc[0] + nu[0] * RM * .97, cc[1] + nu[1] * RM * .97, cc[2] + nu[2] * RM * .97], nu, { c: cc, r: [RM, RM, RM] });
          }
        } else if (SHP === 'wide' && hang <= .05) {
          // 2026-11-17 外擴／八字 第 4 版（使用者：跟木瓜有點像，只是乳頭是翹的、上胸無肉）：
          //   跟木瓜同一種做法（沿一條軸、粗細平滑變化、沒有另外套球）；差別：軸從胸骨旁往「外、前、下」撇（八字），
          //   根部很細（上胸無肉、側面是一條長直斜坡），越往下越粗，最粗在靠尾端，尾端是圓的（不收尖）；乳頭在尾端前面、朝前上外翹。
          // 第 5 版（使用者紅筆：①上胸無肉 ②下胸渾圓但不翹、下垂貼著皮膚 ③正面看是往下掛的 U）：
          //   軸貼著胸口往下、往外撇（中心只比皮膚前面一點點，一半埋在身體裡＝貼著皮膚、不往前頂），根部很細，下面渾圓；乳頭在下面朝前下外。
          // 第 6 版：照使用者在底稿上畫的 D（量座標換成模型格）：
          //   上面從腋下高度、離中線約 5.5 格開始，很細（上胸無肉）；往下往外撇，到乳頭那一段整顆變很大很圓；
          //   兩顆的內緣在上面靠到胸口中間（八字的頂）、往下分開，底部離中線約 4 格；最底大約在 z 63（D）；
          //   乳頭在外側（離中線約 12 格、比最底高 5 格），朝外、微微朝前；側面往前凸約 6 格、下緣平平接回身體。
          const surf = (x, z) => (frontSurfaceY(sh, Math.sign(x) * Math.min(Math.abs(x), 4.5), z) ?? 4);
          const pt = (X, z, f) => [s * X * cs + bx * (f || 0), surf(X, z) + 1.3 + by * (f || 0), z + bz * (f || 0)];
          const P0 = pt(3 + r * .6, zA - (2 + r * .6), 0), P1 = pt(2.2 + r * .9, zA - (4 + r * 1.7), .5), P2 = pt(3.5 + r * 1.38, zA - (6.5 + r * 2.65), 1);
          P0[1] -= 1.2;   // 根部貼著胸口
          const ax = (t) => { const a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t; return [a * P0[0] + b * P1[0] + c * P2[0], a * P0[1] + b * P1[1] + c * P2[1], a * P0[2] + b * P1[2] + c * P2[2]]; };
          const RM = 1.6 + r * .9, R0 = r * .22 + .3, fc = .32;
          const rad = (t) => t <= 1 - fc ? R0 + (RM - R0) * Math.pow(t / (1 - fc), 1.15) : RM * Math.sqrt(Math.max(0, 1 - Math.pow((t - (1 - fc)) / fc, 2)));
          const N = 28; let pa = ax(0), ra = rad(0);
          for (let q = 1; q <= N; q++) { const t = q / N * .97, pb2 = ax(t), rb = Math.max(.3, rad(t)); sh.cone(BODY, pa, pb2, ra, rb); pa = pb2; ra = rb; }
          {
            const cc = ax(1 - fc * .95), n = [s * .66, .7, -.08], nn = Math.hypot(...n), nu = n.map(v => v / nn);
            nipAt([cc[0] + nu[0] * RM * .97, cc[1] + nu[1] * RM * .97, cc[2] + nu[2] * RM * .97], nu, { c: cc, r: [RM, RM, RM] });
          }
        } else if (SHP === 'round' && hang <= .05) {
          // 圓形：上下一樣飽滿的球
          sh.cone(BODY, root, [cx, cy, zB + r * .15], r * .55, r * .8);
          sh.ell(BODY, [cx, cy - r * .1, zB + r * .15], [r * .95, r * .92, r * .95]);
          nipAt([cx, cy - r * .1 + r * .92, zB + r * .1], [0, 1, 0], { c: [cx, cy - r * .1, zB + r * .15], r: [r * .95, r * .92, r * .95] });
        } else
        if (hang > .05) {
          // v5 高斯垂吊：胸口根部最寬（＝乳房寬），沿重力方向平滑收窄，到乳頭微尖。寬度(t)＝Rb·exp(−k t²)。
          // 罩杯越大、肉越軟 → 垂得越長；甩動（bx／bz）只移動尖端，根部固定在胸口（鐘擺）。
          const h = hang, Rb = r * 1.0, L = r * (1.15 + .4 * b.soft) * (.55 + .45 * h) + .6, k = .8, N = 6;   // 2026-10-15：短一點、飽滿的水滴形（原本細長像圓錐）
          // v6：根部往上移到靠肩那端（站姿乳根 zA＝S−.16T 附近），跟其他姿勢的附著點一致
          const zR = S - .2 * T - r * .12;
          // v7：根部釘在胸口不動；甩動沿垂吊軸越往尖端越大 disp(t)＝t^1.5，尖端再多晚一點（混上一格的位移）→ 甩成弧、像鞭梢
          const base = [s * (3.2 + r * .3) * cs, yl(zR) + 3.3 * cs + r * .1, zR];
          const [cx1, cz1, px1, pz1] = sw || [0, 0, 0, 0];
          const at = (t) => { const w = t ** 1.5, lg = .4 * t; return [base[0] + w * (cx1 * (1 - lg) + px1 * lg), base[1] + L * t, base[2] + w * (cz1 * (1 - lg) + pz1 * lg)]; };
          for (let q = 0; q < N; q++) {
            const t0 = q / N, t1 = (q + 1) / N;
            sh.cone(BODY, at(t0), at(t1), Rb * Math.exp(-k * t0 * t0) * (q ? 1 : 1), Rb * Math.exp(-k * t1 * t1));
          }
          const tp = at(1), rt = Rb * Math.exp(-k) * .55;
          sh.cone(BODY, tp, [tp[0], tp[1] + rt * 1.2, tp[2]], Rb * Math.exp(-k), rt * .45);   // 微尖的乳頭端
        } else {
          sh.cone(BODY, root, [cx, cy, zB], r * .45, r * .82);
          sh.ell(BODY, [cx, cy - r * .1 - r * sy * .3, zB], [r * .95 * (1 + sy * .35), r * .86 * (1 - sy), r * .86 * (1 - sq)]);
        }
        bustPost(sh, doll, s, root, r, kn0, ks0, { cx, cy, zA, zB, cs, yl });   // 2026-11-15 試作：間隔／外擴／上胸無肉／副乳
        if (doll.knead && doll.knead.side === s) kneadTag(sh, doll.knead, s, root, r, kn0, ks0, [cx, cy + r, zB]);
      }
      bustCleave(sh, doll, r, zA, zB);   // 兩顆靠在一起才有乳溝線
      sh.bust = false; sh.bside = 0;
      return { zc, S, C, T, zW, zB, cupr: r, yl };
    }
    // 2026-10-30 pt28u：第一套衣服「餐巾白布」——一塊薄白布從脖子／鎖骨垂下，順著胸型繃過乳尖再直直落下，蓋住胸部。
    // 做法：每條直條（x）沿 z 由上往下找身體最前緣，布只會往前不會往回貼（掛在乳尖上再垂直落下）。tag cloth＝1。
    // 2026-10-30 pt29u：加金色頸鍊（布不會掉）、下緣邊框、兩個下垂角＋配重（bell 鈴鐺／jade 玉石）。
    // sheet 只是「部位標記色」：布 CLOTH_RGB/LO、邊框 TRIM_RGB、鍊 CHAIN_RGB、配重 WEIGHT_RGB；真正配色由前端依配色方案上色。
    const CLOTHES = ['napkin_bell', 'napkin_jade', 'bra', 'tee'];
    const CLOTH_RGB = [250, 250, 252], CLOTH_LO_RGB = [214, 216, 228], CLOTH_A = 236;
    const TRIM_RGB = [255, 0, 0], CHAIN_RGB = [0, 255, 0], WEIGHT_RGB = [0, 0, 255], WEIGHT_LO_RGB = [0, 0, 160];
    function napkin(sh, P, doll, tor, weight) {
      const S = tor.S, r = tor.cupr, bo = bustOuter(P, doll), hw = Math.min(bo * .92, 8.3 * F(P.b, 'sh') - 2.2) + .6;
      const top = S - .6, bot = tor.zB - r - 4.2 - .25 * r;
      const nx = Math.max(6, Math.round(hw * 2 / 1.1)), nz = Math.max(6, Math.round((top - bot) / 2.0));
      const X = [], Z = [], C = [];   // C[i][j]＝第 i 條、第 j 段的布面前緣 y（往下只會更前，不貼回去）
      for (let j = 0; j <= nz; j++) Z.push(top - (top - bot) * j / nz);
      for (let i = 0; i <= nx; i++) {
        const x = -hw + 2 * hw * i / nx; X.push(x); let yMax = -1e3; const col = [];
        for (let j = 0; j <= nz; j++) {
          let ys = null; for (let k = 0; k < 300; k++) { const y = 24 - k * .1; if (bodyDist(sh, x, y, Z[j]) < 0) { ys = y; break; } }
          if (ys !== null) yMax = Math.max(yMax, ys); col.push(yMax);
        }
        C.push(col);
      }
      sh.cloth = 1;
      const BOT = [];   // 每條直條最下面一點（邊框／配重用）
      for (let i = 0; i <= nx; i++) {   // 乳溝處布橫跨兩邊乳尖繃著，不陷進去
        const pts = [], edge = Math.abs(X[i]) / hw;
        for (let j = 0; j <= nz; j++) {
          let L = -1e3, R = -1e3; for (let q = 0; q <= i; q++) L = Math.max(L, C[q][j]); for (let q = i; q <= nx; q++) R = Math.max(R, C[q][j]);
          const y = Math.min(L, R); if (y > -1e3) pts.push([X[i], y + .55, Z[j] - edge * edge * 1.2]);
        }
        if (pts.length > 1) {
          const e = edge > .8 ? (edge - .8) / .2 : 0, last = pts[pts.length - 1];   // 兩個角往下垂
          if (e > 0) pts.push([last[0], last[1] + .2, last[2] - 3.2 * e]);
          sh.chain(BODY, pts, pts.map(() => .8)); BOT.push(pts[pts.length - 1]);
        }
      }
      // 下緣邊框
      sh.cloth = 2;
      if (BOT.length > 1) sh.chain(BODY, BOT.map(q => [q[0], q[1] + .35, q[2] + .3]), BOT.map(() => .45));
      // 配重：掛在兩個下垂角
      sh.cloth = 4;
      for (const q of [BOT[0], BOT[BOT.length - 1]]) {
        if (!q) continue; const c = [q[0], q[1] + .3, q[2] - 1.6];
        if (weight === 'bell') { sh.ell(BODY, c, [1.5, 1.5, 1.4]); sh.ell(BODY, [c[0], c[1], c[2] - .9], [1.9, 1.9, .6]); }
        else sh.ell(BODY, [c[0], c[1], c[2] - .6], [1.0, 1.0, 2.0]);
      }
      // 金色頸鍊：從布兩個上角繞過脖子後面
      sh.cloth = 3;
      const nz0 = S + 2.2; let yf = null, yb = null, xr = null;
      for (let k = 0; k < 300; k++) { const y = 15 - k * .1; if (bodyDist(sh, 0, y, nz0) < 0) { yf = y; break; } }
      for (let k = 0; k < 300; k++) { const y = -15 + k * .1; if (bodyDist(sh, 0, y, nz0) < 0) { yb = y; break; } }
      if (yf !== null && yb !== null) {
        const yc = (yf + yb) / 2;
        for (let k = 0; k < 200; k++) { const x = 12 - k * .1; if (bodyDist(sh, x, yc, nz0) < 0) { xr = x; break; } }
        const ry = (yf - yb) / 2 + .7, rx = (xr || 3) + .7, ring = [];
        for (let a = 0; a <= 180; a += 15) { const t = a * Math.PI / 180; ring.push([rx * Math.cos(t), yc - ry * Math.sin(t), nz0 + .3 * Math.sin(t)]); }
        const L = C[0][0] + .55, R = C[nx][0] + .55;
        sh.chain(BODY, [[-hw, R > -1e3 ? L : yf, top], [-rx, yc, nz0]], [.4, .4]);
        sh.chain(BODY, [[hw, R > -1e3 ? R : yf, top], [rx, yc, nz0]], [.4, .4]);
        sh.chain(BODY, ring, ring.map(() => .4));
      }
      sh.cloth = 0;
    }

    // 2026-10-30 pt77u：上衣——胸罩 bra（罩杯貼著乳房、下圍帶、肩帶、背帶；黑／白／紅由前端上色）、白色短袖 T 恤 tee。
    // 一樣只輸出部位標記色：布 cloth=1、邊／帶 cloth=2。軀幹表面只看非手腳、非衣服的身體零件。
    // 2026-11-19 加速（聊天黑影的襯衫／胸罩建模要好幾秒）：身體零件清單只篩一次（之後只補新加的）
    const torsoList = (sh) => { const L = sh._tp || (sh._tp = []); for (let i = sh._tpI || 0; i < sh.prims.length; i++) { const p = sh.prims[i]; if (p.mat === 0 && !p.limb && !p.cloth) L.push(p); } sh._tpI = sh.prims.length; return L; };
    const torsoD = (sh, x, y, z, f) => { let best = 1e3; for (const p of torsoList(sh)) if (!f || f(p)) { const d = primDist(p, x, y, z); if (d < best) best = d; } return best; };
    // 2026-11-19 加速：離表面遠就跨大步（距離 ×0.7），近了才回到原本的小步
    const rayHit = (sh, o, dir, f, max = 30, st = .1) => { for (let t = 0; t < max;) { const q = [o[0] + dir[0] * t, o[1] + dir[1] * t, o[2] + dir[2] * t], d = torsoD(sh, q[0], q[1], q[2], f); if (d < 0) return q; t += Math.max(st, d * .7); } return null; };
    // 2026-11-21 使用者：胸罩不太對，要像胸罩的形狀 → 重做（只有聊天黑影用這個檔）：
    //   罩杯＝沿乳房表面鋪一層（從正面打射線貼在乳房上），上緣從胸前中間低處斜斜往外上拉到肩帶、下緣是包住乳房底的 U 形鋼圈；
    //   中間雞心一小塊、下圍帶一圈、肩帶從罩杯外上角往上越過肩膀到背後。舊的做法留在 braOld。
    function bra(sh, P, doll, tor) {
      const b = P.b, r = tor.cupr, cs = F(b, 'chest') ** .5, isB = p => p.bust && !p.nip;
      const nips = sh.prims.filter(p => p.nip === 2 && p.k === 0 && !p.limb).map(p => [p.c[0] + p.off[0], p.c[1] + p.off[1], p.c[2] + p.off[2]]);
      const front = (x, z, f) => rayHit(sh, [x, 30, z], [0, -1, 0], f, 50, .1);
      const ST = .5;
      let zLo = 1e3, zTop = -1e3;
      const cupInfo = {};
      for (const s of [-1, 1]) {
        const n = nips.find(q => Math.sign(q[0]) === s) || [s * (3.2 + r * .3) * cs, tor.yl(tor.zB) + 3.3 * cs + r, tor.zB];
        // 罩杯上緣：內側（雞心頂，靠中間、乳頭下面一點）→ 外側（肩帶接點，乳頭外上方）微微往下凹的斜線；過了外側往下收到側邊
        const xi = s * .55, zi = n[2] - r * .3, xo = n[0] + s * r * .7, zo = n[2] + r * .65;   // 2026-11-21 使用者：包少一點（半罩杯：剛好蓋過乳頭）
        const lineZ = (x) => { const ax = Math.abs(x), ai = Math.abs(xi), ao = Math.abs(xo); if (ax <= ai) return zi; if (ax <= ao) { const u = (ax - ai) / (ao - ai); return zi + (zo - zi) * Math.pow(u, 1.15) + r * .2 * Math.sin(Math.PI * u); } return zo - (ax - ao) * 2.2; };   // 上緣往上微微鼓（包住乳頭上方）
        cupInfo[s] = { n, xi, zi, xo, zo, lineZ };
        // 罩杯本體：正面每 ST 一格往乳房打射線，打到乳房、而且在上緣線以下 → 貼一小塊布
        sh.cloth = 1;
        const bot = {};
        for (let x = xi; Math.abs(x) <= Math.abs(n[0]) + r * 1.9; x += s * ST) {   // 外側多包一點（乳房側面也包住，不穿模）
          for (let z = lineZ(x); z > n[2] - r * 2.6 - 3; z -= ST) {
            const q = front(x, z, isB);
            if (!q || torsoD(sh, q[0], q[1], q[2], isB) > .3) continue;
            sh.ell(BODY, [x, q[1] + .32, z], [.62, .55, .62]);
            const k = Math.round(x / ST); bot[k] = Math.min(bot[k] ?? 1e9, z); zLo = Math.min(zLo, z); zTop = Math.max(zTop, z);
          }
        }
        cupInfo[s].bot = bot;
      }
      if (zLo > 1e2) { sh.cloth = 0; return; }
      sh.cloth = 2;
      for (const s of [-1, 1]) {
        const C = cupInfo[s];
        // 上緣滾邊：沿上緣線
        const edge = [];
        for (let x = C.xi; Math.abs(x) <= Math.abs(C.n[0]) + r * 1.45; x += s * ST * .7) { const z = C.lineZ(x); const q = front(x, z, isB); if (q) edge.push([x, q[1] + .5, z]); }
        if (edge.length > 1) sh.chain(BODY, edge, edge.map(() => .36));
        // 下緣（鋼圈）：每一欄罩杯最低那一點，連成 U 形
        const ks = Object.keys(C.bot).map(Number).sort((a, b2) => (a - b2) * s), wire = [];
        for (const k of ks) { const x = k * ST, z = C.bot[k]; const q = front(x, z + .1, isB); if (q) wire.push([x, q[1] + .45, z - .05]); }
        if (wire.length > 1) sh.chain(BODY, wire, wire.map(() => .4));
      }
      // 2026-11-21 使用者：胸罩集中托高 → 乳溝超明顯、上胸線條明顯：乳房往中間擠由 doll.gap＝'close' 做（聊天黑影穿胸罩時設），
      //   乳溝縫（bustCleave）改用乳房輪廓線的顏色、上乳輪廓線在 chat_shadow.js 加粗
      //   另外補畫：從雞心往上的乳溝線（罩杯越大越長）＋從乳溝頂往外上彎到乳房頂的內側上乳弧（跟外側的輪廓線接起來）；零件標 braLine，脫胸罩時跟著不見
      {
        const c0 = sh.crease, k0 = sh.cloth, i0 = sh.prims.length; sh.crease = 3; sh.cloth = 0;
        const big = Math.max(0, Math.min(1, (r - 3.2) / 3));
        if (big > .05) {
          const zc0 = Math.min(cupInfo[-1].zi, cupInfo[1].zi) + .3, zc1 = zc0 + r * (.35 + .55 * big);
          const cl = []; for (let z = zc0; z <= zc1 + .01; z += .4) cl.push([0, z]);
          marks(sh, cl, .3, .13 + .07 * big);
          for (const s of [-1, 1]) {
            const C = cupInfo[s], A = [s * .1, zc1], B = [C.n[0] * .7, C.n[2] + r * (.85 + .15 * big)], Q = [s * .3, zc1 + (B[1] - zc1) * .85], arc = [];
            for (let t = 0; t <= 1.001; t += .1) { const u = 1 - t; arc.push([u * u * A[0] + 2 * u * t * Q[0] + t * t * B[0], u * u * A[1] + 2 * u * t * Q[1] + t * t * B[1]]); }
            marks(sh, arc.filter(q => frontSurfaceY(sh, q[0], q[1]) !== null), .3, .12 + .06 * big);
          }
        }
        for (let i = i0; i < sh.prims.length; i++) sh.prims[i].braLine = 1;
        sh.crease = c0; sh.cloth = k0;
      }
      // 雞心：兩個罩杯中間、下圍帶上面一小塊（貼在胸口）
      const gTop = Math.min(cupInfo[-1].zi, cupInfo[1].zi), gBot = zLo + .3;
      sh.cloth = 1;
      for (let z = gTop; z >= gBot; z -= ST) for (let x = -.8; x <= .81; x += ST) {
        const hw = .55 + (gTop - z) / Math.max(1, gTop - gBot) * .5; if (Math.abs(x) > hw) continue;
        const q = front(x, z, null); if (q) sh.ell(BODY, [x, q[1] + .3, z], [.55, .45, .55]);
      }
      // 下圍帶（一整圈）
      sh.cloth = 2;
      const ringAt = (z, pad) => { const R = []; for (let a = 0; a <= 360; a += 10) { const t = a * Math.PI / 180, dir = [-Math.sin(t), -Math.cos(t), 0], yc = tor.yl(z) - 1, q = rayHit(sh, [-dir[0] * 20, yc - dir[1] * 20, z], dir); if (q) R.push([q[0] - dir[0] * pad, q[1] - dir[1] * pad, z]); } return R; };
      const bz = zLo - .5; for (const dz of [0, .5, 1.0]) { const R = ringAt(bz + dz, .3); if (R.length > 2) sh.chain(BODY, R, R.map(() => .42)); }
      // 肩帶：罩杯外上角 → 越過肩膀 → 背後下圍帶
      for (const s of [-1, 1]) {
        const C = cupInfo[s], x = C.xo, pts = [];
        for (let z = C.zo - .3; z < tor.S; z += .8) { const q = rayHit(sh, [x, 25, z], [0, -1, 0]); if (q) pts.push([x, q[1] + .4, z]); }
        const yt = tor.yl(tor.S) - 1, tq = rayHit(sh, [x, yt, tor.S + 2.5], [0, 0, -1]); if (tq) pts.push([x, yt, tq[2] + .3]);
        for (let z = tor.S - .5; z > bz + .6; z -= .8) { const q = rayHit(sh, [x, -25, z], [0, 1, 0]); if (q) pts.push([x, q[1] - .4, z]); }
        const bk = rayHit(sh, [x, -25, bz + .6], [0, 1, 0]); if (bk) pts.push([x, bk[1] - .3, bz + .6]);
        if (pts.length > 1) sh.chain(BODY, pts, pts.map(() => .45));
      }
      sh.cloth = 0;
    }
    function braOld(sh, P, doll, tor) {
      const b = P.b, r = tor.cupr, cs = F(b, 'chest') ** .5, isB = p => p.bust && !p.nip;
      const nips = sh.prims.filter(p => p.nip === 2 && p.k === 0 && !p.limb).map(p => [p.c[0] + p.off[0], p.c[1] + p.off[1], p.c[2] + p.off[2]]);
      let zLo = 1e3, zTop = -1e3;
      sh.cloth = 1;
      for (const s of [-1, 1]) {
        const n = nips.find(q => Math.sign(q[0]) === s) || [s * (3.2 + r * .3) * cs, tor.yl(tor.zB) + 3.3 * cs + r, tor.zB];
        sh.ell(BODY, [n[0], n[1] + .55, n[2]], [2.3, 1.0, 2.3]);   // 乳頭不戳出罩杯
        const cx = n[0] * .92, top = n[2] + r * .5 + .4; zTop = Math.max(zTop, top);
        for (let z = top; z > n[2] - r * 3.5 - 2; z -= .45) {
          const yc = tor.yl(z) + 1;
          for (let a = -35; a <= 110; a += 6) {
            const t = a * Math.PI / 180, dir = [-Math.sin(t) * s, -Math.cos(t), 0];
            const o = [cx - dir[0] * 20, yc - dir[1] * 20, z], q = rayHit(sh, o, dir);
            if (!q || torsoD(sh, q[0], q[1], q[2], isB) > .35) continue;
            if (s * q[0] < .35) continue;   // 中間留一點乳溝
            sh.ell(BODY, [q[0] - dir[0] * .45, q[1] - dir[1] * .45, z], [.6, .6, .55]); zLo = Math.min(zLo, z);
          }
        }
      }
      if (zLo > 1e2) { sh.cloth = 0; return; }
      // 罩杯上緣滾邊、下圍帶（一整圈）
      sh.cloth = 2;
      const ringAt = (z, pad) => { const R = []; for (let a = 0; a <= 360; a += 10) { const t = a * Math.PI / 180, dir = [-Math.sin(t), -Math.cos(t), 0], yc = tor.yl(z) - 1, q = rayHit(sh, [-dir[0] * 20, yc - dir[1] * 20, z], dir); if (q) R.push([q[0] - dir[0] * pad, q[1] - dir[1] * pad, z]); } return R; };
      const band = [], bz = zLo - .2; for (const dz of [0, .55, 1.1]) { const R = ringAt(bz + dz, .35); if (R.length > 2) sh.chain(BODY, R, R.map(() => .45)); band.push(R); }
      // 肩帶：罩杯上緣外側 → 越過肩膀 → 背後下圍帶
      for (const s of [-1, 1]) {
        const x = s * Math.max(4.6 * F(b, 'sh'), (2.6 + r * .35) * cs), pts = [];
        for (let z = zTop - .4; z < tor.S; z += .8) { const q = rayHit(sh, [x, 25, z], [0, -1, 0]); if (q) pts.push([x, q[1] + .4, z]); }
        const yt = tor.yl(tor.S) - 1, tq = rayHit(sh, [x, yt, tor.S + 2.5], [0, 0, -1]); if (tq) pts.push([x, yt, tq[2] + .3]);
        for (let z = tor.S - .5; z > bz + .6; z -= .8) { const q = rayHit(sh, [x, -25, z], [0, 1, 0]); if (q) pts.push([x, q[1] - .4, z]); }
        const bk = rayHit(sh, [x, -25, bz + .6], [0, 1, 0]); if (bk) pts.push([x, bk[1] - .3, bz + .6]);
        if (pts.length > 1) sh.chain(BODY, pts, pts.map(() => .55));
      }
      sh.cloth = 0;
    }
    function hull2(pts) {
      const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
      for (const q of p) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
      for (const q of p.reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
      return lo.slice(0, -1).concat(up.slice(0, -1));
    }
    // 2026-11-19 o.shirt（聊天黑影的白襯衫）：下襬長到大腿根、V 字領（第一顆扣子沒扣）、尖領片、正中門襟＋扣子；其他照 T 恤
    function tee(sh, P, doll, tor, o = {}) {
      // 2026-11-21 衣櫃的衣服（使用者：畫她衣櫃裡的衣服）：o.crop 短版（下襬在乳房下）、o.over 寬鬆 oversize（鬆、長到屁股、袖子到手肘）、
      //   o.cami 細肩帶（上緣在胸口、沒袖子、兩條細肩帶）、o.long 長袖、o.hemZ 指定下襬（洋裝上半身＝腰）
      // 2026-11-26 使用者：白 T 改露肚臍——tee2 下襬在腰（肚臍上面一點），肚臍和整個下腹露出來；大胸部的下緣比腰還低時，下襬至少在乳房下面（布從胸前垂下來，不會截在乳房中間）
      const S = tor.S, top = o.shirt ? S + 1.2 : o.cami ? tor.zB + tor.cupr * .85 : S + .3, hem = o.hemZ != null ? o.hemZ : o.tee2 ? Math.min((tor.zW != null ? tor.zW : (tor.C + tor.S) / 2) - .4, tor.zB - (tor.cupr || 3) * 1.25 - .2) : o.shirt ? tor.C - 3 : o.crop ? tor.zB - tor.cupr * 1.25 : o.over ? tor.C - 3.5 : tor.C + 5.5, K = o.shirt ? 32 : 44, nz = Math.max(8, Math.round((top - hem) / (o.shirt ? 1.15 : .8))), RC = o.shirt ? 1.0 : .62, RR = o.shirt ? .8 : .52;   // 2026-11-21 使用者：肩膀很腫 → T 恤的布管做細一點（.75／.55 → .62／.52；再細層和層之間會有縫、一條條）   // T 恤照 droom 原本（跟 sheets 的樣本一樣）；襯衫織粗一點
      const FAB = o.fab || 1;   // 布的標記色：1 一般、7 半透明白（薄紗、濕身）、8 黑色情趣布（聊天黑影 veil 照標記色上色）
      const vBot = o.open ? hem - 2 : S - 10;   // 襯衫：V 字領的底（最上面兩顆沒扣，看得到胸罩和乳溝）；o.open 整件前面敞開（睡袍、不扣鈕的襯衫）
      // 2026-11-21 使用者：T 恤應該是 V 領，不會包到脖子 → 領口開在脖子根部（脖子那一圈挖掉）、前面 V 字開到 S−5.5
      const vBotT = S - 5.5, NECK_W = 3.4, CREW_W = 3.7, CREW_D = 1.9;
      const Zs = [], G = [];   // G[j][k]＝第 j 層、第 k 角的布面點
      for (let j = 0; j <= nz; j++) {
        const z = top - (top - hem) * j / nz, yc = tor.yl(z) + .8, raw = [];
        if (z > tor.C - .5) for (let k = 0; k < K; k++) { const t = 2 * Math.PI * k / K, dir = [-Math.sin(t), -Math.cos(t), 0], q = rayHit(sh, [-dir[0] * 22, yc - dir[1] * 22, z], dir, o.shirt ? null : (p) => !p.nip && !(o.tee2 && (p.part === 'armL' || p.part === 'armR')), 44, .12); if (q) raw.push([q[0], q[1]]); }
        const HL = z <= tor.C - .5 ? crossHull(sh, z, yc, p => p.mat === 0 && p.part !== 'armL' && p.part !== 'armR' && p.part !== 'head') : null;   // 長過胯下（睡袍）：連兩條腿一起算
        if (raw.length < 3 && !HL) { Zs.push(z); G.push(null); continue; }
        const H = HL || hull2(raw), row = [];   // 凸包：乳溝、腋下都不陷進去
        for (let k = 0; k < K; k++) {
          const t = 2 * Math.PI * k / K, dx = Math.sin(t), dy = Math.cos(t); let best = 0;
          for (let i = 0; i < H.length; i++) {   // 從中心沿方向射到凸包邊
            const A = H[i], B = H[(i + 1) % H.length], ex = B[0] - A[0], ey = B[1] - A[1], den = dx * ey - dy * ex; if (Math.abs(den) < 1e-9) continue;
            const ax = A[0], ay = A[1] - yc, u = (ax * ey - ay * ex) / den, v = (ax * dy - ay * dx) / den; if (u > 0 && v >= -1e-6 && v <= 1 + 1e-6) best = Math.max(best, u);
          }
          // 2026-11-21 使用者：T 恤應該有微微的腰身（原本兩側從胸部最寬處直直落到下襬，像箱子）——
          //   鬆份：腰以上 .45、腰附近 .75（不貼身）；胸下垂墜只在正面中間最強、往兩側漸弱，兩側照身體收出腰身
          const zW = tor.zW != null ? tor.zW : (tor.C + tor.S) / 2, ease = o.shirt ? .45 : (z > S - 3 ? .08 : .3) + .3 * Math.max(0, 1 - Math.abs(z - zW) / 7);   // 肩膀貼身（.15）、其他 .3、腰附近多 .3
          let d = best + ease + (o.over ? .9 : 0) + (o.loose || 0);
          if (!o.shirt && dy > .3 && Math.abs(z - tor.zB) < tor.cupr * 1.1) d += .45 * dy;   // 胸前多留一點鬆份：不跟著乳頭的形狀做之後，乳暈附近的皮膚不會穿出布
          const prev = G[j - 1] && G[j - 1][k];   // 胸前：過了乳尖以後布往下垂（不貼回肚子）
          if (prev && z < tor.zB + tor.cupr * .3) {
            const pd = (prev[0] * dx + (prev[1] - yc) * dy) - (o.shirt ? .45 : 0);   // 襯衫合身：過了胸下慢慢收回腰身，不是直筒
            if (o.shirt) { if (dy > .15) d = Math.max(d, pd); }
            else {   // T 恤：每往下一層，布最多只往裡收一點點——正面中間幾乎直直垂（.08）、兩側和背後慢慢收（.16）＝微微的腰身
              const u = Math.max(0, Math.min(1, (dy - .35) / .55)), wF = u * u * (3 - 2 * u);
              d = Math.max(d, pd - (.16 - .08 * wF));
            }
          }
          row.push([dx * d, yc + dy * d, z]);
        }
        if (o.shirt && z > vBot) for (let k = 0; k < K; k++) { const q = row[k]; if (q && Math.cos(2 * Math.PI * k / K) > .2 && Math.abs(q[0]) < (z - vBot) * .62) row[k] = null; }   // V 字領開口
        if (!o.shirt && !o.cami) for (let k = 0; k < K; k++) {   // T 恤 V 領：脖子根部一圈挖掉＋前面 V 字
          const q = row[k]; if (!q) continue;
          const fr = Math.cos(2 * Math.PI * k / K);
          if (o.tee2) {   // 2026-11-26 使用者：白 T 改圓領——脖子根部一圈＋前面淺淺的 U（半寬 CREW_W、往下 CREW_D）
            const zt = S - 1.2, u2 = (zt - z) / CREW_D;
            if ((z > zt && Math.abs(q[0]) < CREW_W) || (fr > .15 && u2 >= 0 && u2 < 1 && Math.abs(q[0]) < CREW_W * Math.sqrt(1 - u2 * u2))) row[k] = null;
          } else if ((z > S - 1.2 && Math.abs(q[0]) < NECK_W) || (fr > .15 && z > vBotT && Math.abs(q[0]) < (z - vBotT) * .78 + .6)) row[k] = null;
        }
        if (o.shirt) for (let k = 0; k < K; k++) if (row[k] && z < hem + 2.5 * Math.abs(Math.sin(2 * Math.PI * k / K))) row[k] = null;   // 襯衫下襬：前後長、兩側短（圓弧下襬）
        Zs.push(z); G.push(row);
      }
      const runs = (pts) => { const out = []; let cur = []; for (const q of pts) { if (q) cur.push(q); else { if (cur.length > 1) out.push(cur); cur = []; } } if (cur.length > 1) out.push(cur); return out; };
      sh.cloth = FAB;
      for (let k = 0; k < K; k++) for (const col of runs(G.filter(Boolean).map(r => r[k]))) sh.chain(BODY, col, col.map(() => RC));
      for (const row of G) if (row) {
        if (row.every(Boolean)) sh.chain(BODY, row.concat([row[0]]), row.map(() => RR).concat([RR]));
        else { const i0 = row.findIndex(q => !q), rot = row.slice(i0).concat(row.slice(0, i0)); for (const seg of runs(rot)) sh.chain(BODY, seg, seg.map(() => RR)); }
      }
      if (o.shirt) {
        // 布面是點外面再 .75 粗的管子 → 門襟、扣子、領子要浮在 +.9 以上才看得到
        sh.cloth = 2;
        // 門襟（正中一條）＋扣子：沿布面最前面那一欄（k＝0）往下
        const front = G.filter(Boolean).map(r => r[0]).filter(q => q && q[2] <= vBot + .2);
        if (front.length > 1) { const f2 = front.map(q => [q[0], q[1] + RC + .1, q[2]]); sh.chain(BODY, f2, f2.map(() => .3)); }
        let nb = vBot + 6;
        sh.cloth = 3;   // 扣子另一個標記色（深一點的灰）
        for (const q of front) if (q[2] <= nb - 6) { sh.ell(BODY, [q[0], q[1] + RC + .35, q[2]], [.75, .45, .75]); nb = q[2]; }
        sh.cloth = 2;
        // 領子：沿著 V 字領兩邊的布邊（每一層開口旁第一個點）從脖子後面翻到 V 底，寬寬一條
        for (const sd of [-1, 1]) {
          const edge = [];
          for (const row of G) { if (!row || row[0]) continue; let best = null; for (const q of row) if (q && Math.sign(q[0]) === sd && q[1] > tor.yl(q[2]) - 1 && (!best || Math.abs(q[0]) < Math.abs(best[0]))) best = q; if (best) edge.push([best[0] * .97, best[1] + RC - .05, best[2]]); }
          if (edge.length > 1) sh.chain(BODY, edge, edge.map((_, i) => 1.1 - .5 * i / (edge.length - 1)));
          // 尖領片：從脖子側面翻下來、尖端往外下指（襯衫最認得出來的地方）
          const top = edge[0] || [sd * 3, tor.yl(S) + 2, S];
          const tip = [sd * (Math.abs(top[0]) + 3.2), top[1] + .6, S - 4.2], inner = [sd * (Math.abs(top[0]) * .7), top[1] + 1.2, S - 2.6];
          for (let t = 0; t <= 1.001; t += .25) { const a = top.map((v, i) => v + (tip[i] - v) * t), b2 = top.map((v, i) => v + (inner[i] - v) * t); sh.cone(BODY, a, b2, .75, .75); }
          sh.cone(BODY, tip, inner, .6, .6);
        }
        sh.cloth = FAB;
      }
      // 短袖：從肩關節套到上臂一半（襯衫：反折到上臂六成）
      const wA = F(P.b, 'arm');
      if (o.shirt || o.long) for (const [s0, e, w] of sh._arms || []) {   // 襯衫長袖（o.long：長袖上衣）：肩→手肘→手腕，袖口一圈；sleeve 標記給聊天黑影的動作用（1 上臂、2 前臂）
        const wr = w || e, up = [s0[0] * .75, s0[1], s0[2] + 1.6], wc = e.map((v, i) => v + (wr[i] - v) * .93);
        const tag = (k) => { sh.prims[sh.prims.length - 1].sleeve = k; };
        sh.cone(BODY, up, s0, 3.2 * wA + .5, 3.3 * wA + .6); tag(1);
        sh.cone(BODY, s0, e, 3.3 * wA + .6, 2.6 * wA + .65); tag(1);
        sh.ell(BODY, e, [2.6 * wA + .7, 2.6 * wA + .7, 2.6 * wA + .7]); tag(2);
        sh.cone(BODY, e, wc, 2.6 * wA + .65, 2.0 * wA + .55); tag(2);
        sh.cloth = 2; sh.cone(BODY, wc, e.map((v, i) => wc[i] + (wr[i] - v) * .07), 2.1 * wA + .65, 2.1 * wA + .65); tag(2); sh.cloth = FAB;
      }
      for (const [s0, e] of o.shirt || o.long || o.cami ? [] : sh._arms || []) {
        // 2026-11-21 使用者：肩膀很腫、像有墊肩 → 袖山貼著肩膀（原本從肩上 1.6 格、半徑粗一大圈開始），袖子只比手臂寬一點
        const m = s0.map((v, i) => v + (e[i] - v) * (o.over ? .78 : .45)), up = [s0[0] * .9, s0[1], s0[2] - .9], wo = o.over ? .7 : 0;   // 2026-11-26 袖山再低一點（肩膀不要鼓成泡泡袖）   // oversize：袖子到手肘、寬
        const tag = () => { sh.prims[sh.prims.length - 1].sleeve = 1; };   // 聊天黑影：袖子跟上臂走
        const sw = o.tee2 ? .55 : 0; sh.cone(BODY, up, s0, 2.3 * wA + wo, 2.6 * wA + .12 + wo); tag(); sh.cone(BODY, s0, m, 2.6 * wA + .15 + wo, 2.45 * wA + .3 + wo + sw); tag();   // 袖子直直的；白 T（tee2）袖口往外鬆開一點（不是往內收＝泡泡袖）
        sh.cloth = 2; sh.cone(BODY, m, m.map((v, i) => v + (e[i] - s0[i]) * .04), 2.45 * wA + .33 + wo + sw, 2.45 * wA + .33 + wo + sw); tag(); sh.cloth = FAB;   // 2026-11-26 袖口：只是一條車縫（不要鼓出來一圈）
      }
      // 下襬、圓領滾邊
      sh.cloth = 2;
      const last = o.shirt ? Array.from({ length: K }, (_, k) => { let q = null; for (const r of G) if (r && r[k]) q = r[k]; return q; }) : G.filter(Boolean).pop(), first = G.find(Boolean);
      if (last && last.every(Boolean)) sh.chain(BODY, last.concat([last[0]]).map(q => [q[0], q[1], q[2] + .1]), last.map(() => o.shirt ? RC + .15 : .5).concat([o.shirt ? RC + .15 : .5]));   // 襯衫的滾邊要比加粗的布再粗一點才看得到
      if (first && o.cami) {   // 細肩帶：上緣滾邊＋兩條細肩帶（上緣外側 → 越過肩膀 → 背後）
        sh.chain(BODY, first.filter(Boolean).concat([first.find(Boolean)]).map(q => [q[0], q[1], q[2] + .15]), first.filter(Boolean).map(() => .45).concat([.45]));
        for (const sd of [-1, 1]) {
          const x = sd * Math.max(4.2 * F(P.b, 'sh'), (2.4 + tor.cupr * .35)), pts = [];
          for (let z = top - .2; z < S; z += .8) { const q = rayHit(sh, [x, 25, z], [0, -1, 0]); if (q) pts.push([x, q[1] + .35, z]); }
          const yt = tor.yl(S) - 1, tq = rayHit(sh, [x, yt, S + 2.5], [0, 0, -1]); if (tq) pts.push([x, yt, tq[2] + .3]);
          for (let z = S - .5; z > top - 1; z -= .8) { const q = rayHit(sh, [x, -25, z], [0, 1, 0]); if (q) pts.push([x, q[1] - .35, z]); }
          if (pts.length > 1) sh.chain(BODY, pts, pts.map(() => .32));
        }
      }
      if (first && o.tee2) {   // 圓領羅紋：沿 U 形領口（前）＋後領一圈，貼在布面上
        const zt = S - 1.2, ring = [];
        for (let i = 0; i <= 16; i++) {
          const u = -1 + 2 * i / 16, x = u * (CREW_W + .2), z = zt - CREW_D * Math.sqrt(Math.max(0, 1 - u * u)) - .15;
          const hit = rayHit(sh, [x, 25, z], [0, -1, 0], (p) => !p.nip && !p.cloth && p.part !== 'armL' && p.part !== 'armR');
          if (hit) ring.push([x, hit[1] + RC + .25, z]);
        }
        if (ring.length > 1) sh.chain(BODY, ring, ring.map(() => .55));
        const back = first.filter((q, k) => q && Math.cos(2 * Math.PI * k / K) < -.1 && Math.abs(q[0]) < CREW_W + 1.6);
        if (back.length > 1) sh.chain(BODY, back, back.map(() => .5));
      } else if (first && !o.shirt && !o.cami) {   // V 領滾邊：兩邊 V 字的布邊（每一層開口旁第一個點）＋後領
        for (const sd of [-1, 1]) {
          const edge = [];
          for (const row of G) {
            if (!row) continue;
            let best = null;
            for (let k = 0; k < K; k++) { const q = row[k]; if (q && Math.sign(q[0]) === sd && Math.cos(2 * Math.PI * k / K) > .15 && row.some(r => !r) && (!best || Math.abs(q[0]) < Math.abs(best[0]))) best = q; }
            if (best && best[2] > vBotT - .9) edge.push([best[0], best[1] + .25, best[2]]);
          }
          if (edge.length > 1) sh.chain(BODY, edge, edge.map(() => .55));
        }
        const back = first.filter((q, k) => q && Math.cos(2 * Math.PI * k / K) < -.1 && Math.abs(q[0]) < NECK_W + 1.6);
        if (back.length > 1) sh.chain(BODY, back, back.map(() => .5));
      }
      sh.cloth = 0;
    }
    // 2026-11-21 衣櫃的衣服（使用者：畫她衣櫃裡的衣服）——下身：裙子（short／long／pencil 窄裙／pleat 百褶）、褲子（pants／shorts）。
    //   站著：裙子一圈圈從腰往下，每圈照身體（含兩條腿、不含手）的截面凸包往外，越下面越蓬；坐著：蓋在大腿上（跟著腿走）。
    //   褲子：骨盆一圈圈＋每條腿沿髖→膝→踝的管子（任何姿勢都跟著腿）。零件標 garm＝'bot'（脫衣動畫：往下脫）。
    function crossHull(sh, z, yc, f, K = 36) {   // 這個高度身體截面（f 篩零件）從外往中心打射線的點 → 凸包
      const cand = sh.prims.filter(p => p.mat === 0 && !p.cloth && f(p) && Math.abs(p.bc[2] + p.off[2] - z) <= p.br + .5), raw = [];
      if (!cand.length) return null;
      for (let k = 0; k < K; k++) {
        const t = 2 * Math.PI * k / K, dx = Math.sin(t), dy = Math.cos(t);
        for (let r = 22; r > 0; r -= .15) { const x = dx * r, y = yc + dy * r; let hit = false; for (const p of cand) if (primDist(p, x, y, z) < 0) { hit = true; break; } if (hit) { raw.push([x, y]); break; } }
      }
      return raw.length >= 3 ? hull2(raw) : null;
    }
    function hullOut(H, yc, dx, dy) { let best = 0; for (let i = 0; i < H.length; i++) { const A = H[i], B = H[(i + 1) % H.length], ex = B[0] - A[0], ey = B[1] - A[1], den = dx * ey - dy * ex; if (Math.abs(den) < 1e-9) continue; const ax = A[0], ay = A[1] - yc, u = (ax * ey - ay * ex) / den, v = (ax * dy - ay * dx) / den; if (u > 0 && v >= -1e-6 && v <= 1 + 1e-6) best = Math.max(best, u); } return best; }
    function ringCloth(sh, rings, RC, RR) {   // rings[j][k]＝點（null＝這裡沒有布）；直的、橫的都串起來
      const K = rings[0].length, runs = (pts) => { const out = []; let cur = []; for (const q of pts) { if (q) cur.push(q); else { if (cur.length > 1) out.push(cur); cur = []; } } if (cur.length > 1) out.push(cur); return out; };
      for (let k = 0; k < K; k++) for (const col of runs(rings.map(r => r[k]))) sh.chain(BODY, col, col.map(() => RC));
      for (const row of rings) { if (row.every(Boolean)) sh.chain(BODY, row.concat([row[0]]), row.map(() => RR).concat([RR])); else { const i0 = row.findIndex(q => !q), rot = row.slice(i0).concat(row.slice(0, i0)); for (const seg of runs(rot)) sh.chain(BODY, seg, seg.map(() => RR)); } }
    }
    function sittingLegs(sh) { const L = sh._legs || []; return L.length && L.some(([h, k]) => Math.abs(h[2] - k[2]) < Math.hypot(h[0] - k[0], h[1] - k[1])); }
    function skirtG(sh, P, doll, tor, kind) {
      const b = P.b, wT = F(b, 'thigh'), notArm = p => p.part !== 'armL' && p.part !== 'armR' && p.part !== 'head' && p.mat === 0;
      const top = tor.zW + 1.4, hemS = kind === 'long' ? P.knee - 6 + (tor.C - P.C) : kind === 'pencil' ? tor.C - 10 : kind === 'qipao' ? tor.C - 7 : tor.C - 8;
      if (sittingLegs(sh)) {   // 坐著：骨盆一圈＋蓋在每條大腿上的一片
        sh.cloth = (doll.wear && doll.wear.botFab) || 4;   /* 下身的布用另一個標記色（聊天黑影上深一點的灰，跟上衣分得開）；botFab 7＝半透明薄紗 */
        const H0 = crossHull(sh, tor.C + 1, tor.yl(tor.C), notArm); if (H0) { const cx = H0.reduce((a, q) => a + q[0], 0) / H0.length, cy = H0.reduce((a, q) => a + q[1], 0) / H0.length; sh.ell(BODY, [cx, cy, tor.C + 1.5], [9.6 * F(b, 'hip'), 7.2 * F(b, 'hip'), 4.2]); }
        for (const [hip, knee] of sh._legs || []) { const u = kind === 'long' ? .98 : kind === 'pencil' ? .7 : .62, m = hip.map((v, i) => v + (knee[i] - v) * u); sh.cone(BODY, [hip[0], hip[1], hip[2] + 1], m, 5.6 * wT + 1, (kind === 'pencil' ? 4.6 : 5.2) * wT + .9); }
        sh.cloth = 2; for (const [hip, knee] of sh._legs || []) { const u = kind === 'long' ? .98 : kind === 'pencil' ? .7 : .62, m = hip.map((v, i) => v + (knee[i] - v) * u), m2 = hip.map((v, i) => v + (knee[i] - v) * (u + .03)); sh.cone(BODY, m, m2, (kind === 'pencil' ? 4.7 : 5.3) * wT + .95, (kind === 'pencil' ? 4.7 : 5.3) * wT + .95); }
        sh.cloth = 0; return;
      }
      const K = 40, nz = Math.max(6, Math.round((top - hemS) / .8)), rings = [];
      const flare = { short: 2.4, long: 3.6, pleat: 2.8, pencil: .25, qipao: .25 }[kind] ?? 2.4;
      let prev = null;
      for (let j = 0; j <= nz; j++) {
        const z = top - (top - hemS) * j / nz, yc = tor.yl(Math.max(z, tor.C)) - .4, H = crossHull(sh, z, yc, notArm);
        if (!H) { if (prev) rings.push(prev.map(q => [q[0], q[1], z])); continue; }
        const f = j / nz, ease = .3 + flare * (kind === 'pencil' ? f : Math.pow(f, .8)), row = [];
        for (let k = 0; k < K; k++) { const t = 2 * Math.PI * k / K, dx = Math.sin(t), dy = Math.cos(t); let d = hullOut(H, yc, dx, dy) + ease; if (prev) { const pd = (prev[k][0] * dx + (prev[k][1] - yc) * dy); d = Math.max(d, pd - (kind === 'pencil' ? .25 : .05)); } row.push([dx * d, yc + dy * d, z]); }
        rings.push(row); prev = row;
      }
      if (rings.length < 2) return;
      if (kind === 'qipao') for (const row of rings) for (let k = 0; k < K; k++) if (Math.abs(Math.sin(2 * Math.PI * k / K)) > .93 && row[k][2] < hemS + 5) row[k] = null;   // 旗袍兩側開衩
      sh.cloth = (doll.wear && doll.wear.botFab) || 4;   /* 下身的布用另一個標記色（聊天黑影上深一點的灰，跟上衣分得開）；botFab 7＝半透明薄紗 */ ringCloth(sh, rings, .62, .5);
      sh.cloth = 2;
      sh.chain(BODY, rings[0].concat([rings[0][0]]).map(q => [q[0], q[1], q[2] - .2]), rings[0].map(() => .6).concat([.6]));   // 腰頭
      const L = rings[rings.length - 1].filter(Boolean); if (L.length > 1) sh.chain(BODY, L, L.map(() => .55));   // 下襬
      if (kind === 'pleat') for (let k = 0; k < K; k += 3) { const col = rings.slice(2).map(r => { const q = r[k], n = Math.hypot(q[0], q[1] - tor.yl(tor.C)) || 1; return [q[0] * 1.02, q[1] + (q[1] - tor.yl(tor.C)) / n * .25, q[2]]; }); sh.chain(BODY, col, col.map(() => .26)); }   // 百褶：一條條褶線
      sh.cloth = 0;
    }
    function pantsG(sh, P, doll, tor, kind) {
      const b = P.b, wT = F(b, 'thigh'), wC = F(b, 'calf'), fr = b.frame, knee_r = 2.75 * Math.min(wT, 1.08) * fr ** .3;
      const top = tor.zW + 1.2, bot = tor.C - .5, nz = Math.max(4, Math.round((top - bot) / .8)), K = 36, rings = [];
      for (let j = 0; j <= nz; j++) {   // 骨盆：腰到胯下一圈圈（只算軀幹，不含腿）
        const z = top - (top - bot) * j / nz, yc = tor.yl(Math.max(z, tor.C)) - .4, H = crossHull(sh, z, yc, p => !p.limb && p.part !== 'head' && p.mat === 0);
        if (!H) continue;
        const row = []; for (let k = 0; k < K; k++) { const t = 2 * Math.PI * k / K, dx = Math.sin(t), dy = Math.cos(t), d = hullOut(H, yc, dx, dy) + .35; row.push([dx * d, yc + dy * d, z]); }
        rings.push(row);
      }
      sh.cloth = (doll.wear && doll.wear.botFab) || 4;   /* 下身的布用另一個標記色（聊天黑影上深一點的灰，跟上衣分得開）；botFab 7＝半透明薄紗 */
      if (rings.length > 1) ringCloth(sh, rings, .62, .5);
      const legsDone = [];
      for (const [hip, knee, ankle] of sh._legs || []) {   // 每條腿：髖→膝→踝的管子
        const h2 = [hip[0], hip[1], hip[2] + 1.2];
        if (kind === 'shorts') { const m = hip.map((v, i) => v + (knee[i] - v) * .38); sh.cone(BODY, h2, m, 4.95 * wT + .55, 4.5 * wT + .7); legsDone.push([m, 4.5 * wT + .75]); }
        else { sh.cone(BODY, h2, knee, 4.95 * wT + .45, knee_r + .55); sh.ell(BODY, knee, [knee_r + .6, knee_r + .6, knee_r + .6]); const a2 = knee.map((v, i) => v + (ankle[i] - v) * .9); sh.cone(BODY, knee, a2, knee_r + .55, 1.55 * Math.min(wC, 1.1) * fr ** .5 + 1.1); legsDone.push([a2, 1.55 * Math.min(wC, 1.1) * fr ** .5 + 1.15]); }
      }
      sh.cloth = 2;
      if (rings.length) sh.chain(BODY, rings[0].concat([rings[0][0]]).map(q => [q[0], q[1], q[2] - .2]), rings[0].map(() => .6).concat([.6]));   // 褲頭
      for (const [m, r] of legsDone) sh.ell(BODY, m, [r, r, .5]);   // 褲口
      sh.cloth = 0;
    }
    // 2026-11-21 第二階段（使用者：繼續其他衣服）——情趣裝、睡衣的特殊件。布的標記色：8＝黑色情趣布、10＝絲襪（半透明深色）、2＝滾邊。
    function corsetG(sh, P, doll, tor, full) {   // 馬甲：腰身一圈圈緊貼（full＝到胸下、把胸托起來；不然只包腰＝束腰），前面交叉綁帶
      const top = full ? tor.zB - tor.cupr * .55 : tor.zB - tor.cupr * 1.15, bot = tor.C + 2.2, K = 36, rings = [];
      for (let z = top; z >= bot - .01; z -= .7) {
        const yc = tor.yl(z) - .4, H = crossHull(sh, z, yc, p => !p.limb && p.part !== 'head' && p.mat === 0 && !p.bust);
        if (!H) continue;
        const row = []; for (let k = 0; k < K; k++) { const t = 2 * Math.PI * k / K, dx = Math.sin(t), dy = Math.cos(t), d = hullOut(H, yc, dx, dy) + .18; row.push([dx * d, yc + dy * d, z]); }
        rings.push(row);
      }
      if (rings.length < 2) return;
      sh.cloth = 8; ringCloth(sh, rings, .55, .48);
      sh.cloth = 2;
      for (const row of [rings[0], rings[rings.length - 1]]) sh.chain(BODY, row.concat([row[0]]), row.map(() => .5).concat([.5]));
      const fr = rings.map(r => r[0]), lace = [];   // 前面綁帶：左右交叉
      for (let i = 0; i < fr.length; i++) { const q = fr[i], sd = i % 2 ? 1 : -1; lace.push([q[0] + sd * .9, q[1] + .45, q[2]]); }
      if (lace.length > 1) sh.chain(BODY, lace, lace.map(() => .22));
      sh.cloth = 0;
    }
    // 2026-11-22 使用者：情趣內衣——三角比基尼（小三角剛好擋住乳頭）＋三角褲（前後兩片三角、兩側綁帶）。黑色不透明（布 8）。
    //   上：見 bikiniTopG（橫帶在乳房下面、三角往上包到乳頭上方）；沒有托高、不集中（乳房照原本的形狀）。
    function bikiniTopG(sh, P, doll, tor) { const i0 = sh.prims.length; try { return bikiniTopRaw(sh, P, doll, tor); } finally { for (let i = i0; i < sh.prims.length; i++) sh.prims[i].bik = 'top'; } }   // bik：脫比基尼的動畫認得出哪幾片
    function bikiniTopRaw(sh, P, doll, tor) {
      // 2026-11-22 使用者更正穿法：橫的那條綁在乳房下面（肋骨上），三角布從那條往上包住乳房、尖端過乳頭。
      //   乳房小：看得到中間那段橫帶；乳房大：橫帶藏在乳房下面看不到，只看到兩片往上的三角。
      //   正面看：三角底邊＝乳房下緣（比帶子低的話，布從下緣往裡包到帶子）或帶子（小胸），往上收到乳頭上方的尖端。
      //   不會做那麼大片、兩片不會連在一起（使用者）：底邊寬度有上限、內側角離中線留空；兩邊微微外凸（布撐在圓的乳房上），在乳頭那個高度剛好蓋住乳暈。
      // 身體中線：姿勢位移（站姿重心偏一邊），穿衣服時記在 sh._dressOff
      const X0 = (sh._dressOff || [0])[0];
      const r = tor.cupr, isB = p => p.bust && !p.nip, notB = p => !p.bust && !p.limb && p.mat === 0, ST = .4, EXP = .65;
      const nips = sh.prims.filter(p => p.nip === 2 && p.k === 0 && !p.limb).map(p => [p.c[0] + p.off[0], p.c[1] + p.off[1], p.c[2] + p.off[2]]);
      const arOf = s => { const a = (sh.areolaStamps || []).filter(q => Math.sign(q.q[0]) === s).map(q => q.ar); return a.length ? Math.max(...a) : 1.6; };
      const front = (x, z, f) => rayHit(sh, [x, 30, z], [0, -1, 0], f, 50, .1);
      const breastFront = (x, z) => { const qB = front(x, z, isB); if (!qB) return null; const qA = front(x, z, notB); return !qA || qB[1] >= qA[1] - .05 ? qB : null; };
      const zu = tor.zB - r * .95;   // 乳房下面、肋骨上的橫帶高度
      const T = {};
      sh.cloth = 8;
      for (const s of [-1, 1]) {
        const n = nips.find(q => Math.sign(q[0] - X0) === s); if (!n) continue;
        const ar = arOf(s), dn = Math.abs(n[0] - X0);
        let bot = n[2]; for (let z = n[2]; z > n[2] - r * 3; z -= .2) { if (breastFront(n[0], z)) bot = z; else break; }   // 乳頭正下方，乳房看得到的最低點
        // 2026-11-22 使用者：長邊沒那麼長，剛好蓋到乳頭 → 尖端只到乳暈上緣上面一點；乳頭那一段用一個剛好包住乳暈的圓撐開（布撐在乳暈上）
        const zb = Math.min(zu, bot - .1), cov = ar * 1.0 + .15;
        const hb = Math.max(cov * 1.1, Math.min(r * .56, dn - 1.2));
        const za = n[2] + cov * 1.3 + .2;
        const xa = n[0];
        // 外形＝尖端、剛好包住乳暈的圓、底邊兩角這幾點的凸包：兩邊是直的斜邊（切過乳暈的圓），不會在乳暈那裡鼓一包
        const pts = [[0, za], [hb, zb], [-hb, zb]]; for (let a = 0; a < 360; a += 10) pts.push([cov * Math.cos(a * Math.PI / 180), n[2] + cov * Math.sin(a * Math.PI / 180)]);
        const rightHull = (() => { const R = pts.filter(q => q[0] >= -1e-6).sort((a, b) => a[1] - b[1]), H = [];   // 右半邊的外緣（x 對 z 的上凸包）
          for (const q of R) { while (H.length >= 2) { const [o, a] = [H[H.length - 2], H[H.length - 1]]; if ((a[1] - o[1]) * (q[0] - o[0]) - (a[0] - o[0]) * (q[1] - o[1]) >= 0) H.pop(); else break; } H.push(q); } return H; })();
        const cxAt = () => n[0];
        const half = (z) => { if (z < zb || z > za) return 0; for (let i = 0; i + 1 < rightHull.length; i++) { const [a, b] = [rightHull[i], rightHull[i + 1]]; if (z >= a[1] && z <= b[1]) return a[0] + (b[0] - a[0]) * (z - a[1]) / Math.max(1e-6, b[1] - a[1]); } return 0; };
        const inTri = (x, z) => z >= zb && z <= za && Math.abs(x - cxAt(z)) <= half(z);
        // 布貼在看得到的乳房上；乳房下緣以下只有在橫帶上面（小胸：肋骨上那一小段）才貼——大胸的布順著乳房圓圓的下緣包進去，不是一刀切平
        const at = (x, z) => breastFront(x, z) || (z >= zu - .2 ? front(x, z, null) : null), low = {};
        for (let z = zb; z <= za + 1e-6; z += ST) for (let x = n[0] - hb - .2; x <= n[0] + hb + .2; x += ST) {
          if (!inTri(x, z)) continue;
          const p = at(x, z); if (!p) continue;
          sh.ell(BODY, [x, p[1] + .3, z], [.5, .45, .5]);
          const k = Math.round(x / ST); if (low[k] == null || z < low[k]) low[k] = z;
        }
        const edge = [], put = (x, z) => { const p = at(x, z); if (p) edge.push([x, p[1] + .42, z]); };   // 邊緣滾一圈（細）：兩斜邊＋順著下緣
        for (let z = za; z >= zb - 1e-6; z -= .35) put(cxAt(z) - half(z), z);
        for (const k of Object.keys(low).map(Number).sort((a, b) => a - b)) put(k * ST, low[k]);
        for (let z = zb; z <= za + 1e-6; z += .35) put(cxAt(z) + half(z), z);
        if (edge.length > 1) sh.chain(BODY, edge, edge.map(() => .2));
        const ap = breastFront(xa, za) || front(xa, za, null);
        T[s] = { n, za, xa, apexY: ap ? ap[1] : n[1] };
      }
      if (!T[-1] || !T[1]) { sh.cloth = 0; return; }
      // 繞頸細繩：尖端 → 沿胸口往上斜到脖子側面 → 脖子後面
      const nx = 2.4, nz = tor.S + 2.2, nb = p => !p.limb && p.mat === 0;
      for (const s of [-1, 1]) {
        const t = T[s], pts = [[t.xa, t.apexY + .4, t.za]], ex = X0 + s * nx;
        for (let u = .15; u <= 1.001; u += .15) { const x = t.xa + (ex - t.xa) * u, z = t.za + (nz - t.za) * u, p = rayHit(sh, [x, 30, z], [0, -1, 0], nb, 50, .1); if (p) pts.push([x, p[1] + .3, z]); }
        const bx = X0 + s * nx * .7, bq = rayHit(sh, [bx, -25, nz + .4], [0, 1, 0], nb, 50, .1); if (bq) pts.push([bx, bq[1] - .3, nz + .4]);
        if (pts.length > 1) sh.chain(BODY, pts, pts.map(() => .2));
      }
      // 橫帶：貼著肋骨繞一圈（不貼乳房）——乳房大時被乳房擋住，自然看不到中間那段
      { const R = []; for (let a = 0; a <= 360; a += 8) { const th = a * Math.PI / 180, dx = Math.sin(th), dy = Math.cos(th), yc = tor.yl(zu) - 1, p = rayHit(sh, [X0 + dx * 22, yc + dy * 22, zu], [-dx, -dy, 0], notB, 40, .1); if (p) R.push([p[0] + dx * .3, p[1] + dy * .3, zu]); }
        if (R.length > 2) sh.chain(BODY, R, R.map(() => .24)); }
      sh.cloth = 0;
    }
    function bikiniBotG(sh, P, doll, tor) {
      const X0 = (sh._dressOff || [0])[0];   // 身體中線（姿勢位移）
      const C = tor.C, zc = C - 1.2, zf = C + 6.2, zk = zf + .15;   // 胯下、前片上緣、兩側綁帶的高度
      const f = p => !p.limb && p.mat === 0 && p.part !== 'legs' && !p.bust;   // 不貼到垂到前面來的乳房
      const surf = (x, z, back) => { const q = rayHit(sh, [X0 + x, back ? -25 : 25, z], [0, back ? 1 : -1, 0], f, 50, .1); return q ? q[1] : null; };
      const ST = .4, i00 = sh.prims.length;
      // 零件標 pk（跟綁帶丁字褲一樣，脫的動畫照這個拉開兩側的結、抓前片抽出來）：front 前片／edge 滾邊／back 後片／str 細帶／bow 蝴蝶結；pside 哪一邊
      const tag = (from, pk, side = 0) => { for (let i = from; i < sh.prims.length; i++) if (!sh.prims[i].pk) { sh.prims[i].pk = pk; sh.prims[i].pside = side; } };
      sh.cloth = 8;
      // 前片：上緣寬（到髖骨內側）往下收成窄窄的胯下（像三角褲：兩邊直直斜下來）；後片包住一半屁股
      const hwF = (z) => { const u = Math.max(0, Math.min(1, (z - zc) / (zf - zc))); return 1.3 + 5.2 * Math.pow(u, 1.25); };
      const hwB = (z) => { const u = Math.max(0, Math.min(1, (z - zc) / (zf - zc))); return 1.3 + 5.6 * Math.pow(u, .9); };
      for (const [back, hw] of [[false, hwF], [true, hwB]]) {
        const sg = back ? -1 : 1; let j = sh.prims.length;
        for (let z = zc; z <= zf + 1e-6; z += ST) { const h = hw(z); for (let x = -h; x <= h + 1e-6; x += ST) { const y = surf(x, z, back); if (y !== null) sh.ell(BODY, [X0 + x, y + sg * .3, z], [.5, .45, .5]); } }
        tag(j, back ? 'back' : 'front'); j = sh.prims.length;
        for (const sd of [-1, 1]) { const L = []; for (let z = zc; z <= zf + 1e-6; z += .5) { const x = sd * hw(z), y = surf(x, z, back); if (y !== null) L.push([X0 + x, y + sg * .42, z]); } if (L.length > 1) sh.chain(BODY, L, L.map(() => .2)); }
        const top = []; for (let x = -hw(zf); x <= hw(zf) + 1e-6; x += .5) { const y = surf(x, zf, back); if (y !== null) top.push([X0 + x, y + sg * .42, zf]); } if (top.length > 1) sh.chain(BODY, top, top.map(() => .22));
        tag(j, back ? 'back' : 'edge');
      }
      // 胯下：前後片在底下接起來（從正下方往上打）
      { const pts = []; for (let y = 3; y >= -3; y -= .6) { const q = rayHit(sh, [X0, y, zc - 8], [0, 0, 1], f, 12, .1); if (q) pts.push([X0, y, q[2] - .25]); } if (pts.length > 1) sh.chain(BODY, pts, pts.map(() => .6)); tag(i00, 'back'); }
      // 兩側綁帶：前片上角 → 繞過髖部 → 後片上角；髖部一個小蝴蝶結、兩條帶尾
      for (const sd of [-1, 1]) {
        let j = sh.prims.length; const pts = [], fy = surf(sd * hwF(zf), zf, false), by = surf(sd * hwB(zf), zf, true);
        if (fy !== null) pts.push([X0 + sd * hwF(zf), fy + .4, zf]);
        for (let a = 40; a <= 140.01; a += 10) { const th = a * Math.PI / 180, dx = sd * Math.sin(th), dy = Math.cos(th), yc = tor.yl(zk) - 1, q = rayHit(sh, [X0 + dx * 22, yc + dy * 22, zk], [-dx, -dy, 0], f, 40, .1); if (q) pts.push([q[0] + dx * .3, q[1] + dy * .3, zk]); }
        if (by !== null) pts.push([X0 + sd * hwB(zf), by - .4, zf]);
        if (pts.length > 1) sh.chain(BODY, pts, pts.map(() => .22));
        tag(j, 'str', sd); j = sh.prims.length;
        const side = pts[Math.floor(pts.length / 2)];
        if (side) { const k = [side[0] + sd * .4, side[1] + .3, side[2]]; sh.ell(BODY, k, [.45, .45, .45]); for (const up of [1, -1]) sh.ell(BODY, [k[0] + sd * .35, k[1] + .3, k[2] + up * .7], [.4, .35, .65]); sh.cone(BODY, k, [k[0] + sd * .7, k[1] + .3, k[2] - 2.6], .18, .16); sh.cone(BODY, k, [k[0] + sd * .15, k[1] + .4, k[2] - 2.3], .18, .16); }
        tag(j, 'bow', sd);
      }
      for (let i = i00; i < sh.prims.length; i++) sh.prims[i].bik = 'bot';
      sh.cloth = 0;
    }
    function stockingsG(sh, P, doll, tor, hidBand = false) {   // 大腿襪：照腿本身的零件放大一圈（任何體型、姿勢都包得住）——膝蓋以下全部、大腿從膝蓋往上 55%；上緣一圈黑色蕾絲口
      const legs = sh._legs || [], src = sh.prims.filter(p => p.part === 'legs' && !p.cloth && p.mat === 0 && (p.k === 0 || p.k === 1));
      const cut = {};
      for (const [hip, knee, , side] of legs) cut[side > 0 ? 1 : -1] = { hip, knee };
      const keep = (q) => { const L = cut[q[0] >= 0 ? 1 : -1]; if (!L) return false; const { hip, knee } = L, d = [knee[0] - hip[0], knee[1] - hip[1], knee[2] - hip[2]], l2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1, u = ((q[0] - hip[0]) * d[0] + (q[1] - hip[1]) * d[1] + (q[2] - hip[2]) * d[2]) / l2; return u > .45; };
      for (const p of src) {
        const q = [p.bc[0] + p.off[0], p.bc[1] + p.off[1], p.bc[2] + p.off[2]]; if (!keep(q)) continue;
        const c = Object.assign({}, p, { cloth: 10, limb: 0 });
        if (p.k === 0) { c.r = p.r.map(v => v + .14); c.br = p.br + .14; } else { c.ra = p.ra + .14; c.rb = p.rb + .14; c.br = p.br + .14; }
        sh.prims.push(c);
      }
      sh.cloth = 8;
      if (!hidBand) for (const [hip, knee] of legs) { const b = P.b, wT = F(b, 'thigh'), up = knee.map((v, i) => v + (hip[i] - v) * .53), up2 = knee.map((v, i) => v + (hip[i] - v) * .6); sh.cone(BODY, up, up2, 4.65 * wT + .35, 4.75 * wT + .35); }
      sh.cloth = 0;
    }
    function garterG(sh, P, doll, tor) {   // 吊襪帶：腰上一圈黑帶，每條腿前面、側面各一條帶子拉到襪口
      const z = tor.C + 3.2, yc = tor.yl(tor.C) - .4, H = crossHull(sh, z, yc, p => !p.limb && p.part !== 'head' && p.mat === 0), K = 32, row = [];
      if (H) for (let k = 0; k < K; k++) { const t = 2 * Math.PI * k / K, dx = Math.sin(t), dy = Math.cos(t), d = hullOut(H, yc, dx, dy) + .25; row.push([dx * d, yc + dy * d, z]); }
      sh.cloth = 8;
      if (row.length) { sh.chain(BODY, row.concat([row[0]]), row.map(() => .7).concat([.7])); sh.chain(BODY, row.concat([row[0]]).map(q => [q[0], q[1], q[2] - .9]), row.map(() => .55).concat([.55])); }
      for (const [hip, knee] of sh._legs || []) {
        const up = knee.map((v, i) => v + (hip[i] - v) * .58), s = Math.sign(hip[0]) || 1;
        for (const [ox, oy] of [[0, 1], [s * .9, .2]]) {   // 前面、外側
          const p0 = [hip[0] * .8 + ox * 3, (H ? yc : hip[1]) + oy * 6, z - .6], p1 = [up[0] + ox * 3.2, up[1] + oy * 4.2, up[2]];
          const pts = []; for (let t = 0; t <= 1.001; t += .25) pts.push(p0.map((v, i) => v + (p1[i] - v) * t));
          sh.chain(BODY, pts, pts.map(() => .22));
        }
      }
      sh.cloth = 0;
    }
    function apronG(sh, P, doll, tor) {   // 圍裙：腰到大腿中段前面一片（貼著身體正面），腰帶繞到背後
      const zt = tor.zW + 1.6, zb = tor.C - 7, hw = 6.2 * F(P.b, 'hip');
      sh.cloth = 1;
      for (let z = zt; z >= zb; z -= .6) {
        const w = hw * (1 + .25 * (zt - z) / (zt - zb)), row = [];
        for (let x = -w; x <= w + .01; x += .6) { const q = rayHit(sh, [x, 25, z], [0, -1, 0], p => p.mat === 0 && p.part !== 'armL' && p.part !== 'armR', 50, .12); if (q) row.push([x, q[1] + .5, z]); }
        if (row.length > 1) sh.chain(BODY, row, row.map(() => .5));
      }
      sh.cloth = 2;
      const yc = tor.yl(tor.zW) - .4, H = crossHull(sh, zt, yc, p => !p.limb && p.part !== 'head' && p.mat === 0), K = 32, band = [];
      if (H) { for (let k = 0; k < K; k++) { const t = 2 * Math.PI * k / K, dx = Math.sin(t), dy = Math.cos(t), d = hullOut(H, yc, dx, dy) + .5; band.push([dx * d, yc + dy * d, zt]); } sh.chain(BODY, band.concat([band[0]]), band.map(() => .45).concat([.45])); }
      sh.cloth = 0;
    }
    function collarG(sh, P, doll, tor, mandarin) {   // 項圈（黑）／旗袍立領
      const z0 = tor.S + (mandarin ? .6 : 1.6), yc = tor.yl(tor.S) + .2, K = 28;
      sh.cloth = mandarin ? 2 : 8;
      for (const dz of mandarin ? [0, .7, 1.4] : [0, .5]) {
        const z = z0 + dz, H = crossHull(sh, z, yc, p => !p.limb && p.mat === 0 && p.part !== 'armL' && p.part !== 'armR');
        if (!H) continue; const row = []; for (let k = 0; k < K; k++) { const t = 2 * Math.PI * k / K, dx = Math.sin(t), dy = Math.cos(t), d = hullOut(H, yc, dx, dy) + .3; row.push([dx * d, yc + dy * d, z]); }
        sh.chain(BODY, row.concat([row[0]]), row.map(() => .45).concat([.45]));
      }
      sh.cloth = 0;
    }
    function earsG(sh, P, doll, tor) {   // 貓耳（髮色）：頭頂兩側各一個三角
      const hs = P.b.head, top = tor.zc + P.head_h / 2 - .3, yc = tor.yl(tor.zc);
      for (const s of [-1, 1]) { const base = [s * 3.6 * hs, yc - .3, top - .8], tip = [s * 4.9 * hs, yc - .6, top + 3.6]; sh.cone(HAIR, base, tip, 1.9, .25); }
    }
    // 2026-11-22 使用者：衣服全部往右偏一點、左邊像破掉——站姿把整個身體挪了 sh.off（重心放一隻腳），衣服用射線量到的已經是挪過的位置，
    //   做出來的零件又被加一次 sh.off＝挪兩次。做衣服時 sh.off 先歸零；照手腳關節做的部分（袖子、褲管）把關節換成挪過的位置。
    function dress(sh, P, doll, tor) {
      // 2026-11-22（使用者：全部衣服往右偏一點，左邊像破掉）：衣服的點都是從身體表面、關節算出來的世界座標，
      //   推進去又被加一次姿勢位移 sh.off（站姿重心偏右 .9）→ 衣服整件往右偏。穿衣服時 off 歸零；
      //   手腳關節各自記下當時的 off（站姿：手有 off、腳沒有），換成世界座標再給衣服用。
      const O = sh.off || [0, 0, 0], arms = sh._arms, legs = sh._legs;
      const mv = (q, o) => q && (o ? [q[0] + o[0], q[1] + o[1], q[2] + o[2]] : q);
      sh._arms = arms && arms.map(([a, b, c, o]) => [mv(a, o), mv(b, o), mv(c, o), [0, 0, 0]]);
      sh._legs = legs && legs.map(([a, b, c, sd, o]) => [mv(a, o), mv(b, o), mv(c, o), sd, [0, 0, 0]]);
      sh.off = [0, 0, 0]; sh._offZeroed = 1; sh._dressOff = O;   // _dressOff：身體中線在哪（以中線為準的衣服要用）
      try { return dressRaw(sh, P, doll, tor); } finally { sh.off = O; sh._offZeroed = 0; sh._dressOff = null; sh._arms = arms; sh._legs = legs; if (doll.wear && (doll.wear.extras || []).includes('ears')) earsG(sh, P, doll, tor); }
    }
    function dressRaw(sh, P, doll, tor) {
      const c = String(doll.cloth || '');
      // 2026-11-19 聊天黑影：內衣（胸罩）的零件標 under，外衣疊在上面時分層畫（灰色半透明）
      const under = (f) => { const i0 = sh.prims.length; f(); for (let i = i0; i < sh.prims.length; i++) sh.prims[i].under = 1; };
      const garm = (tag, f) => { const i0 = sh.prims.length; f(); for (let i = i0; i < sh.prims.length; i++) sh.prims[i].garm = tag; };
      // 2026-11-21 衣櫃的衣服：doll.wear＝{ top: tee／crop／over／cami／long／shirt, bottom: short／long／pencil／pleat／pants／shorts, dress: 上衣下襬到腰 }
      if (doll.wear) {
        const w = doll.wear;
        if (doll.underBra) under(() => bra(sh, P, doll, tor));
        const t = w.top, kneeZ = P.knee + (tor.C - P.C);
        if (t === 'corset' || t === 'corsetFull') garm('top', () => corsetG(sh, P, doll, tor, t === 'corsetFull'));
        else if (t === 'robe') garm('top', () => { tee(sh, P, doll, tor, { shirt: true, open: true, loose: .7, hemZ: kneeZ - 2, fab: w.fab }); sh.cloth = 2; const z = tor.zW, yc = tor.yl(z) - .4, H = crossHull(sh, z, yc, p => !p.limb && p.part !== 'head' && p.mat === 0); if (H) { const row = []; for (let k = 0; k < 32; k++) { const a = 2 * Math.PI * k / 32, dx = Math.sin(a), dy = Math.cos(a), d = hullOut(H, yc, dx, dy) + 1.5; row.push([dx * d, yc + dy * d, z]); } sh.chain(BODY, row.concat([row[0]]), row.map(() => .55).concat([.55])); } sh.cloth = 0; });   // 睡袍：長到膝蓋、前面敞開、寬，腰帶
        else if (t === 'teddy') garm('top', () => tee(sh, P, doll, tor, { cami: true, hemZ: tor.C + .6, fab: 8 }));   // 連身情趣衣：細肩帶、高衩到胯下
        else if (t === 'openShirt') garm('top', () => tee(sh, P, doll, tor, { shirt: true, open: true, fab: w.fab }));
        else if (t === 'qipao') garm('top', () => { tee(sh, P, doll, tor, { hemZ: tor.zW - .6, fab: w.fab }); collarG(sh, P, doll, tor, true); });
        else if (t === 'bikini') garm('top', () => bikiniTopG(sh, P, doll, tor));
        else if (t) garm('top', () => tee(sh, P, doll, tor, { tee2: t === 'tee' && !!w.white && !w.fab, shirt: t === 'shirt', crop: t === 'crop', over: t === 'over', cami: t === 'cami', long: t === 'long', fab: w.fab, hemZ: w.dress ? tor.zW - .6 : w.bottom && t !== 'over' && t !== 'crop' ? tor.zW + .3 : undefined }));   // 有下身：上衣紮進腰裡（oversize、短版不紮）
        if (w.bottom === 'bikini') garm('bot', () => bikiniBotG(sh, P, doll, tor));
        else if (w.bottom) garm('bot', () => (w.bottom === 'pants' || w.bottom === 'shorts' ? pantsG : skirtG)(sh, P, doll, tor, w.bottom));
        for (const x of w.extras || []) {
          if (x === 'stockings') garm('bot', () => stockingsG(sh, P, doll, tor, w.bottom && w.bottom !== 'shorts'));   // 裙子、長褲蓋住襪口：不畫蕾絲口（不然從裙子底下刺出來）
          else if (x === 'garter') garm('bot', () => garterG(sh, P, doll, tor));
          else if (x === 'apron') garm('top', () => apronG(sh, P, doll, tor));
          else if (x === 'collar') garm('top', () => collarG(sh, P, doll, tor, false));
          else if (x === 'ears' && !sh._offZeroed) earsG(sh, P, doll, tor);   // 有 sh.off 時在 dress 外面（照頭的位置）才畫
        }
        return;
      }
      if (doll.underBra && c !== 'bra') under(() => bra(sh, P, doll, tor));   // pt78u：外衣裡面穿胸罩
      if (c.startsWith('napkin')) napkin(sh, P, doll, tor, c.split('_')[1] || 'bell');
      else if (c === 'bra') under(() => bra(sh, P, doll, tor));
      else if (c === 'tee') tee(sh, P, doll, tor, { tee2: true });   // 2026-11-26 預設白 T：布不包手臂（肩膀不要鼓成泡泡袖）
      else if (c === 'shirt') tee(sh, P, doll, tor, { shirt: true });
    }

    // 2026-10-30 pt31u：下身第一批——陰毛（strip 一條線／triangle 三角形／none）、陰唇（line 一線／butterfly 蝴蝶唇）、褲子 lace_thong 蕾絲丁字褲。
    // 跟布一樣是「部位標記色」圖層：陰毛 PUBIC_RGB（前端換成髮色）、陰唇 LABIA_RGB、蕾絲 LACE_RGB／LACE_LO_RGB、褲頭 BAND_RGB。
    const PUBICS = ['strip', 'triangle'], LABIAS = ['line', 'butterfly', 'line_open', 'butterfly_open'], PANTS = ['lace_thong'];   // 2026-10-31：*_open＝打開（露出紅色內裡＋深紅小口）
    const PUBIC_RGB = [255, 0, 255], LABIA_RGB = [255, 255, 0], LACE_RGB = [0, 255, 255], LACE_LO_RGB = [0, 170, 170], BAND_RGB = [255, 128, 0], OPEN_RGB = [255, 0, 0], HOLE_RGB = [128, 0, 0], PUBIC_EDGE_RGB = [192, 0, 192];   // 打開：內裡 #F00、小口 #800000
    /** 2026-11-03 趴跪翹臀：陰唇在世界座標從正後方（−y 往 +y）打射線貼在胯下最後面的表面，正對後方。
     *  (x, z) 照站姿 groin 的參數：z 從 C 往上＝往陰蒂那端，這裡對應世界往下（趴著時陰蒂在下、肛門在上）。zv＝胯下中心的世界高度。 */
    function labiaBack(sh, doll, C, zv) {
      const wz = z => zv - (z - C), surf = (x, z) => { for (let k = 0; k < 500; k++) { const y = -40 + k * .1; if (bodyDist(sh, x, y, wz(z)) < 0) return y; } return null; };
      const patch = (x, z, r, d) => { const y = surf(x, z); if (y !== null) sh.ell(BODY, [x, y - d, wz(z)], [r, .35, r]); };
      const flat = (x, z, r, d) => { const y = surf(x, z); if (y !== null) sh.ell(BODY, [x, y - d, wz(z)], [r, .2, r]); };
      const lab = String(doll.labia || ''), lOpen = lab.endsWith('_open'), lStyle = lab.replace('_open', '');
      if (lStyle !== 'line' && lStyle !== 'butterfly') return;
      if (!lOpen) {
        sh.cloth = 6;
        for (let z = C + 2.8; z >= C - .4; z -= .4) patch(0, z, .38, .35);
        if (lStyle === 'butterfly') for (const sx of [-1, 1]) for (let z = C + 1.6; z >= C - .2; z -= .45) patch(sx * .55, z, .55, .45);
      } else {
        const zt = C + 3.4, zb = C + .1, W = lStyle === 'butterfly' ? .95 : .8, hwAt = z => { const u = Math.min(1, Math.max(0, (zt - z) / (zt - zb))); return W * Math.sin(Math.PI * u ** 1.25) ** .7; };
        { const zc = (zt + zb) / 2 - .2, ys = surf(0, zc); if (ys !== null) { sh.carve = 1; sh.ell(BODY, [0, ys + .35, wz(zc)], [W * .95, 1.6, (zt - zb) / 2]); sh.carve = 0; } }   // 往前（+y）挖
        sh.cloth = 6;
        for (let z = zt; z >= zb - 1e-6; z -= .3) { const hw = hwAt(z); for (const sx of [-1, 1]) flat(sx * (hw + .12), z, .3, .16); }
        if (lStyle === 'butterfly') for (const sx of [-1, 1]) for (let z = C + 1.7; z >= C - .1; z -= .4) { const hw = hwAt(z); flat(sx * (hw + .55), z, .5, .16); }
      }
      sh.cloth = 0;
    }
    function groin(sh, P, doll, tor) {
      // 2026-11-22：姿勢位移 sh.off（站姿重心偏一邊）——放零件的座標是身體座標（推進去會再加 off），探身體表面要換到世界座標，不然左右兩邊探到的表面不對稱
      const O = sh.off || [0, 0, 0], bD = (x, y, z) => bodyDist(sh, x + O[0], y + O[1], z + O[2]), tD = (x, y, z) => torsoD(sh, x + O[0], y + O[1], z + O[2]);
      const C = tor.C, surf = (x, z, back = false) => { for (let k = 0; k < 300; k++) { const y = back ? -20 + k * .1 : 20 - k * .1; if (bD(x, y, z) < 0) return y; } return null; };
      const patch = (x, z, r, d = .25) => { const y = surf(x, z); if (y !== null) sh.ell(BODY, [x, y + d, z], [r, .35, r]); };
      const gap = 1.2;   // 兩腿之間的胯下最低點（約 C）
      const lab = String(doll.labia || ''), lOpen = lab.endsWith('_open'), lStyle = lab.replace('_open', '');
      if (!lOpen && (lStyle === 'line' || lStyle === 'butterfly')) {
        sh.cloth = 6;
        for (let z = C + 2.8; z >= C - .4; z -= .4) patch(0, z, .38, .35);
        if (lStyle === 'butterfly') for (const sx of [-1, 1]) for (let z = C + 1.6; z >= C - .2; z -= .45) patch(sx * .55, z, .55, .45);
      }
      if (lOpen && (lStyle === 'line' || lStyle === 'butterfly')) {
        const flat = (x, z, r, d) => { const y = surf(x, z); if (y !== null) sh.ell(BODY, [x, y + d, z], [r, .2, r]); };   // 貼平皮膚（薄片），斜看不會凸出來
        // 2026-10-31：打開——細縫往兩邊撐開成細長橢圓：外緣陰唇色、裡面紅色內裡、下三分之一一個深紅小口
        const zt = C + 3.4, zb = C + .1, W = lStyle === 'butterfly' ? .95 : .8, hwAt = z => { const u = Math.min(1, Math.max(0, (zt - z) / (zt - zb))); return W * Math.sin(Math.PI * u ** 1.25) ** .7; };   // 上尖下圓的杏仁形，最寬在偏下
        {   // 真的挖一個往內凹的洞：從正面看是開口，側面只是平的皮膚
          const zc = (zt + zb) / 2 - .2, ys = surf(0, zc);
          if (ys !== null) { sh.carve = 1; sh.ell(BODY, [0, ys - .35, zc], [W * .95, 1.6, (zt - zb) / 2]); sh.carve = 0; }
        }
        sh.cloth = 6;
        for (let z = zt; z >= zb - 1e-6; z -= .3) { const hw = hwAt(z); for (const sx of [-1, 1]) flat(sx * (hw + .12), z, .3, .16); }
        if (lStyle === 'butterfly') for (const sx of [-1, 1]) for (let z = C + 1.7; z >= C - .1; z -= .4) { const hw = hwAt(z); flat(sx * (hw + .55), z, .5, .16); }   // 小陰唇往外翻開
      }
      if (doll.pubic === 'strip' || doll.pubic === 'triangle') {
        // 2026-10-31：陰毛重做——貼平皮膚的薄片（不凸出）；中間 PUBIC_RGB（密、前端畫一根根毛紋、透一點皮膚）、外緣 PUBIC_EDGE_RGB（稀疏、往外淡掉）
        // 三角形：倒三角、上緣兩肩圓弧；一條線：窄長條、下端收尖
        const tri = doll.pubic === 'triangle', z0 = C + (tri ? 2.7 : 3.0), z1 = C + (tri ? 7.0 : 7.2);
        const hwAt = z => { let hw = tri ? .55 + (z - z0) * .74 : .72 * Math.min(1, .45 + (z - z0) / 2); if (tri && z > z1 - 1.6) hw *= Math.sqrt(Math.max(0, 1 - ((z - (z1 - 1.6)) / 1.7) ** 2)); return hw; };
        const flat = (x, z, r) => { const y = surf(x, z); if (y !== null) sh.ell(BODY, [x, y + .1, z], [r, .2, r]); };
        for (let z = z0; z <= z1 + 1e-6; z += .3) {
          const hw = hwAt(z), ew = tri ? .8 : .35;
          for (let x = -hw; x <= hw + 1e-6; x += .3) {
            const edge = Math.abs(x) > hw - ew || z > z1 - .7 || z < z0 + .45;
            sh.cloth = edge ? 11 : 5; flat(x, z, .3);
          }
        }
      }
      if (doll.pants === 'tie_thong') {
        // 2026-11-19 聊天黑影（使用者：丁字褲要做好，不是一個三角形）：綁帶丁字褲——
        //   前片：貼著身體、上寬下窄、兩側往內彎的腿口弧線，往下包住胯下接到背後細繩；腿口滾邊；
        //   兩側細帶從前片上角繞過髖部到背後，髖部各一個蝴蝶結＋兩條垂下的帶尾（脫的時候拉開的就是這個）。
        //   零件標 pk：front 前片／edge 滾邊／str 細帶／bow 蝴蝶結／back 背後；side：−1 右、＋1 左（脫的動畫用）。
        const zb = C + 7.4, zc = C - gap, i0 = sh.prims.length;
        // 只貼軀幹表面（不貼到插腰的手、坐著時的大腿上）
        const surf = (x, z, back = false) => { for (let k = 0; k < 300; k++) { const y = back ? -20 + k * .1 : 20 - k * .1; if (tD(x, y, z) < 0) return y; } return null; };
        const patch = (x, z, r, d = .25) => { const y = surf(x, z); if (y !== null) sh.ell(BODY, [x, y + d, z], [r, .35, r]); };
        const tag = (from, pk, side = 0) => { for (let i = from; i < sh.prims.length; i++) if (!sh.prims[i].pk) { sh.prims[i].pk = pk; sh.prims[i].pside = side; } };
        // 腿口弧線（不是三角形）：上面寬到髖骨、往下先寬寬地下來，靠近胯下才圓弧收進去（像內褲）
        const hwAt = (z) => { const t = Math.max(0, Math.min(1, (z - zc) / (zb - zc))); return 1.5 + 5.6 * (1 - Math.pow(1 - t, 1.9)); };
        sh.cloth = 7;
        for (let z = zb - .3; z >= zc; z -= .45) { const hw = hwAt(z); for (let x = -hw; x <= hw + 1e-6; x += .5) patch(x, z, .5, .3); }
        tag(i0, 'front');
        let j = sh.prims.length;
        sh.cloth = 8;   // 腿口滾邊、褲頭上緣
        for (const sd of [-1, 1]) { const e = []; for (let z = zb - .2; z >= zc; z -= .6) { const x = sd * hwAt(z), y = surf(x, z); if (y !== null) e.push([x, y + .4, z]); } if (e.length > 1) sh.chain(BODY, e, e.map(() => .28)); }
        { const e = []; for (let x = -hwAt(zb); x <= hwAt(zb) + 1e-6; x += .7) { const y = surf(x, zb - .3); if (y !== null) e.push([x, y + .45, zb - .3]); } if (e.length > 1) sh.chain(BODY, e, e.map(() => .5)); }   // 褲頭（粗一點）
        tag(j, 'edge');
        // 胯下往後：細細一條包到背後、接 T 字細繩
        j = sh.prims.length;
        const bk = []; for (let z = zc; z <= zb - .5; z += .8) { const y = surf(0, z, true); if (y !== null) bk.push([0, y - .2, z]); }
        if (bk.length > 1) sh.chain(BODY, bk, bk.map(() => .3));
        // 背後腰上一小段（左右細帶在這裡接起來）
        // 只繞軀幹（不碰到手、腿——坐著時撐地的手、躺地的大腿就在旁邊）
        const ringAt = (z, a0, a1, step) => { const R = []; for (let a = a0; a <= a1 + 1e-6; a += step) { const t = a * Math.PI / 180, dx = Math.sin(t), dy = Math.cos(t); for (let k = 0; k < 200; k++) { const r = 20 - k * .1; if (tD(dx * r, dy * r, z) < 0) { R.push([dx * (r + .3), dy * (r + .3), z]); break; } } } return R; };
        { const R = ringAt(zb + .8, 160, 200, 10); if (R.length > 1) sh.chain(BODY, R, R.map(() => .28)); }
        tag(j, 'back');
        for (const sd of [-1, 1]) {
          // 細帶：前片上角 → 繞過髖部（往上一點）→ 背後
          j = sh.prims.length;
          const R = ringAt(zb + .8, sd > 0 ? 25 : -155, sd > 0 ? 155 : -25, 10).map(q => [q[0], q[1], zb + .8 - .25 * Math.cos(Math.atan2(q[0], q[1]))]);
          const corner = [sd * hwAt(zb), (surf(sd * hwAt(zb), zb) ?? 4) + .4, zb - .2];
          const pts = (sd > 0 ? [corner].concat(R) : R.concat([corner]));
          if (pts.length > 1) sh.chain(BODY, pts, pts.map(() => .26));
          tag(j, 'str', sd);
          // 蝴蝶結：髖部正側面
          j = sh.prims.length;
          const side = ringAt(zb + .8, sd > 0 ? 80 : -100, sd > 0 ? 100 : -80, 10)[1] || [sd * 9, 0, zb + .8];
          const k = [side[0] + sd * .5, side[1] + .6, side[2]];
          sh.ell(BODY, k, [.55, .55, .55]);
          for (const up of [1, -1]) sh.ell(BODY, [k[0] + sd * .5, k[1] + .4, k[2] + up * .9], [.5, .45, .8]);   // 兩個圈
          sh.cone(BODY, k, [k[0] + sd * 1.0, k[1] + .5, k[2] - 3.2], .22, .2);   // 兩條帶尾垂下來
          sh.cone(BODY, k, [k[0] + sd * .2, k[1] + .7, k[2] - 2.8], .22, .2);
          tag(j, 'bow', sd);
        }
      }
      if (doll.pants === 'lace_thong') {
        const zb = C + 9.5;   // 低腰褲頭
        sh.cloth = 7;   // 前片三角蕾絲：上寬下窄收進胯下
        for (let z = zb - .6; z >= C - gap; z -= .5) {
          const t = Math.max(0, Math.min(1, (zb - z) / (zb - C))), hw = 6.2 * (1 - t) + .9 * t;
          for (let x = -hw; x <= hw + 1e-6; x += .55) patch(x, z, .55, .55);
        }
        sh.cloth = 8;   // 褲頭細帶繞一圈＋後面 T 字細繩
        const ring = [];
        for (let a = 0; a <= 360; a += 12) {
          const t = a * Math.PI / 180, dx = Math.sin(t), dy = Math.cos(t); let q = null;
          for (let k = 0; k < 200; k++) { const r = 20 - k * .1; if (bD(dx * r, dy * r, zb) < 0) { q = [dx * (r + .3), dy * (r + .3), zb]; break; } }
          if (q) ring.push(q);
        }
        if (ring.length > 2) sh.chain(BODY, ring, ring.map(() => .32));
        const bk = []; for (let z = zb; z >= C - gap; z -= .8) { const y = surf(0, z, true); if (y !== null) bk.push([0, y - .2, z]); }
        // pt32u：T 字細繩嵌進臀溝表面（不往外推）、變細，走路時不會畫到臀部輪廓外；render_groin 另以裸身剪影裁切
        if (bk.length > 1) sh.chain(BODY, bk, bk.map(() => .3));
      }
      sh.cloth = 0;
    }
    function definition(sh, P, tor, xoff = 0) {
      const b = P.b, S = tor.S, zW = tor.zW;
      const lin = (a, z, n) => Array.from({ length: n }, (_, i) => a + (z - a) * i / (n - 1));
      // 2026-11-03 拆部位：線條貼胸廓／腹部（不貼到乳房上，乳房擋住的地方自然被擋），鎖骨歸 chest、腹肌肚臍歸 waist
      const pp = sh.part; sh.surfSkipBust = true; sh.part = 'waist';
      if (b.muscle) {
        const top = tor.zB - tor.cupr - 1.2;
        marks(sh, lin(top, zW - 4.5, 6).map(z => [xoff, z]));
        if (b.muscle >= .8) for (const s of [-1, 1]) marks(sh, lin(zW + 3.5, zW - 3.5, 4).map(z => [xoff + s * 3.4 * F(b, 'waist'), z]));
      }
      sh.part = 'chest';
      if (b.bone) for (const s of [-1, 1]) marks(sh, [[xoff + s * 1.6, S - 1.6], [xoff + s * 4.0, S - 1.2], [xoff + s * 6.4, S - 1.0]], .3);
      else {   // 2026-11-03 鎖骨：淡淡兩條，往外微微上揚、中間留凹（非骨感體型）
        sh.crease = 1; for (const s of [-1, 1]) marks(sh, [[xoff + s * 1.2, S - 2.7], [xoff + s * 2.6, S - 2.5], [xoff + s * 4.4, S - 1.9]], .05, .3); sh.crease = 0;   // 2026-11-29 浮出來一點（原 .2／.26 在 3× 幾乎看不到；肉色模式畫成鎖骨線）
      }
      sh.part = 'waist';
      { const c0 = sh.crease; sh.crease = 4; marks(sh, [[xoff, zW - 3.1], [xoff, zW - 3.8]], .35, b.belly || b.muscle >= .5 ? .6 : .5); sh.crease = c0; }   // 2026-11-26 肚臍每個體型都畫（露肚臍的白 T 看得到）
      sh.surfSkipBust = false; sh.part = pp;
    }
    /** 2026-10-31：鼠蹊線（照使用者參考圖）——從骨盆前面的髖骨（腰側往下）往內往下收到胯下兩側，兩條合成比基尼褲邊那種 V。
     * 二次貝茲、略往內凹；CREASE_RGB 專用深膚色。 */
    function inguinal(sh, P, tor) {
      const b = P.b, C = tor.C, z0 = C + (tor.zW - C) * .72, x0 = 6.9 * F(b, 'hip');
      sh.crease = 1;
      for (const s of [-1, 1]) {
        // 參考圖 Good：線從髖骨往內往下，到胯下旁邊轉成往下，沿大腿內側再延伸一小段（不在胯下斷掉）
        const p0 = [s * x0, z0], p1 = [s * x0 * .42, C + (z0 - C) * .3], p2 = [s * 1.9, C - .6];
        const pts = Array.from({ length: 11 }, (_, i) => { const u = i / 10, a = (1 - u) ** 2, m = 2 * u * (1 - u), c = u * u; return [a * p0[0] + m * p1[0] + c * p2[0], a * p0[1] + m * p1[1] + c * p2[1]]; });
        pts.push([s * 2.0, C - 1.8], [s * 2.1, C - 3.0]);
        marks(sh, pts, .24, .3);   // 細一點、微微的
      }
      sh.crease = 0;
    }
    function skirt(sh, P, doll, tor, sway = 0) {
      if (!doll.skirt) return;
      const b = P.b, C = tor.C, top = tor.zW + 2;
      const hem = doll.skirt === 'short' ? C - 8.5 : P.knee - 7 + (tor.C - P.C);
      const hip_r = 9.2 * F(b, 'hip'), rb = hip_r * (doll.skirt === 'short' ? 1.2 : 1.32), h = (top - hem) / 2;
      sh.capped(BODY, [sway * .3, tor.yl(C) - .6, hem + h], h, rb, 6.2 * F(b, 'waist'), .78, 0);
    }
    /** 從 [0,0,−1] 轉到 g 的旋轉（Rodrigues），髮尾照重力垂用。 */
    function gravRot(g) {
      const n = hypot3(g[0], g[1], g[2]) || 1, b = [g[0] / n, g[1] / n, g[2] / n], c = -b[2];
      if (c < -.999) return [1, 0, 0, 0, -1, 0, 0, 0, -1];
      const v = [b[1], -b[0], 0], k = 1 / (1 + c);   // v＝[0,0,−1]×b
      return [1 - k * v[1] * v[1], k * v[0] * v[1], v[1], k * v[0] * v[1], 1 - k * v[0] * v[0], -v[0], -v[1], v[0], 1 - k * (v[0] * v[0] + v[1] * v[1])];
    }
    /** 2026-10-13：grav＝頭部局部座標裡的「下」。站著是 [0,0,−1]（不動）；躺／趴時馬尾、雙馬尾、麻花辮從根部照重力垂，不再跟著頭轉成一根棍子。 */
    /** side＝側面（偷看）：鬢髮與兩側髮束收到臉頰後面（耳朵前後），不然從側面看整張臉被頭髮蓋住（2026-10-15）。 */
    // 2026-10-31：臉部第一項——眼罩（一塊布綁住眼睛）。doll.blindfold 有值才畫；tag cloth＝12（標記色 BLIND_RGB／邊緣 BLIND_LO_RGB，前端上色）。
    // 布帶貼著頭（headPart 的頭橢球往外 0.35）繞一圈，高度蓋住眼睛（瀏海下緣 zc＋2.4 以下）；後腦打一個結＋兩條布尾往下垂、走路時跟著晃。
    const BLIND_RGB = [0, 128, 255], BLIND_LO_RGB = [0, 72, 160], BLINDS = ['cloth'];
    function blindfold(sh, P, doll, tor, sway = 0) {
      const hs = P.b.head, hh = P.head_h / 2, zc = tor.zc, yc = tor.yl(zc) + .3, rx = 6.9 * hs, ry = 7.2 * hs;
      const at = (a, z, out = .35) => { const k = Math.sqrt(Math.max(0, 1 - ((z - zc) / hh) ** 2)); return [Math.sin(a) * (rx * k + out), yc + Math.cos(a) * (ry * k + out), z]; };
      const anime = doll.face === 'anime', k = P.head_h / 17.6;
      const zE = anime ? zc + EYE_Z * k : zc - .9;   // 眼睛高度（帶子中線）；動漫臉照眼睛高（2026-11-05 往上移到 EYE_Z）
      // 2026-11-01 動漫臉：沿實際臉表面（含鼻子、顴骨）往外 0.35 繞一圈，先把所有點找好再放零件
      const surfAt = (a, z, out) => { const dx = Math.sin(a), dy = Math.cos(a); for (let r = 16; r > .5; r -= .05) if (bodyDist(sh, dx * r, yc + dy * r, z) < 0) return [dx * (r + out), yc + dy * (r + out), z]; return at(a, z, out); };
      const ringAt = (z) => { const ring = []; for (let d = 0; d <= 360; d += 12) ring.push(anime ? surfAt(d * Math.PI / 180, z, .35) : at(d * Math.PI / 180, z)); return ring; };
      const rings = []; for (let z = zE - 1.5; z <= zE + 1.5 + 1e-6; z += .6) rings.push(ringAt(z));
      const kb = anime ? surfAt(Math.PI, zE, .9) : at(Math.PI, zE, .9);   // 後腦的結
      sh.cloth = 12;
      for (const ring of rings) sh.chain(BODY, ring, ring.map(() => .42));   // 布帶：幾圈疊起來＝一條寬帶
      sh.ell(BODY, kb, [1.5, 1.1, 1.3]);
      for (const sx of [-1, 1]) sh.ell(BODY, [kb[0] + sx * 1.5, kb[1] - .2, kb[2] + .2], [1.2, .8, .9]);   // 結兩邊的小耳
      for (const [sx, len] of [[-1, 6.5], [1, 5.6]]) {   // 兩條布尾往下垂，稍微分開、跟著走路晃
        const pts = [], rr = [];
        for (let i = 0; i <= 5; i++) { const u = i / 5; pts.push([kb[0] + sx * (.6 + 1.6 * u) + sway * .5 * u * u, kb[1] - .5 - 1.2 * u, kb[2] - .4 - len * u]); rr.push(.62 - .12 * u); }
        sh.chain(BODY, pts, rr);
      }
      sh.cloth = 0;
    }
    // 2026-11-01：臉部——鼻子（樣品）。doll.nose 有值才畫；tag cloth＝13（標記色 NOSE_RGB／深度邊緣 NOSE_LO_RGB），前端只畫陰影＋側面突出的輪廓。
    // 小而尖的動漫鼻：鼻樑從眼睛下方（zc−1.9）往前下斜到鼻尖（zc−3.7，離臉面約 1.5），鼻尖一顆小圓；貼著頭橢球的正前方。
    const NOSE_RGB = [255, 0, 128], NOSE_LO_RGB = [160, 0, 80], NOSES = ['small', 'round', 'upturned', 'petite', 'tall', 'hump', 'button', 'wide', 'long', 'soft'];
    // 2026-11-01 使用者：鼻子做 9 種來選。參數（頭高 17.6 單位）：root 鼻根 z、tip 鼻尖 z、P 凸出、conc 鼻樑彎（＋內凹／−微駝）、r 鼻頭圓半徑（0＝尖）、up 上翹、wt／wb 正面上／下半寬
    const NOSE_STYLES = {
      small:    { name: '尖鼻',   root: 1.8,  tip: -3.95, P: 1.8,  conc: 0,    r: 0,   up: 0,    wt: .2,  wb: .95 },
      round:    { name: '圓鼻頭', root: 1.8,  tip: -3.6,  P: 1.35, conc: .6,   r: .6,  up: .2,   wt: .2,  wb: .95 },
      upturned: { name: '翹鼻',   root: 1.6,  tip: -3.45, P: 1.5,  conc: 1.0,  r: .3,  up: 1.0,  wt: .2,  wb: .9 },
      petite:   { name: '小巧鼻', root: .2,   tip: -3.7,  P: 1.0,  conc: .3,   r: .3,  up: .3,   wt: .15, wb: .7 },
      tall:     { name: '高挺鼻', root: 2.2,  tip: -4.1,  P: 2.3,  conc: -.1,  r: .2,  up: 0,    wt: .3,  wb: 1.0 },
      hump:     { name: '微駝峰', root: 1.8,  tip: -4.0,  P: 1.9,  conc: -.7,  r: .25, up: -.2,  wt: .25, wb: .95 },
      button:   { name: '鈕扣鼻', root: -1.0, tip: -3.7,  P: .85,  conc: .2,   r: .55, up: .4,   wt: .15, wb: .8 },
      wide:     { name: '寬鼻翼', root: 1.6,  tip: -3.9,  P: 1.5,  conc: .2,   r: .45, up: .1,   wt: .3,  wb: 1.35 },
      long:     { name: '細長鼻', root: 2.4,  tip: -4.3,  P: 2.0,  conc: .15,  r: .15, up: 0,    wt: .15, wb: .7 },
      // 2026-11-06 使用者給真人參考照（學這個五官）：鼻樑直而細、鼻頭圓潤一顆、微微上翹看得到鼻孔，鼻翼不寬
      soft:     { name: '圓翹鼻', root: 1.7,  tip: -3.55, P: 1.3,  conc: .2,   r: .42, up: .45,  wt: .16, wb: .72 },   // 第 3 版（使用者：鼻子太大）：短一點、窄一點、凸出少一點
    };
    function nose(sh, P, doll, tor) {
      const hs = P.b.head, hh = P.head_h / 2, zc = tor.zc, yc = tor.yl(zc) + .3, ry = 7.2 * hs;
      const yf = doll.face ? (z => { for (let y = yc + 14; y > yc; y -= .05) if (bodyDist(sh, 0, y, z) < 0) return y; return yc; })   // 動漫臉型：沿 x＝0 從前面往後找臉的表面
        : (z => yc + ry * Math.sqrt(Math.max(0, 1 - ((z - zc) / hh) ** 2)));   // 臉正前方表面
      // 2026-11-01 照使用者參考圖（動漫鼻側面）：鼻樑斜直線往前下、鼻尖小而微翹、下緣往回收到臉（三角形輪廓）
      if (doll.face === 'anime') {   // 2026-11-01 使用者：鼻子有山根，不是直直翹出去——從山根（眼睛高、臉上凹處）順著鼻樑斜到鼻尖，鼻底收回人中：貼在臉上的三角楔形
        const k = P.head_h / 17.6, y0 = yc - .3 + .3, Z = z => zc + z * k, Y = y => y0 + y * hs;
        sh.cloth = 13;
        // 2026-11-01 使用者畫的：鼻樑從眉間（比眼睛高）開始，順著臉往下慢慢凸出，到鼻尖最高；正面是上細下寬的長條
        const N = NOSE_STYLES[doll.nose] || NOSE_STYLES.small, LF = ANIME_HEAD.loft;
        const fy = z => { for (let i = 0; i < LF.length - 1; i++) if (z <= LF[i][0] && z >= LF[i + 1][0]) { const t = (LF[i][0] - z) / (LF[i][0] - LF[i + 1][0]); return LF[i][2] + (LF[i + 1][2] - LF[i][2]) * t + .2; } return 7; };   // 臉前緣（單位座標）
        const base = N.tip - .45 - .45 * Math.max(0, N.up), prof = [];
        // 2026-11-05 第 6 版（使用者：鼻樑、眼窩要研究清楚）：鼻樑從眉間就隆起（山根），眼睛高時已經比臉前緣高約 1.3，擋在兩眼內眼角前面；之後照原本斜到鼻尖
        const BR = N.bridge ?? .6;   // 2026-11-06 使用者：鼻樑是挺的，會遮到另一隻眼睛 → .2→.6   // 第 7 版：臉前面改平後鼻樑只要微微隆起（.5 時 45 度把遠眼整個擋掉）
        for (let i = 0; i <= 8; i++) { const t = i / 8, z = N.root + (N.tip - N.root) * t; prof.push([fy(z) + N.P * t + BR * Math.sin(Math.PI * Math.min(1, t * 1.6)) * (1 - t) * 1.6 - N.conc * N.P * .28 * Math.sin(Math.PI * t), z]); }   // 鼻樑（從臉上長出來）
        prof.push([fy(base) + N.P * .55, base + .05], [fy(base), base]);   // 鼻底收回人中（上翹＝鼻底往上斜）
        for (let i = 8; i >= 0; i--) { const z = base + (N.root - base) * i / 8; prof.push([fy(z) - .7, z]); }   // 背面埋在臉裡
        sh.cloth = 13;
        sh.face(BODY, prof.map(([y, z]) => [Y(y), Z(z)]), [[-N.wt * hs, Z(N.root)], [N.wt * hs, Z(N.root)], [N.wb * hs, Z(base - .05)], [-N.wb * hs, Z(base - .05)]], [3 * hs, 30, y0], .15);
        if (N.r) sh.ell(BODY, [0, Y(fy(N.tip) + N.P - N.r * .7), Z(N.tip - N.r * .25)], [(N.r + .15) * hs, N.r * hs, N.r * k]);   // 鼻頭小圓
        sh.cloth = 0; return;
      }
      const zt = zc - 1.5, zb = zc - 4.0, F = { t: yf(zt), b: yf(zb), u: yf(zb - .3), m: yf(zb + .5) }, tip = [0, F.b + 1.9, zb + .35];   // 先找好臉表面再放零件（不然會找到剛放的鼻子）
      sh.cloth = 13;
      sh.cone(BODY, [0, F.t - .4, zt], tip, .3 * hs, .42 * hs);                        // 鼻樑
      sh.ell(BODY, tip, [.55 * hs, .45 * hs, .42 * hs]);                               // 鼻尖（小、微翹）
      sh.cone(BODY, tip, [0, F.u - .3, zb - .3], .42 * hs, .4 * hs);                   // 鼻底往回收到人中
      sh.ell(BODY, [0, F.m + .5, zb + .5], [.4 * hs, 1.0, 1.1]);                       // 鼻翼：補滿鼻子跟臉之間的縫
      sh.cloth = 0;
    }
    // 2026-11-01：嘴巴位置標記（樣品）。doll.mouth 有值才畫；動漫臉的嘴縫高度（z −5.55）沿臉表面貼一條薄帶（x ±1.4），tag cloth＝14 → MOUTH_RGB。
    // 嘴型（閉嘴／微笑／張嘴…）由前端照標記的位置用像素畫，換嘴型不用重畫圖。
    const MOUTH_RGB = [128, 255, 128], MOUTH_LO_RGB = [64, 160, 64];
    // 2026-11-01 使用者：嘴唇做錯、側面要看到嘴唇形狀 → 動漫臉時嘴唇是兩個零件凸出臉外：上唇（cloth 14）、下唇（cloth 16，比較小）；中間的縫＝嘴線。
    // 前端照上下唇的位置畫：主線（中段深、兩端細淡、嘴角收尖）、上方短點、下唇影子；粉唇＝上下唇染淡粉紅。
    const LIPLO_RGB = [200, 255, 128], LIPLO_LO_RGB = [120, 160, 64];
    function mouth(sh, P, doll, tor) {
      const hs = P.b.head, k = P.head_h / 17.6, zc = tor.zc, yc = tor.yl(zc) + .3;
      const surf = (x, z) => { for (let y = yc + 14; y > yc; y -= .03) if (bodyDist(sh, x, y, z) < 0) return y; return null; };
      if (doll.face === 'anime') {
        const zu = zc - 5.75 * k, zl = zc - 6.55 * k,   // 嘴在鼻底（−4.45）到下巴（−8.8）約三分之一處
           yu = surf(0, zu), yl2 = surf(0, zl);
        if (yu === null || yl2 === null) return;
        sh.cloth = 14; sh.ell(BODY, [0, yu + .2, zu], [1.45 * hs, .62, .42 * k]);    // 上唇：寬、往前凸
        sh.cloth = 16; sh.ell(BODY, [0, yl2 + .05, zl], [1.1 * hs, .55, .44 * k]);    // 下唇：窄一點、凸少一點
        sh.cloth = 0; return;
      }
      const z = zc - 5.55 * k, pts = [];
      for (let x = -1.4; x <= 1.4 + 1e-6; x += .2) { const xx = x * hs, y = surf(xx, z); if (y !== null) pts.push([xx, y]); }
      sh.cloth = 14;
      for (const [x, y] of pts) sh.ell(BODY, [x, y - .05, z], [.22, .18, .22 * k]);
      sh.cloth = 0;
    }
    // 2026-11-01：眼睛位置標記（樣品）。doll.eyes 有值才畫；兩眼中心 x ±2.75、z −1.95（頭高 17.6），各一片貼著臉表面的薄片（半寬 1.45、半高 1.25：動漫大眼），tag cloth＝15 → EYE_RGB。
    // 眼型（大圓眼／杏眼／下垂眼／貓眼／笑眼／閉眼）與瞳色由前端照位置畫像素。
    // 2026-11-05 使用者（參考圖）：眼睛往上（中心 z −1.95→EYE_Z −0.8）、變大（半寬 1.45→1.65、半高 1.25→1.35、中心 x ±2.75→±2.9）
    const EYE_RGB = [128, 128, 255], EYE_LO_RGB = [64, 64, 160];
    function eyes(sh, P, doll, tor) {
      const hs = P.b.head, k = P.head_h / 17.6, zc = tor.zc, yc = tor.yl(zc) + .3, pts = [];
      // 2026-11-05 使用者：眼睛沒有那麼大 → 半寬 1.45、半高 1.1（眼寬約臉寬 1/5、兩眼間隔約一個眼寬）；標記貼在眼窩凹進去的表面上
      for (const sx of [-1, 1]) for (let dz = -1.1; dz <= 1.1 + 1e-6; dz += .275) for (let dx = -1.45; dx <= 1.45 + 1e-6; dx += .29) {
        const x = (sx * 2.9 + dx) * hs, z = zc + (EYE_Z + dz) * k;
        for (let y = yc + 14; y > yc; y -= .04) if (bodyDist(sh, x, y, z, true) < 0) { pts.push([x, y, z]); break; }   // 先找好臉表面（眼窩挖掉之後的表面）
      }
      sh.cloth = 15;   // 2026-11-05 標記貼在挖好的眼窩表面；render 時眼窩不挖臉部標記（hasSock）
      for (const [x, y, z] of pts) sh.ell(BODY, [x, y + .04, z], [.2, .14, .2 * k]);   // 薄薄一層貼在眼窩表面（厚了 45 度時會凸出輪廓）
      sh.cloth = 0;
    }
    // 2026-11-01：眉毛位置標記（樣品，使用者：眼睛用布綁著不用做，接著做眉毛）。doll.brows 有值才畫；兩邊各一條貼臉表面的細帶（x 1.0～3.9、z ＋0.8，眼罩上緣上面隔一格），tag cloth＝17 → BROW_RGB。
    // 眉型（自然／平眉／細彎／粗眉／八字／怒眉）、顏色（跟髮色）由前端照位置畫。
    const BROW_RGB = [255, 192, 64], BROW_LO_RGB = [160, 120, 40];
    function brows(sh, P, doll, tor) {
      const hs = P.b.head, k = P.head_h / 17.6, zc = tor.zc, yc = tor.yl(zc) + .3, z = zc + (EYE_Z + 1.95) * k, pts = [];   // 2026-11-05 眉毛跟著眼睛往上（眼睛上面約 1.95）
      for (const sx of [-1, 1]) for (let x = 1.0; x <= 3.9 + 1e-6; x += .25) { const xx = sx * x * hs; for (let y = yc + 14; y > yc; y -= .04) if (bodyDist(sh, xx, y, z) < 0) { pts.push([xx, y]); break; } }
      sh.cloth = 17;
      for (const [x, y] of pts) sh.ell(BODY, [x, y - .02, z], [.2, .14, .3 * k]);
      sh.cloth = 0;
    }
    function hair(sh, P, doll, tor, sway = 0, grav = null, side = false, swing = null) {
      const Rg = grav ? gravRot(grav) : null;
      const bend = (pts, root = pts[0]) => !Rg ? pts : pts.map(p => { const d = mulV(Rg, [p[0] - root[0], p[1] - root[1], p[2] - root[2]]); return [root[0] + d[0], root[1] + d[1], root[2] + d[2]]; });
      // swing（頭的局部座標向量）：髮根不動、越往髮尾甩越多；sw(p, w) 把點 p 照權重 w（0～1）推過去
      const SW = swing || [0, 0, 0], sw = (p, w) => [p[0] + SW[0] * w, p[1] + SW[1] * w, p[2] + SW[2] * w];
      const swc = (pts, ws) => pts.map((p, i) => sw(p, ws[i]));
      if (doll.eyes) eyes(sh, P, doll, tor);   // 2026-11-01 眼睛位置
      if (doll.brows) brows(sh, P, doll, tor);   // 2026-11-01 眉毛位置
      if (doll.mouth) mouth(sh, P, doll, tor);   // 2026-11-01 嘴巴位置（在鼻子前面放，找表面時不會找到鼻子）
      if (doll.nose) nose(sh, P, doll, tor);   // 2026-11-01
      if (doll.blindfold) blindfold(sh, P, doll, tor, sway);   // 2026-10-31：眼罩跟頭髮一起畫（所有姿勢都有）
      const zc = tor.zc, S = tor.S, yl = tor.yl, y0 = yl(zc), style = doll.hair, hh = P.head_h / 2, T = P.T;
      if (style === 'none') return;
      if ('backHair' in doll || 'frontHair' in doll) return layeredHair(sh, P, doll, tor, sway, side, sw, swc, bend);
      const bottoms = { short: zc - 4.5, bob: zc - 9.6, bun: zc - 5.5, buns: zc - 5.5, pony_hi: zc - 5.5, pony_lo: zc - 7 };
      const bottom = style in bottoms ? bottoms[style] : null;
      const cap = { y0, zc, bang: 2.4, bottom, cut: null };
      sh.ell(HAIR, [0, y0 - .6, zc + .9], [8.0, 8.3, hh + 1.1], cap);
      const fy = side ? -3.4 : 0;   // 側面：髮束往後挪，露出臉
      for (const s of [-1, 1]) sh.cone(HAIR, [s * 5.6, y0 + 3.6 + fy, zc + 3.5], [s * 6.5, y0 + 4.0 + fy * 1.1, zc - 2.0], side ? 1.5 : 1.9, side ? .9 : 1.1);
      if (style === 'bob') sh.ell(HAIR, sw([0, y0 - 1.2, zc - 4.2], .18), [9.0, 8.4, 5.2], { y0, zc, bang: 2.4, bottom, cut: zc - 10.0 });
      if (style === 'medium' || style === 'long' || style === 'waist') {
        const end = { medium: S - 3.5, long: S - .5 * T, waist: S - .78 * T }[style];
        const n = Math.max(3, Math.trunc((zc - end) / 2.2));
        for (let i = 0; i <= n; i++) {
          const t = i / n, z = zc + 1 - (zc + 1 - end) * t;
          const w = 8.0 - 1.4 * t + (style === 'medium' && t > .7 ? 1.2 : 0);
          const yb = yl(z) - (4.6 + 2.6 * Math.min(1, t * 1.6));
          sh.ell(HAIR, sw([sway * t * t, yb, z], t ** 1.6), [w, 2.4 + (1 - t) * 2.2, 2.6]);
        }
        const lockEnd = { medium: S - 1.0, long: S - .38 * T, waist: S - .62 * T }[style];
        const flare = style === 'medium' ? 2.2 : .8;
        const rr = style === 'medium' ? [1.9, 2.0, 1.0] : [2.0, 2.1, 1.9, 1.0];
        for (const s of [-1, 1]) {
          const pts = [[s * 6.2, y0 + 1.8 + fy, zc + 1], [s * (7.4 + flare * .5), y0 + 1.6 + fy, zc - 7]];
          // 側面：垂到胸前的兩束收到肩膀後面（不然從側面看蓋住胸口）
          if (style !== 'medium') pts.push([s * 7.6 + sway * .2, yl(S) + 2.8 + fy * (side ? 1.8 : .7), S - 2]);
          pts.push([s * (6.9 + flare) + sway * .3, yl(lockEnd) + 3.4 + fy * (side ? 2.2 : .5), lockEnd]);
          sh.chain(HAIR, swc(pts, pts.length === 3 ? [0, .3, 1] : [0, .25, .6, 1]), rr);
        }
      }
      if (style === 'pony_hi') {
        sh.ell(HAIR, [0, y0 - 8.2, zc + 2.4], [2.7, 2.6, 2.6]);
        sh.chain(HAIR, swc(bend([[0, y0 - 9.6, zc + 3.0], [sway * .3, y0 - 12.6, zc + .5], [sway * .7, y0 - 12.6, zc - 7], [sway, yl(S) - 10.0, S - 9]]), [0, .2, .6, 1]), [2.6, 3.1, 2.4, 1.0]);
      }
      if (style === 'pony_lo') {
        sh.ell(HAIR, [0, y0 - 7.4, zc - 5.0], [2.3, 2.1, 2.1]);
        sh.chain(HAIR, swc(bend([[0, y0 - 8.4, zc - 5.6], [sway * .5, yl(S) - 7.6, S - 6], [sway, yl(S) - 7.2, S - 17]]), [0, .45, 1]), [2.4, 2.6, 1.1]);
      }
      if (style === 'twin') for (const s of [-1, 1]) {
        sh.ell(HAIR, [s * 6.4, y0 - 2.4, zc + 4.4], [2.1, 2.0, 2.1]);
        sh.chain(HAIR, swc(bend([[s * 8.2, y0 - 2.6, zc + 4.2], [s * 11.2, y0 - 2.6, zc - .5], [s * 12.4 + sway * .4, y0 - 2.6, zc - 11],
          [s * 12.0 + sway * .8, y0 - 2.4, S - 14], [s * 10.8 + sway, yl(S) - 2.2, S - 24]]), [0, .12, .4, .72, 1]), [2.0, 2.5, 2.1, 1.6, .7]);
      }
      if (style === 'bun') sh.ell(HAIR, sw([0, y0 - 5.2, zc + hh - .6], .08), [4.0, 3.8, 3.6]);
      if (style === 'buns') for (const s of [-1, 1]) sh.ell(HAIR, sw([s * 6.0, y0 - 1.8, zc + hh + 1.8], .08), [3.1, 2.9, 3.0]);
      if (style === 'braid') {
        const pts = [[-6.0, y0 - 1.5, zc - 4.5], [-6.8, yl(S) + 2.0, S + 1], [-6.2, yl(S) + 4.6, S - 5]];
        for (let i = 0; i < 6; i++) pts.push([-5.6 + i * .15, yl(S - 7 - i * 2.4) + 5.4 + i * .1, S - 7 - i * 2.4]);
        if (Rg) pts.splice(0, pts.length, ...bend(pts));
        pts.splice(0, pts.length, ...pts.map((p, i) => sw(p, (i / (pts.length - 1)) ** 1.4)));
        pts.forEach((p, i) => { const r = 2.3 - i * .1 + (i % 2 ? .35 : 0); sh.ell(HAIR, p, [r, r * .9, i > 1 ? 1.7 : 2.4]); });
        sh.chain(HAIR, pts.slice(0, 3), [2.4, 2.2, 2.0]);
        const tail = pts[pts.length - 1];
        sh.cone(HAIR, tail, [tail[0], tail[1] + .3, tail[2] - 3.5], 1.4, .6);
      }
    }


    // 2026-10-30 pt24u：髮型系統＝後髮＋前髮兩層（null＝不畫這層）。前髮含頭頂髮帽。
    const BACK_HAIRS = ['long', 'wavy', 'short', 'pony', 'medium', 'twin', 'ponyhi', 'bun'];   // 2026-10-30 pt27u：＋雙馬尾、高馬尾、包子頭
    const FRONT_HAIRS = ['blunt', 'french', 'side', 'pomp', 'curtain'];
    function layeredHair(sh, P, doll, tor, sway, side, sw, swc, bend) {
      const zc = tor.zc, S = tor.S, yl = tor.yl, y0 = yl(zc), hh = P.head_h / 2, T = P.T, fy = side ? -3.4 : 0;
      const NOFACE = 1e9, B = doll.backHair, F = doll.frontHair;
      if (F) {
        const bang = { blunt: 2.0, french: 3.4, side: 4.6, pomp: 6.0, curtain: 4.8 }[F] ?? 2.4;
        sh.ell(HAIR, [0, y0 - .6, zc + .9], [8.0, 8.3, hh + 1.1], { y0, zc, bang, bottom: null, cut: null });
        for (const s of [-1, 1]) sh.cone(HAIR, [s * 5.6, y0 + 3.6 + fy, zc + 3.5], [s * 6.5, y0 + 4.0 + fy * 1.1, zc - 2.0], side ? 1.5 : 1.9, side ? .9 : 1.1);
        if (F === 'blunt') {   // 齊瀏海（2026-10-30 pt26u 依使用者參考照）：厚實、密、一刀水平切齊，蓋過眉毛，寬度到兩側太陽穴、方角無碎髮
          sh.ell(HAIR, [0, y0 + 5.4, zc + 3.6], [7.9, 2.9, 4.6], { y0: NOFACE, zc, bang: 0, bottom: zc - .5, cut: null });
          for (const s of [-1, 1]) sh.ell(HAIR, [s * 6.6, y0 + 4.2, zc + 1.6], [1.9, 2.4, 2.8], { y0: NOFACE, zc, bang: 0, bottom: zc - .5, cut: null });   // 方角：兩端垂直落下不收圓
        } else if (F === 'french') {   // 法式瀏海：短、輕、中間微分的空氣感細束
          for (const x of [-4.2, -2.1, 0, 2.1, 4.2]) sh.cone(HAIR, [x * .8, y0 + 5.0, zc + hh - .2], [x * 1.05, y0 + 6.9, zc + 2.4 + Math.abs(x) * .25], 1.3, .45);
        } else if (F === 'side') {   // 旁分：髮線偏一邊，一大片斜斜蓋過額頭到另一側
          sh.chain(HAIR, [[-2.6, y0 + 4.2, zc + hh + .4], [1.8, y0 + 6.4, zc + 4.6], [6.4, y0 + 5.4, zc + 1.4], [7.4, y0 + 3.6, zc - 2.5]], [2.2, 2.0, 1.6, 1.0]);
          sh.ell(HAIR, [-5.6, y0 + 4.4, zc + 4.6], [2.4, 2.2, 2.0]);
        } else if (F === 'pomp') {   // 吹高髮：前額髮根吹蓬、往上往後翻
          sh.ell(HAIR, [0, y0 + 3.6, zc + hh + 1.0], [6.2, 4.4, 3.2]);
          sh.ell(HAIR, [0, y0 + 5.8, zc + hh - .8], [5.0, 2.4, 2.6], { y0: NOFACE, zc, bang: 0, bottom: zc + 5.4, cut: null });
        } else if (F === 'curtain') {   // 長髮分兩邊：中分，兩大束沿臉頰垂到胸前上緣
          for (const s of [-1, 1]) {
            sh.chain(HAIR, swc([[s * 1.2, y0 + 5.4, zc + hh], [s * 5.4, y0 + 5.2, zc + 3.0], [s * 7.2, y0 + 3.2, zc - 4.0], [s * 8.4 + sway * .2, yl(S) + 1.6 + fy, S - 3], [s * 8.6 + sway * .3, yl(S - .3 * T) + 2.0 + fy, S - .3 * T]], [0, .05, .2, .6, 1]), [1.5, 1.9, 2.0, 1.9, 1.0]);
          }
        }
      }
      if (!B) return;
      if (B === 'short') {   // 短髮：後腦勺包到耳下
        sh.ell(HAIR, [0, y0 - 2.6, zc - .6], [8.4, 6.6, hh + .4], { y0: NOFACE, zc, bang: 0, bottom: zc - 5.0, cut: null });
        return;
      }
      if (B === 'pony') {   // 馬尾：後腦高綁，一束甩動
        sh.ell(HAIR, [0, y0 - 2.4, zc + .4], [7.9, 6.4, hh + .6], { y0: NOFACE, zc, bang: 0, bottom: zc - 4.6, cut: null });
        sh.ell(HAIR, [0, y0 - 8.2, zc + 2.4], [2.7, 2.6, 2.6]);
        const sv = sway * 2.2;
        sh.chain(HAIR, swc(bend([[0, y0 - 9.6, zc + 3.0], [sv * .3, y0 - 12.6, zc + .5], [sv * .7, y0 - 12.6, zc - 7], [sv, yl(S) - 10.0, S - 9]]), [0, .2, .6, 1]), [2.6, 3.1, 2.4, 1.0]);
        return;
      }
      if (B === 'twin' || B === 'ponyhi' || B === 'bun') {   // 2026-10-30 pt27u：綁起來的三款，後腦先貼頭包好
        sh.ell(HAIR, [0, y0 - 2.4, zc + .4], [7.9, 6.4, hh + .6], { y0: NOFACE, zc, bang: 0, bottom: zc - 4.6, cut: null });
        const sv = sway * 2.2;
        if (B === 'twin') for (const s of [-1, 1]) {   // 雙馬尾：頭頂兩側高綁，兩束往外再垂到胸下
          sh.ell(HAIR, [s * 6.4, y0 - 2.4, zc + 4.4], [2.1, 2.0, 2.1]);
          sh.chain(HAIR, swc(bend([[s * 8.2, y0 - 2.6, zc + 4.2], [s * 11.2, y0 - 2.6, zc - .5], [s * 12.4 + sv * .3, y0 - 2.6, zc - 11],
            [s * 12.0 + sv * .6, y0 - 2.4, S - 14], [s * 10.8 + sv * .8, yl(S) - 2.2, S - 24]]), [0, .12, .4, .72, 1]), [2.0, 2.5, 2.1, 1.6, .7]);
        }
        if (B === 'ponyhi') {   // 高馬尾：綁在頭頂後方（比馬尾高很多），先往上後翹再垂下
          sh.ell(HAIR, [0, y0 - 5.6, zc + hh - .4], [2.8, 2.7, 2.6]);
          sh.chain(HAIR, swc(bend([[0, y0 - 6.6, zc + hh + .4], [sv * .2, y0 - 10.8, zc + hh + 1.2], [sv * .5, y0 - 13.4, zc + 2.0], [sv * .8, y0 - 13.0, zc - 8], [sv, yl(S) - 10.5, S - 6]]), [0, .1, .3, .65, 1]), [2.6, 3.0, 3.0, 2.3, 1.0]);
        }
        if (B === 'bun') {   // 包子頭：頭頂一顆圓髻＋底部束口
          sh.ell(HAIR, sw([0, y0 - 3.0, zc + hh + 3.4], .05), [4.4, 4.2, 3.9]);
          sh.ell(HAIR, [0, y0 - 2.6, zc + hh + .2], [2.6, 2.5, 1.4]);
        }
        return;
      }
      const end = { long: S - .5 * T, wavy: S - .5 * T, medium: S - 3.5 }[B];
      const n = Math.max(3, Math.trunc((zc - end) / 2.2)), wave = B === 'wavy';
      for (let i = 0; i <= n; i++) {
        const t = i / n, z = zc + 1 - (zc + 1 - end) * t;
        let w = 8.0 - 1.4 * t + (B === 'medium' && t > .7 ? 1.2 : 0);
        if (wave) w += 1.0 + 1.1 * Math.sin(t * Math.PI * 4.5);
        const yb = yl(z) - (4.6 + 2.6 * Math.min(1, t * 1.6));
        sh.ell(HAIR, sw([sway * t * t + (wave ? .8 * Math.sin(t * Math.PI * 3) : 0), yb, z], t ** 1.6), [w, 2.4 + (1 - t) * 2.2, 2.6]);
      }
      const lockEnd = { long: S - .38 * T, wavy: S - .38 * T, medium: S - 1.0 }[B];
      const flare = B === 'medium' ? 2.2 : wave ? 1.8 : .8;
      for (const s of [-1, 1]) {   // 兩側髮束（放在肩後，前髮另外管胸前）
        const pts = [[s * 6.4, y0 - .6 + fy, zc + 1], [s * (7.6 + flare * .5), y0 - 1.0 + fy, zc - 7]];
        if (B === 'long' || wave) pts.push([s * (7.8 + (wave ? 1.2 : 0)) + sway * .2, yl(S) - 1.0 + fy, S - 2]);
        pts.push([s * (6.9 + flare + (wave ? -.8 : 0)) + sway * .3, yl(lockEnd) - .8 + fy, lockEnd]);
        sh.chain(HAIR, swc(pts, pts.length === 3 ? [0, .3, 1] : [0, .25, .6, 1]), pts.length === 3 ? [1.9, 2.0, 1.0] : [2.0, 2.2, 2.0, 1.0]);
        if (wave) for (let k = 0; k < 3; k++) sh.ell(HAIR, sw([s * (8.6 - k * .5 + (k % 2 ? 1.2 : 0)), yl(S - k * 5) - 1.0 + fy, S - 2 - k * 5], .5 + k * .2), [1.9, 1.8, 2.2]);
      }
    }
    // ------------------------------------------------------------ gait + bounce
    function legAngles(ph) {
      const thigh = 1.5 + 15.5 * Math.cos(ph);
      const knee = 4 + 4 * (1 - Math.cos(ph)) / 2 + 40 * Math.max(0, Math.sin(ph - Math.PI)) ** 1.4;
      return [thigh, knee];
    }
    function gait(P, phase) {
      const Lt = P.hipz - P.knee, Ls = P.knee - P.ankle, raw = {};
      let lowest = 1e9;
      for (const [s, ph] of [[-1, phase], [1, phase + Math.PI]]) {
        const [th, kn] = legAngles(ph), a = th * Math.PI / 180, k = (th - kn) * Math.PI / 180;
        const knee = [Lt * Math.sin(a), -Lt * Math.cos(a)];
        const ank = [knee[0] + Ls * Math.sin(k), knee[1] - Ls * Math.cos(k)];
        raw[s] = [knee, ank]; lowest = Math.min(lowest, ank[1]);
      }
      const hipz = P.ankle - lowest, out = { hipz };
      for (const s of [-1, 1]) {
        const [[ky, kz], [ay, az]] = raw[s], an = [0, ay, hipz + az];
        out[s] = [[0, ky, hipz + kz], an, Math.max(0, an[2] - P.ankle)];
      }
      return out;
    }
    const bounceCache = new Map();
    function bounceCurve(P, doll, samples = 96) {
      const kind = BUILD_SPRING[doll.build] || 'normal', key = `${P.H.toFixed(2)}|${doll.build}|${kind}`;
      if (bounceCache.has(key)) return bounceCache.get(key);
      const [f0, zeta, gain] = SPRING[kind], w = 2 * Math.PI * f0, dt = WALK_CYCLE_S / samples;
      const zt = Array.from({ length: samples }, (_, i) => gait(P, 2 * Math.PI * i / samples).hipz);
      const acc = zt.map((z, i) => (zt[(i + 1) % samples] - 2 * z + zt[(i - 1 + samples) % samples]) / (dt * dt));
      let y = 0, v = 0; const hist = [];
      for (let c = 0; c < 12; c++) for (let i = 0; i < samples; i++) {
        for (let j = 0; j < 8; j++) { v += (-w * w * y - 2 * zeta * w * v - acc[i]) * dt / 8; y += v * dt / 8; }
        if (c === 11) hist.push(y);
      }
      const peak = Math.max(...hist.map(Math.abs)) || 1;
      const curve = hist.map(h => h / peak * gain);
      bounceCache.set(key, curve);
      return curve;
    }
    function bounceAt(P, doll, phase, scale = 1) {
      const curve = bounceCurve(P, doll), n = curve.length;
      const f = phase / (2 * Math.PI) * n, i = Math.trunc(f) % n, t = f - Math.trunc(f);
      const yv = curve[i] * (1 - t) + curve[(i + 1) % n] * t;
      const cb = CUP_BOUNCE[doll.cup] ?? .35, amp = cb * (.55 + .45 * cb) * 1.35 * scale, dz = yv * amp;   // 2026-10-29 pt11u：越大越晃（超線性：A≈0.1 → H≈2.4）
      return [.35 * amp * Math.sin(phase) * .6, .35 * dz, dz, Math.max(-.08, Math.min(.08, -dz * .025))];
    }

    // ------------------------------------------------------------ poses
    /** 畫布：std＝站／坐；tall＝手舉高（伸懶腰）；wide＝躺在地上（橫跨兩格）。 */
    const CANVAS = {
      std: { w: W, h: H_CANVAS, ax: ANCHOR.x, ay: ANCHOR.y, tMax: 40, tMin: -45 },
      // 側面正交：螢幕 x＝世界 +y（往右）、螢幕 y＝−z；scale＝每模型單位幾像素
      peek: { w: 260, h: 166, ax: 120, ay: 152, side: true, scale: 1.28 },
      tall: { w: W, h: 166, ax: ANCHOR.x, ay: 152, tMax: 40, tMin: -45 },
      wide: { w: 128, h: 100, ax: 64, ay: 70, tMax: 95, tMin: -95 },
      floor: { w: 150, h: 84, ax: 75, ay: 78, tMax: 95, tMin: -95 },   // 2026-10-31：坐地張腿（腿往兩邊張要寬；坐著矮，上面不留空）
    };
    /** frames：小循環格數；fps：循環速度（每秒幾格）；canvas：見上。 */
    const POSES = {
      idle: { frames: 1, fps: 0 }, walk: { frames: WALK_FRAMES, fps: WALK_FPS }, sit: { frames: 2, fps: .7 },
      hug_knees: { frames: 2, fps: .7 }, crouch: { frames: 2, fps: .6 }, stretch: { frames: 3, fps: 1.6, canvas: 'tall', pingpong: true },
      wall_lean: { frames: 2, fps: .6 }, sway: { frames: 4, fps: 3.2 }, restless: { frames: 4, fps: 2.2 },
      stare: { frames: 2, fps: .9 }, twirl: { frames: 3, fps: 2.4 },
      lie_phone: { frames: 2, fps: .5, canvas: 'wide' }, prone_kick: { frames: 4, fps: 3, canvas: 'wide' },
      sleep_curl: { frames: 2, fps: .35, canvas: 'wide' }, sit_curl: { frames: 2, fps: .45 },
      // 書桌前（2026-11-01，content/room_doll.js；2026-11-21 搬來給房間黑影）
      sit_work: { frames: 4, fps: 2.6 }, sit_scribble: { frames: 4, fps: 7 }, sit_think: { frames: 3, fps: .9, pingpong: true },
      sit_phone: { frames: 2, fps: .8 }, sit_stretch: { frames: 3, fps: 1.2, pingpong: true, canvas: 'tall' },
      squat_down: { frames: 16, fps: 8 },   // 2026-11-01 站著→蹲下→站起來（使用者：站著然後蹲下這個動作）
      sit_m: { frames: 1, fps: 0, canvas: 'floor' }, mermaid: { frames: 1, fps: 0, canvas: 'floor' }, sit_v: { frames: 1, fps: 0, canvas: 'floor' },   // mermaid：2026-11-19 聊天黑影脫衣的美人魚坐姿；   // 2026-10-31：坐地 M 字腿／V 字腿（先靜態）
      ass_up: { frames: 1, fps: 0, canvas: 'floor' },   // 2026-11-03 趴跪翹臀（胸貼地、膝跪地、臀翹高；先靜態樣品）
      // 接客偷看（2026-10-10）：側面正交投影、10 格一個抽送循環（慢慢退出→猛地頂進）
      sex_missionary: { frames: 30, fps: 9, canvas: 'peek' }, sex_cowgirl: { frames: 30, fps: 12, canvas: 'peek' },
      sex_doggy: { frames: 30, fps: 12, canvas: 'peek' }, sex_kiss: { frames: 30, fps: 12, canvas: 'peek' },
      sex_reverse: { frames: 30, fps: 12, canvas: 'peek' },
    };
    /** 抽送深度（1＝頂到底、0＝退到最外）；每格停留毫秒。照 mockups/peek/half4.py。 */
    // v3（2026-10-10）：節奏改自然——一輪 5 下、每下 6 格，約 2 下／秒（380～680ms 一下），深淺快慢不一：
    // 一下深慢 → 兩三下快淺（小衝刺）→ 再一下最深最慢。每下用餘弦（不再「啪」一下），頂進比退出略快（55%：45%）。
    // 2026-10-15：使用者：不要忽快忽慢 → 每一下同樣快、同樣深（退出／頂進各半）
    const SEX_STROKES = [[520, 1], [520, 1], [520, 1], [520, 1], [520, 1]];
    const SEX_THRUST = [], SEX_FRAME_MS = [], SEX_DEPTH = [];
    for (const [ms, d] of SEX_STROKES) for (let k = 0; k < 6; k++) {
      const t = k / 6, s = t;   // 退出、頂回各半（等速）
      SEX_THRUST.push(+(d * (.5 + .5 * Math.cos(2 * Math.PI * s))).toFixed(3));
      SEX_FRAME_MS.push(Math.round(ms / 6)); SEX_DEPTH.push(d);
    }
    /** 她被撞的位移比他晚一格才到；撞完多彈一點（跟這一下的深度成正比）。 */
    const HER_J = SEX_THRUST.map((p, i, a) => { const prev = a[(i - 1 + a.length) % a.length]; return .55 * p + .45 * prev + (i % 6 === 1 ? .16 * SEX_DEPTH[i] : 0); });
    /** 上半身（肩、頭）再晚一格：衝擊從骨盆一路傳到頭。 */
    const HER_U = HER_J.map((_, i, a) => a[(i - 1 + a.length) % a.length]);
    const SEX_BOUNCE_GAIN = 3.2;   // 2026-10-15：7 太大（使用者：乳房晃動不對），跳得像脫離身體   // 被撞時乳搖幅度（× CUP_BOUNCE）
    const SEX_POSES = ['sex_missionary', 'sex_cowgirl', 'sex_doggy', 'sex_kiss', 'sex_reverse'];
    /** 偷看的床：床面高度（模型單位，z）。客人剪影跟著這些世界座標畫（escort_peek.js）。 */
    const PEEK_BED_Z = 0;
    function mulT(R, v) { return [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]]; }
    function toLocal(xf, w) { return mulT(xf.R, [w[0] - xf.t[0], w[1] - xf.t[1], w[2] - xf.t[2]]); }
    function toWorld(xf, l) { const v = mulV(xf.R, l); return [v[0] + xf.t[0], v[1] + xf.t[1], v[2] + xf.t[2]]; }
    /** 抽送時她身體被撞的位移 → 乳房阻尼彈簧（同一套 SPRING／CUP_BOUNCE）。回傳 10 格的 [bx,by,bz,sq]（局部座標）。 */
    const sexBounceCache = new Map(), traceCache = new Map();
    /** 身體被撞的位移（amp×HER_J）推一個阻尼彈簧 f0（Hz）／zeta，跑 6 輪取最後一輪：每格的彈簧位移（原始單位）。 */
    function springTrace(amp, f0, zeta) {
      const key = `${amp}|${f0}|${zeta}`;
      if (traceCache.has(key)) return traceCache.get(key);
      const out = springSignal(HER_J.map(v => amp * v), f0, zeta);
      traceCache.set(key, out);
      return out;
    }
    /** 一般版：sig＝每格的位置（循環），回傳每格的彈簧相對位移（同座標；慢半拍跟著的那一邊是 −方向，呼叫端自己決定怎麼用）。 */
    function springSignal(sig, f0, zeta) {
      const w = 2 * Math.PI * f0, n = SEX_THRUST.length;
      const total = SEX_FRAME_MS.reduce((a, b) => a + b, 0) / 1000, steps = 200, dt = total / steps;
      const pos = (tm) => {   // 位置（跟著格的時間內插）
        let acc = 0; for (let i = 0; i < n; i++) { const d = SEX_FRAME_MS[i] / 1000; if (tm < acc + d) { const f = (tm - acc) / d; return sig[i] * (1 - f) + sig[(i + 1) % n] * f; } acc += d; }
        return sig[0];
      };
      let y = 0, v = 0; const out = new Array(n).fill(0);
      for (let c = 0; c < 6; c++) {
        let acc = 0, fi = 0;
        for (let k = 0; k < steps; k++) {
          const tm = k * dt, a = (pos(tm + dt) - 2 * pos(tm) + pos(Math.max(0, tm - dt))) / (dt * dt);
          for (let j = 0; j < 8; j++) { v += (-w * w * y - 2 * zeta * w * v - a) * dt / 8; y += v * dt / 8; }
          if (c === 5 && tm >= acc) { out[fi] = y; acc += SEX_FRAME_MS[fi] / 1000; fi = Math.min(n - 1, fi + 1); }
        }
      }
      return out;
    }
    /** 頭髮甩動（2026-10-15）：頭在世界（側面畫面）的前後 y／上下 z 每格位置 → 彈簧（2.2Hz、阻尼 0.28）→ 每格頭髮的世界位移。 */
    const hairCache = new Map();
    function hairSwing(doll, pose) {
      const key = dollKey(doll) + '|' + pose;
      if (hairCache.has(key)) return hairCache.get(key);
      const n = SEX_THRUST.length, hy = [], hz = [];
      for (let f = 0; f < n; f++) { const h = sexAnchor(doll, pose, f).head; hy.push(h[1]); hz.push(h[2]); }
      const out = [springSignal(hy, 2.2, .28), springSignal(hz, 2.2, .28)];
      hairCache.set(key, out);
      return out;
    }
    function sexBounce(P, doll, axis, amp) {
      const kind = BUILD_SPRING[doll.build] || 'normal', key = `${doll.build}|${doll.cup}|${axis}|${amp}`;
      if (sexBounceCache.has(key)) return sexBounceCache.get(key);
      const [f0, zeta, gain] = SPRING[kind], out = springTrace(amp, f0, zeta);
      // 2026-10-10：原本 ×1.6（D 罩杯只晃 1～2 px，實機看不出來）→ ×5，×7，上限是罩杯半徑的 1.1
      const peak = Math.max(...out.map(Math.abs)) || 1, cb = (CUP_BOUNCE[doll.cup] ?? .35) * gain;
      const cap = cupRadius(P, doll) * .55;
      const res = out.map(o => Math.max(-cap, Math.min(cap, o / peak * cb * SEX_BOUNCE_GAIN)));
      sexBounceCache.set(key, res);
      return res;
    }
    function build(doll, pose, frame, yaw, opts = {}) {
      FOOT_HD = (opts.scale || 1) >= 2;
      ARM_K = opts.armK || 1;
      const P = proportions(doll), sh = makeShape(), b = P.b;
      // 2026-11-25 高跟鞋（doll.heels：true＝4 單位≈6 公分，或給數字）：站著的姿勢才穿；整個人墊高 → P 的高度全部 ＋HEEL
      HEEL = doll.heels && (pose === 'idle' || pose === 'walk') ? (typeof doll.heels === 'number' ? doll.heels : 4) : 0;
      if (HEEL) for (const k of ['H', 'zc', 'chin', 'S', 'C', 'knee', 'hipz', 'ankle']) P[k] += HEEL;
      const hip_x = 5.1 * F(b, 'hip') * (1 + .3 * (F(b, 'thigh') - 1));
      const kx = () => 2.75 + .65 * F(b, 'thigh');   // 2026-10-31：膝蓋微微靠攏（參考圖 Good 2；原 3.2）
      const hip_out = Math.max(9.0 * F(b, 'hip'), hip_x + 4.7 * F(b, 'thigh'));
      const waist_out = 5.9 * F(b, 'waist');
      const bo = bustOuter(P, doll), arm_clear = () => bo * .8 + .5;
      const front = Math.cos(yaw * Math.PI / 180) > -.2;
      const Lt = P.hipz - P.knee, Ls = P.knee - P.ankle;
      const shj = (s, tor, dy = -.4) => [s * 8.3 * F(b, 'sh'), tor.yl(tor.S) + dy, tor.S - SHJ_DZ];
      const phone = (c) => sh.ell(BODY, c, [3.0, .85, 4.6]);
      const NF = (POSES[pose] && POSES[pose].frames) || 1, f = ((frame % NF) + NF) % NF;
      if (pose === 'idle') {
        const cp = 1, w = 1, o = [w * .9 * cp, 0, -.3 * cp];
        sh.off = o;
        const tor = torso(sh, P, doll);
        skirt(sh, P, doll, tor);
        // 2026-11-24 聊天黑影（使用者）：平常站著手不是抱胸、就是放背後、或自然放下（每個魅子固定一種，doll._stance），不是叉腰
        const ST = doll._stance;
        if (ST === 'back' || ST === 'cross') for (const s of [-1, 1]) {
          const sh_j = [s * 8.3 * F(b, 'sh'), -.4, tor.S - SHJ_DZ];
          // 手臂長度照垂手那一版（縮短 ARM_K 後），自己擺：上臂先往外往下到乳房外側（不然整隻躲在身體／乳房後面），前臂再伸向目標
          const eH = [s * Math.max(waist_out + 2.8 * F(b, 'arm') + 1.6, arm_clear()), -1.0, tor.zW - 1], wH = [s * (hip_out + 1.5 * F(b, 'arm') + 1.1), .8, tor.C - 1];
          const dist = (a, c) => hypot3(a[0] - c[0], a[1] - c[1], a[2] - c[2]), L1 = dist(eH, sh_j) * ARM_K, L2 = dist(wH, eH) * ARM_K;
          const toward = (o, t, L) => { const d = [t[0] - o[0], t[1] - o[1], t[2] - o[2]], n = hypot3(d[0], d[1], d[2]) || 1, k = Math.min(L, n) / n; return [o[0] + d[0] * k, o[1] + d[1] * k, o[2] + d[2] * k]; };
          let target, ed;
          if (ST === 'back') {   // 手放背後：上臂沿身體外側往下、手肘往後，前臂往後腰中間
            const zH = tor.zW - .12 * tor.T, by = backSurfaceY(sh, s * 2, zH);
            target = [s * 2, (by === null ? -5 : by) - 1.3, zH];
            ed = [eH[0] - sh_j[0] + s * .8, -3.2, eH[2] - sh_j[2]];
          } else {   // 抱胸：前臂橫在乳房下面、手腕到另一邊（右手在外面低一點）
            const r = tor.cupr || 3, wx = -s * (1.6 + r * .7);
            let zBot = 1e9;   // 乳房真正的最低點（下垂的大胸比 zB−r 低很多；前臂要在它下面）
            for (const p of sh.prims) if (p.part === 'breast' && !p.cloth && p.k === 0 && p.r) zBot = Math.min(zBot, p.c[2] + p.off[2] - p.r[2]);
            if (zBot > 1e8) zBot = tor.zB - r;
            const zA = Math.min(zBot - 1.3, tor.zB - r * .6) - (s > 0 ? .7 : 0);
            const fys = [wx, 0, -wx].map((x) => frontSurfaceY(sh, x, zA)).filter((v) => v !== null);   // 前臂橫過整個肚子：取最凸的（中間）那點，不然中段埋進肚子
            const y = (fys.length ? Math.max(...fys) : tor.yl(zA)) + 1.8 + (s > 0 ? .9 : 0);
            target = [wx, y, zA];
            ed = [s * Math.max(waist_out + 1.2, r * .7 + 3) - sh_j[0], (y - 1.2 - sh_j[1]) / .9, zA - 1.2 - sh_j[2]];   // 手肘在乳房下面、肚子前面（往內收也不會被乳房擋）
          }
          const elbow = toward(sh_j, [sh_j[0] + ed[0] * 9, sh_j[1] + ed[1] * 9, sh_j[2] + ed[2] * 9], L1), wrist = toward(elbow, target, L2);
          const k0 = ARM_K; ARM_K = 1; try { arm(sh, P, sh_j, elbow, wrist); } finally { ARM_K = k0; }   // 長度已經是縮短後的，不再縮
        }
        else for (const s of [-1, 1]) {
          const sh_j = [s * 8.3 * F(b, 'sh'), -.4, tor.S - SHJ_DZ];
          if (s === w && ST !== 'down') {
            const elbow = [s * Math.max(waist_out + 2.8 * F(b, 'arm') + 6.2, hip_out + 2.2), -1.8, tor.zW + 2.5];
            const wrist = [s * (waist_out + (hip_out - waist_out) * .45 + 1.6), .3, tor.zW - .22 * tor.T];
            if (doll._mode) arm(sh, P, sh_j, elbow, wrist);   // 2026-11-20 聊天黑影脫光後的姿勢（手會被拉去遮下體／托胸）：畫完整的手掌、不畫插腰的拳頭
            else { arm(sh, P, sh_j, elbow, wrist, false);
            { const pp = sh.part, wr = sh._arms[sh._arms.length - 1][2]; sh.part = s < 0 ? 'armL' : 'armR'; sh.ell(BODY, [wr[0] - s * .6, wr[1], wr[2] - .6], [1.8, 1.6, 2.1]); sh.prims[sh.prims.length - 1].hand = 2; sh.part = pp; } }   // 插腰的拳頭也算那隻手（聊天黑影手被拉走時拳頭跟著走，不會留在腰上）
          } else {
            const elbow = [s * Math.max(waist_out + 2.8 * F(b, 'arm') + 1.6, arm_clear()), -1.0, tor.zW - 1];
            const wrist = [s * (hip_out + 1.5 * F(b, 'arm') + 1.1), .8, tor.C - 1];
            arm(sh, P, sh_j, elbow, wrist);
          }
        }
        sh.off = [0, 0, 0];
        for (const s of [-1, 1]) {
          // 2026-11-25 高跟鞋：腳尖往外開（站的那隻約 27°、放鬆的那隻約 45°，時裝畫的站法），細跟才從側面露出來
          if (s === w) leg(sh, P, s, [s * hip_x + w * .9 * cp, 0, P.hipz + .2 * cp], [s * kx() + w * .5 * cp, .4, P.knee],
            [s * 3.0 + w * .3 * cp, -.2, P.ankle], HEEL ? [s * .45, .89, 0] : [s * .3, .95, 0]);
          else leg(sh, P, s, [s * hip_x + w * .9 * cp, 0, P.hipz - .9 * cp], [s * kx() + w * 1.6 * cp, .4 + 1.8 * cp, P.knee - .4 * cp],
            [s * 3.5 + w * .4 * cp, .6 * cp, P.ankle + .9 * cp], HEEL ? [s * .7, .71, -.25 * cp] : [s * .35, .9, -.25 * cp]);
        }
        if (front) { sh.off = o; definition(sh, P, tor); }
        sh.off = o;
        if (doll.pubic || doll.labia || doll.pants) { const i0 = sh.prims.length; groin(sh, P, doll, tor); for (let i = i0; i < sh.prims.length; i++) if (sh.prims[i].cloth) sh.prims[i].under = 1; }   // 丁字褲＝內層
        if (doll.cloth || doll.underBra || doll.wear) dress(sh, P, doll, tor);
        hair(sh, P, doll, tor, ({ pony_hi: 3.5, pony_lo: 2.5 }[doll.hair] || 0) * w);
        sh.off = [0, 0, 0];
        return { sh, P };
      }
      if (pose === 'walk') {
        const n = WALK_FRAMES, phase = 2 * Math.PI * (((frame % n) + n) % n) / n;
        // 2026-11-04 opts.stand：站著不動（使用者：近景先讓她站著就好）＝雙腳打直併攏、手不擺、不晃；沒帶時走路完全不變
        const ST = !!opts.stand, legSt = [[0, 0, P.knee], [0, 0, P.ankle], 0];
        const g = ST ? { hipz: P.hipz, [-1]: legSt, [1]: legSt } : gait(P, phase), hipz = g.hipz;
        const bnc = ST ? bounceAt(P, doll, phase, 0).map(() => 0) : bounceAt(P, doll, phase, opts.bounceScale ?? 1);
        if (!ST) {   // 2026-10-31：大奶走路時手臂前擺會打到乳房 → 整胸左右晃（越大越明顯）
          const cb = CUP_BOUNCE[doll.cup] ?? .35;
          if (cb > .55) {
            const hit = Math.max(0, cb - .5) * 2.2 * (opts.bounceScale ?? 1);
            // cos(phase)>0：右手前擺；<0：左手前擺 → 往被打的那一側推
            bnc[0] += hit * Math.cos(phase);
          }
        }
        const tor = torso(sh, P, doll, 0, hipz - P.hipz, .02, bnc);
        const sway = ST ? 0 : 1.2 * Math.cos(phase);
        skirt(sh, P, doll, tor, sway * .5);
        for (const s of [-1, 1]) {
          const [kn, an, lift] = g[s];
          TIPTOE = doll.shoes || ST ? 0 : 1.1;
          leg(sh, P, s, [s * hip_x, 0, hipz], [s * (kx() - .2), kn[1], kn[2]], [s * 2.8, an[1], an[2]],
            [0, .96 - lift * .04, lift > 1 ? -.25 : 0]);
          TIPTOE = 0;
          // pt33u：手臂跟腳反向擺（前後看也要看得出來）——擺幅加大、往前擺時手肘彎、手往身體中線收；往後擺時手往外一點
          const c = ST ? 0 : Math.cos(phase) * (s === 1 ? 1 : -1);
          const swd = 30 * c * (c > 0 ? .8 : 1);
          const sw = swd * Math.PI / 180, fwd = Math.max(0, c), bk = Math.max(0, -c);
          const ex = Math.max(waist_out + 2.8 * F(b, 'arm') + 1.2, arm_clear()) + 1.2 * bk;
          const sh_j = [s * 8.3 * F(b, 'sh'), -1.4, tor.S - SHJ_DZ];
          const elbow = [s * ex, -1.6 + 19 * Math.sin(sw), sh_j[2] - 19 * Math.cos(sw)];
          const fa = sw + (.12 + .55 * fwd) * Math.sign(sw || 1);
          const wx = Math.max(hip_out + 1.5 * F(b, 'arm') + .4 - 3.2 * fwd + 1.5 * bk, ex - 2.5 * fwd + .5);
          const wrist = [s * wx, elbow[1] + 15 * Math.sin(fa), elbow[2] - 15 * Math.cos(fa)];
          arm(sh, P, sh_j, elbow, wrist);
        }
        if (front) { definition(sh, P, tor); if (!doll.skirt) inguinal(sh, P, tor); }
        if (FOOT_HD && Math.cos(yaw * Math.PI / 180) < .35) hdBackLines(sh, P, tor);
        if (doll.pubic || doll.labia || doll.pants) { const i0 = sh.prims.length; groin(sh, P, doll, tor); for (let i = i0; i < sh.prims.length; i++) if (sh.prims[i].cloth) sh.prims[i].under = 1; }   // 丁字褲＝內層
        if (doll.cloth || doll.underBra || doll.wear) dress(sh, P, doll, tor);
        hair(sh, P, doll, tor, -sway);
        return { sh, P };
      }
      if (pose === 'sit') {
        const seat = opts.seat ?? 35, hipz = seat + 3.8;
        const hip_y = -5.5;
        const br = frame % 2 ? .4 : 0;   // frame 1：吸氣（活動「正坐」的呼吸循環）
        const tor = torso(sh, P, doll, hip_y, hipz - P.hipz + br * .25, -.02, [0, 0, br * .5, 0]);
        const kz = P.ankle + Ls, ky = hip_y + Math.sqrt(Math.max(1, Lt * Lt - (hipz - kz) ** 2));
        for (const s of [-1, 1]) {
          leg(sh, P, s, [s * hip_x, hip_y, hipz], [s * kx(), ky, kz], [s * 3.0, ky - 1.0, P.ankle], [s * .15, .98, 0]);
          const sh_j = [s * 8.3 * F(b, 'sh'), hip_y - .6, tor.S - SHJ_DZ];
          const elbow = [s * (waist_out + 2.8 * F(b, 'arm') + 1.4), hip_y + 1.5, tor.zW - 2];
          const wrist = [s * 5.0 * F(b, 'hip'), hip_y + 10.5, hipz + 4.6 * F(b, 'thigh')];
          arm(sh, P, sh_j, elbow, wrist);
        }
        if (doll.skirt) { const hip_r = 9.2 * F(b, 'hip'); sh.ell(BODY, [0, hip_y + 4.5, hipz + 2.4], [hip_r * 1.1, doll.skirt === 'short' ? 9.5 : 12.5, 3.6]); }
        if (front) definition(sh, P, tor);
        hair(sh, P, doll, tor);
        return { sh, P };
      }
      // -------------------------------------------------- activity poses（房間活動；小循環動作）
      const standLegs = (shift = 0, bend = 0, tip = 0) => {   // 兩腳站；bend>0 右腳（+1）微彎，<0 左腳
        for (const s of [-1, 1]) {
          const k = (s === 1 ? Math.max(0, bend) : Math.max(0, -bend));
          leg(sh, P, s, [s * hip_x + shift, 0, P.hipz + tip - .9 * k], [s * kx() + shift + s * .2 * k, .4 + 1.8 * k, P.knee + tip - .4 * k],
            [s * 3.0 + shift * .4, -.2 + .6 * k, P.ankle + tip + .9 * k], [s * .3, .95 - .5 * (tip > .5 ? 1 : 0), tip > .5 ? -.7 : -.25 * k]);
        }
      };
      if (pose === 'hug_knees') {             // 坐地抱膝（呼吸）
        const br = f ? .45 : 0, dz = 2.6 - P.C, hz = P.hipz + dz;
        const tor = torso(sh, P, doll, -1.5, dz + br * .3, .08, [0, 0, br * .5, 0]);
        let knees = {};
        for (const s of [-1, 1]) {
          const hip = [s * hip_x, -1.5, hz], ankle = [s * 3.6, 15, P.ankle];
          const knee = ik(hip, ankle, Lt, Ls, [s * .15, .2, 1]);
          knees[s] = knee;
          leg(sh, P, s, hip, knee, ankle, [s * .2, .98, 0]);
        }
        for (const s of [-1, 1]) {
          const k = knees[s];
          arm(sh, P, shj(s, tor), [s * Math.max(hip_out + 1.2, Math.abs(k[0]) + 6), k[1] - 1.5, k[2] - 5], [s * 1.4, k[1] + 4.2, k[2] - 9.5]);
        }
        if (doll.skirt) sh.ell(BODY, [0, 2, hz + 1.5], [9.2 * F(b, 'hip') * 1.1, 8, 3]);
        hair(sh, P, doll, tor);
        return { sh, P };
      }
      if (pose === 'ass_up') {   // 2026-11-03 趴跪翹臀（使用者：趴著、臀部翹起來；看點＝乳房在地上被壓軟、臀部和腰背的線條）
        // v2（使用者給 3 張參考圖）：大腿接近垂直（膝蓋在髖正下方、約一個髖寬），軀幹從翹高的臀部一路斜下到肩膀貼地，腰腹離地；
        // 前臂在頭前交疊、頭枕在手臂上；乳房擺好姿勢後從胸口往下垂、壓在地上往兩側擠。
        // 做法：軀幹（不含頭、不含乳房）＋背部線條先在站立座標建好 → 依高度分段轉（輕微塌腰）→ 二分法找前傾角讓肩膀落地；
        //   腳也換算回站立座標建（之後跟骨盆一起轉），所以下身（陰唇、陰毛）能像站姿一樣沿著有大腿的身體表面貼。
        sh.floor = true;
        // v3（使用者：臀肉要出來；腰微微下凹；大腿微微往兩側開，陰唇朝後）：腰背分三段——骨盆（在下腰轉）、腰（基準）、胸口（在上腰轉）
        const g = opts.assUp || {}, A_CH = g.chest ?? 56, A_PEL = g.pelvis ?? 95;   // 度：A_PEL 骨盆轉到臀部的面朝上偏後；A_CH 胸口往回仰（比腰平＝微凹）
        const i0 = sh.prims.length;
        const tor = torso(sh, P, { ...doll, _noBust: true, _butt: g.butt ?? 1.25, _buttLines: true }, 0, 0, 0, [0, 0, 0, 0], true);
        if (FOOT_HD) {
          hdBackLines(sh, P, tor, g.backLines ?? (63 & ~8 & ~4));   // 站姿的臀下摺會被拉成一條橫線、腰窩會在臀頂凸出兩個小角 → 都不用
          // 臀下緣：沿每片臀肉的下半圈畫 U 形弧（從背後看是兩個圓臀的下緣，接到大腿）
          const bb2 = F(b, 'butt') * (g.butt ?? 1.25), zc2 = tor.C + .09 * tor.T + 1.1 * b.perk, rx = 4.5 * bb2 * .9, rz = 4.6 * bb2 * .88;
          for (const s of [-1, 1]) {
            const cx = s * 3.7 * F(b, 'hip'), pts = [];
            for (let k = 0; k <= 8; k++) { const a = (200 + 140 * k / 8) * Math.PI / 180; pts.push([cx + s * rx * Math.cos(a) * (s > 0 ? 1 : -1) * s, zc2 + rz * Math.sin(a)]); }
            if (g.foldArc) backMarks(sh, pts, .3, .42);   // 2026-11-03 使用者：這條線不對 → 預設不畫（靠臀肉描邊）
          }
        }
        // v4（使用者：胸後背要是一條完美的弧線，不要鼓起來）：沿脊椎連續彎——每個高度 z 的轉角 θ(z) 平滑變化，
        // 位置沿著彎過的脊椎積分（c(z)＝∫R(θ)·ẑ），所以沒有分段硬轉的折角：
        //   骨盆（z≤zP）整塊轉 A_PEL（臀部的面朝上偏後）→ 下腰平滑轉回 0（微微下凹）→ 腰到肩膀角度均勻漸變到 A_CH（一條順的弧）
        const sm = u => u * u * (3 - 2 * u), cl = u => Math.max(0, Math.min(1, u));
        const zP = tor.C + .12 * tor.T, zW0 = tor.zW + 1, zS = tor.S - 1;
        const th = z => z <= zP ? A_PEL : z <= zW0 ? A_PEL * (1 - sm((z - zP) / (zW0 - zP))) : A_CH * cl((z - zW0) / (zS - zW0));
        const SPZ = [], SPC = [], z0s = tor.C - 30, dz0 = .25;   // 脊椎曲線表：從腰 zW0 往上下積分
        { const n = Math.ceil(70 / dz0), iw = Math.round((zW0 - z0s) / dz0); for (let k = 0; k <= n; k++) SPZ.push(z0s + k * dz0);
          SPC[iw] = [0, tor.yl(zW0), zW0];
          const step = (zz, sgn) => { const R = rotX(th(zz)), d = mulV(R, [0, 0, 1]); return d.map(v => v * dz0 * sgn); };
          for (let k = iw + 1; k <= n; k++) { const d = step(SPZ[k] - dz0 / 2, 1); SPC[k] = SPC[k - 1].map((v, i) => v + d[i]); }
          for (let k = iw - 1; k >= 0; k--) { const d = step(SPZ[k] + dz0 / 2, -1); SPC[k] = SPC[k + 1].map((v, i) => v + d[i]); } }
        const spineAt = z => { const u = Math.max(0, Math.min(SPZ.length - 1.001, (z - z0s) / dz0)), k = Math.floor(u), f = u - k; return SPC[k].map((v, i) => v + (SPC[k + 1][i] - v) * f); };
        const bendXf = z => { const R = rotX(th(z)), c = spineAt(z), q = mulV(R, [0, tor.yl(z), z]); return { R, t: [c[0] - q[0], c[1] - q[1], c[2] - q[2]] }; };
        // 髖高：大腿往前 TH、往兩側打開 KNEE（膝蓋離髖的橫向距離＝hip_x×KNEE）時，剛好用完大腿長＋膝蓋厚度（打越開髖越低）
        const TH = (g.thighAng ?? 4) * Math.PI / 180, KNEE = g.knee ?? 2.0, hzT = Math.sqrt(Math.max(4, Lt * Lt - (hip_x * KNEE) ** 2 - (Lt * Math.sin(TH)) ** 2)) + 2.0;
        const placeAt = (beta) => { const R0 = { R: rotX(-(90 + beta)), t: [0, 0, 0] }, hw = toWorld(compose(R0, bendXf(P.hipz)), [0, 0, P.hipz]); return { R: R0.R, t: [-hw[0], -hw[1], hzT - hw[2]] }; };
        const shL = [0, tor.yl(tor.S) - .4, tor.S - SHJ_DZ], shZ = g.shoulderZ ?? 12;   // 肩關節離地高度（胸口壓地、頭枕在手臂上，肩膀不貼地）
        let lo = -10, hi = 80;
        for (let it = 0; it < 40; it++) { const m = (lo + hi) / 2; if (toWorld(compose(placeAt(m), bendXf(shL[2])), shL)[2] > shZ) lo = m; else hi = m; }
        const BETA = (lo + hi) / 2, BODYX = placeAt(BETA);
        sh._assUp = { BETA, hz: hzT };
        const CH = compose(BODYX, bendXf(tor.S)), PEL = compose(BODYX, bendXf(tor.C - 4));
        // 下身：先放一雙站姿的臨時腿（只當表面用），陰唇／陰毛照站姿貼好後把臨時腿刪掉 → 跟著骨盆轉
        // （這個姿勢髖彎很深，站立座標裡真正的大腿會擋在胯下前面，貼上去會浮在外面）
        if (doll.pubic || doll.labia || doll.pants) {
          const t0 = sh.prims.length;
          for (const s of [-1, 1]) leg(sh, P, s, [s * hip_x, 0, P.hipz], [s * kx(), .4, P.knee], [s * 3.0, -.2, P.ankle], [s * .3, .95, 0]);
          const t1 = sh.prims.length;
          groin(sh, P, { ...doll, labia: null }, tor);   // 陰毛／丁字褲照站姿貼；陰唇擺好姿勢後從正後方貼（labiaBack）
          sh.prims.splice(t0, t1 - t0);
        }
        for (let i = i0; i < sh.prims.length; i++) { const p = sh.prims[i]; p.xf = compose(BODYX, bendXf(p.bc[2] + p.off[2])); }
        sh.xf = null;
        const crW = toWorld(compose(BODYX, bendXf(tor.C)), [0, tor.yl(tor.C) + .5, tor.C + .6]);   // 胯下中心（世界）
        for (const s of [-1, 1]) {   // 腳（世界座標）：膝蓋在髖正下方略往外，小腿平貼地往後，腳背貼地
          const hip = toWorld(PEL, [s * hip_x, 0, P.hipz]), kz = 2.0, dx = s * hip_x * KNEE;   // 雙腿往兩側打開
          const dy = Math.sqrt(Math.max(1, Lt * Lt - dx * dx - (hip[2] - kz) ** 2)) * Math.sign(g.thighAng ?? 4);
          const knee = [hip[0] + dx, hip[1] + dy, kz], ankle = [knee[0] - s * .6, knee[1] - Ls * .97, 1.35];
          leg(sh, P, s, hip, knee, ankle, [0, -1, -.12]);
        }
        if (doll.labia) labiaBack(sh, doll, tor.C, crW[2] + (g.vulvaZ ?? 0));   // 陰唇：從正後方貼（腳建好之後，表面才對）
        // 乳房（世界座標）：從胸口的乳根往下垂到地板，壓扁成貼地的軟團、往兩側擠；地板切平
        {
          const r = cupRadius(P, doll), cs = F(b, 'chest') ** .5, zA = tor.S - .16 * tor.T, q = g.press ?? 1;
          sh.bust = true;
          for (const s of [-1, 1]) {
            const root = toWorld(CH, [s * (2.7 + r * .25) * cs, tor.yl(zA) + 2.4 * cs + r * .2, zA - r * .2]);
            // 一團沉甸甸的軟肉：乳根寬、往下越來越飽滿，底部壓在地上攤開（不是細柱子）
            const rz = Math.max(r * .55, Math.min(r * .95, root[2] * .45)), flat = [root[0] + s * r * .3, root[1] - r * .1, rz * .6];
            const mid = [(root[0] + flat[0]) / 2 + s * r * .1, (root[1] + flat[1]) / 2, (root[2] + flat[2]) / 2];
            sh.ell(BODY, root, [r * .85, r * .8, r * .8]);
            sh.cone(BODY, root, mid, r * .85, r * 1.0);
            sh.cone(BODY, mid, flat, r * 1.0, r * 1.1);
            sh.ell(BODY, flat, [r * (1.15 + .3 * q), r * (1.1 + .2 * q), rz]);
            sh.ell(BODY, [flat[0] + s * r * (.85 + .3 * q), flat[1] - r * .1, rz * .55], [r * (.6 + .2 * q), r * .8, rz * .8]);   // 往外擠出來的肉
          }
          sh.bust = false;
        }
        const Lu = P.H * .16, Lf = P.H * .14;
        for (const s of [-1, 1]) {   // 前臂在頭前方交疊、平放地上
          const sj = toWorld(CH, [s * 8.3 * F(b, 'sh'), tor.yl(tor.S) - .4, tor.S - SHJ_DZ]);
          const eW = [sj[0] + s * 3.2, sj[1] + Lu * .72, 1.8], wW = [-s * 3.0, eW[1] + Lf * .55 + (s > 0 ? 1.2 : 0), s > 0 ? 3.0 : 1.5];
          arm(sh, P, sj, eW, wW);
        }
        // 頭：側臉朝下枕在交疊的前臂上
        const neck = [0, tor.yl(tor.S), tor.S + 1.5], headR = mulR(rotX(g.headUp ?? 40), rotZ(g.headTurn ?? 55));
        const ih = sh.prims.length, HX = compose(CH, about(headR, neck)); sh.xf = { R: HX.R, t: HX.t.slice() };
        headPart(sh, P, tor.yl, tor.zc, doll);
        let zmin = 1e9; for (let i = ih; i < sh.prims.length; i++) { const p = sh.prims[i], w = toWorld(p.xf, p.bc); zmin = Math.min(zmin, w[2] - p.br * .7); }
        sh.xf.t[2] += (g.headZ ?? 3.2) - zmin;   // 頭整顆抬到枕在手臂上的高度（同一個 xf 物件，已建的頭零件一起動）
        hair(sh, P, doll, tor, 0, mulT(mulR(CH.R, headR), [0, 0, -1]));
        sh.xf = null; sh.floor = false;
        return { sh, P };
      }
      if (pose === 'mermaid') {   // 2026-11-19 聊天黑影脫衣時（使用者）：美人魚坐姿（横座り，照使用者參考圖）——
        //   膝蓋往她左邊（＋x）、腳往她右邊（−x）：右腿大腿往前、小腿往右邊折、腳在右邊屁股旁；左腿大腿躺在地上往左、小腿收在大腿下面往後。
        //   大腿從根部扭轉（正面朝內）、膝關節斜、屁股和右腳之間有段差（sitLeg）。右手撐地、左手放在左大腿上。
        sh.floor = true;
        const dz = 2.4 - P.C, hz = P.hipz + dz, hy = -1.2;
        const tor = torso(sh, P, doll, hy, dz, -.03);
        const Hr = [-hip_x, hy, hz], Hl = [hip_x, hy, hz];
        // 右腿（−1）：腳在右邊屁股旁、腳尖往後往外
        const Ar = [-(hip_x + Ls * .5), hy + Ls * .12, 2.0];
        const Kr = ik(Hr, Ar, Lt, Ls, [.35, 1, .45]);
        sitLeg(sh, P, -1, Hr, Kr, Ar, [-.5, -.82, -.15], [.55, .2, .8]);
        // 左腿（＋1）：大腿躺在地上往左前、小腿從膝蓋往後收到大腿下面
        const Kl0 = [Hl[0] + Lt * .82, hy + Lt * .5, 3.2];
        const Al = [Kl0[0] - Ls * .42, Kl0[1] - Ls * .88, 1.8];
        const Kl = ik(Hl, Al, Lt, Ls, [.85, .5, .25]);
        sitLeg(sh, P, 1, Hl, Kl, Al, [-.3, -.92, -.2], [-.45, .25, .85]);
        {   // 段差①：右邊屁股坐在折起來的右腳上方，肉往外鼓出來；左邊屁股被地板壓扁
          const bt = F(b, 'butt');
          sh.ell(BODY, [-(hip_x + 1.6), hy - 2.6, 4.6], [5.6 * bt, 6.0 * bt, 3.9]);
          sh.ell(BODY, [hip_x + 1.2, hy - 2.6, 2.3], [5.3 * bt, 5.8 * bt, 2.7]);
        }
        {   // 右手撐在身旁地上（右腳後面一點、手肘微彎）
          const s = -1, sj = shj(s, tor), wrist = [s * (hip_out + 4.4), hy - 4.5, 2.8];
          const elbow = [(sj[0] + wrist[0]) / 2 + s * 1.8, (sj[1] + wrist[1]) / 2 + .2, (sj[2] + wrist[2]) / 2 + 1];
          arm(sh, P, sj, elbow, wrist);
        }
        {   // 左手放在左大腿上
          const s = 1, sj = shj(s, tor), m = [Hl[0] + (Kl[0] - Hl[0]) * .5, Hl[1] + (Kl[1] - Hl[1]) * .5, Hl[2] + (Kl[2] - Hl[2]) * .5];
          const wrist = [m[0] - 1, m[1] - .5, m[2] + 4.2], elbow = [s * (waist_out + 4.6), hy + 1.5, tor.zW - 3];
          arm(sh, P, sj, elbow, wrist);
        }
        if (front) definition(sh, P, tor);
        if (!doll.pants) inguinal(sh, P, tor);
        if (doll.pubic || doll.labia || doll.pants) { const i0 = sh.prims.length; groin(sh, P, doll, tor); for (let i = i0; i < sh.prims.length; i++) if (sh.prims[i].cloth) sh.prims[i].under = 1; }
        if (doll.cloth || doll.underBra || doll.wear) dress(sh, P, doll, tor);
        hair(sh, P, doll, tor);
        return { sh, P };
      }
      if (pose === 'sit_m' || pose === 'sit_v') {   // 2026-10-31：坐在地上、雙腿打開；上身微微往後靠，兩手撐在身後地上
        sh.floor = true;   // 地板以下切掉（手掌撐地不會穿出地面）
        const dz = 2.4 - P.C, hz = P.hipz + dz, hy = -1.5;
        const tor = torso(sh, P, doll, hy, dz, -.16);
        for (const s of [-1, 1]) {
          const hip = [s * hip_x, hy, hz];
          let knee, ankle, toe;
          if (pose === 'sit_m') {   // M 字：膝蓋立起往兩邊倒，腳板踩地、腳跟靠近屁股
            ankle = [s * 10.5, hy + 15.5, P.ankle];
            knee = ik(hip, ankle, Lt, Ls, [s * 1, .1, .55]);
            toe = [s * .35, .94, 0];
          } else {              // V 字：兩腿伸直往兩邊張開，腳跟貼地、腳尖朝上
            const a = 33 * Math.PI / 180, L = (Lt + Ls) * .985, fz = P.ankle - .4 - hz;
            const hor = Math.sqrt(Math.max(1, L * L - fz * fz));
            ankle = [hip[0] + s * hor * Math.sin(a), hy + hor * Math.cos(a), P.ankle - .4];
            knee = ik(hip, ankle, Lt, Ls, [0, 0, 1]);
            toe = [s * .3, .35, .89];
          }
          leg(sh, P, s, hip, knee, ankle, toe);
          // 2026-10-31：坐在地上，屁股和大腿外側被地板壓扁往外擠（參考蹲姿速寫）
          const bt = F(b, 'butt'), th = F(b, 'thigh');
          sh.ell(BODY, [s * (hip_x + 1.4), hy - 2.8, 2.2], [5.4 * bt, 6.0 * bt, 2.7]);
          if (pose === 'sit_v') { const u = .3, q = [hip[0] + (knee[0] - hip[0]) * u, hip[1] + (knee[1] - hip[1]) * u, 2.0]; sh.ell(BODY, [q[0] + s * 1.2, q[1], q[2]], [4.6 * th, 4.8 * th, 2.4]); }
        }
        for (const s of [-1, 1]) {   // 手撐在身後地上（手肘伸直、往外一點）
          const sj = shj(s, tor), wrist = [s * (hip_out + 2.2), hy - 9.5, 3.2];
          const elbow = [(sj[0] + wrist[0]) / 2 + s * 1.6, (sj[1] + wrist[1]) / 2 - .6, (sj[2] + wrist[2]) / 2];
          arm(sh, P, sj, elbow, wrist);
        }
        if (front) definition(sh, P, tor);
        // 鼠蹊部摺線：從髖骨外上方斜斜往下收到胯下兩側（大腿根跟骨盆的交界）
        inguinal(sh, P, tor);
        if (doll.pubic || doll.labia || doll.pants) groin(sh, P, doll, tor);
        hair(sh, P, doll, tor);
        return { sh, P };
      }
      if (pose === 'squat_down') {   // 2026-11-01 站著蹲下再站起來：16 格一個循環，u＝0 站直 → 1 蹲到底（緩動：兩端慢、中間快）
        const u = (1 - Math.cos(2 * Math.PI * f / NF)) / 2, e = u * u * (3 - 2 * u), L = (a, b) => a + (b - a) * e, LV = (A, B) => A.map((v, i) => L(v, B[i]));
        const dz = L(-.4, 17 - P.C), hz = P.hipz + dz, lean = L(0, .26);
        const tor = torso(sh, P, doll, 0, dz, lean);
        const knees = {};
        for (const s of [-1, 1]) {
          const hip = [s * hip_x, 0, hz], ankle = LV([s * 3.0, .2, P.ankle], [s * 4.2, 3.5, P.ankle]);
          knees[s] = ik(hip, ankle, Lt, Ls, LV([s * .05, 1, 0], [s * .25, 1, .35]));
          leg(sh, P, s, hip, knees[s], ankle, LV([s * .3, .95, 0], [s * .2, .98, 0]));
        }
        for (const s of [-1, 1]) {   // 手：垂在身側 → 放在膝蓋上
          const k = knees[s], hangE = [s * Math.max(waist_out + 2.8 * F(b, 'arm') + 1.6, arm_clear()), -1.0, tor.zW - 1], hangW = [s * (hip_out + 1.5 * F(b, 'arm') + 1.1), .8, tor.C - 1];
          arm(sh, P, shj(s, tor), LV(hangE, [s * (hip_out + 1.5), k[1] - 6, k[2] + 6]), LV(hangW, [s * 2.2, k[1] + 2.5, k[2] + 2]));
        }
        if (front) { definition(sh, P, tor); if (!doll.skirt) inguinal(sh, P, tor); }
        hair(sh, P, doll, tor);
        return { sh, P };
      }
      if (pose === 'crouch') {                 // 蹲角落背對（輕輕前後晃）
        const dz = 17 - P.C, hz = P.hipz + dz, lean = f ? .3 : .26;
        const tor = torso(sh, P, doll, f ? .4 : 0, dz, lean);
        const knees = {};
        for (const s of [-1, 1]) {
          const hip = [s * hip_x, 0, hz], ankle = [s * 4.2, 3.5, P.ankle];
          knees[s] = ik(hip, ankle, Lt, Ls, [s * .25, 1, .35]);
          leg(sh, P, s, hip, knees[s], ankle, [s * .2, .98, 0]);
        }
        for (const s of [-1, 1]) {
          const k = knees[s];
          arm(sh, P, shj(s, tor), [s * (hip_out + 1.5), k[1] - 6, k[2] + 6], [s * 2.2, k[1] + 2.5, k[2] + 2]);
        }
        if (doll.skirt) sh.ell(BODY, [0, 1, hz], [9.2 * F(b, 'hip') * 1.15, 9, 4]);
        hair(sh, P, doll, tor);
        return { sh, P };
      }
      if (pose === 'stretch') {                // 伸懶腰（踮腳、手往上延伸）
        const k = [0, .6, 1][f], tip = 1.7 * k;
        const tor = torso(sh, P, doll, 0, tip, -.03 * k);
        skirt(sh, P, doll, tor);
        standLegs(0, 0, tip);
        for (const s of [-1, 1]) arm(sh, P, shj(s, tor), [s * (9.4 - .6 * k), .2, tor.S + 10 + 4 * k], [s * (7.2 + 1.8 * k), .8, tor.S + 24 + 6 * k]);
        hair(sh, P, doll, tor);
        return { sh, P };
      }
      if (pose === 'wall_lean') {              // 靠牆站、雙手抱胸、一腳踩牆（呼吸）
        const br = f ? .4 : 0;
        const tor = torso(sh, P, doll, -1.2, br * .25, -.04, [0, 0, br * .5, 0]);
        skirt(sh, P, doll, tor);
        leg(sh, P, -1, [-hip_x, -1.2, P.hipz], [-kx(), -.8, P.knee], [-3.2, -1.4, P.ankle], [-.3, .95, 0]);
        const hip = [hip_x, -1.2, P.hipz - .6], ankle = [3.8, -6.8, P.knee * .5];
        leg(sh, P, 1, hip, ik(hip, ankle, Lt, Ls, [.2, 1, 0]), ankle, [.1, -.25, -.96]);
        const wz = Math.min(tor.zW + 3.5, tor.zB - tor.cupr * .86 - 1.2);
        for (const s of [-1, 1]) arm(sh, P, shj(s, tor), [s * (waist_out + 2.6), tor.yl(tor.zW) + 3.6, wz - 2],
          [-s * (waist_out - .8), tor.yl(tor.zW) + 6.4 + (s > 0 ? .9 : 0), wz]);
        hair(sh, P, doll, tor);
        return { sh, P };
      }
      if (pose === 'sway' || pose === 'restless') {   // 哼歌晃身體／坐立不安（重心左右換）
        const ph = 2 * Math.PI * f / NF, sn = Math.sin(ph), cs = Math.cos(ph);
        const ang = (pose === 'sway' ? 6 : 3) * sn, shift = (pose === 'sway' ? -1.0 : -.8) * sn;
        sh.xf = compose({ R: rotY(0), t: [shift, 0, 0] }, about(rotY(ang), [0, 0, P.hipz]));
        const tor = torso(sh, P, doll, 0, 0, pose === 'restless' ? .04 : 0);
        skirt(sh, P, doll, tor, -2 * sn);
        if (pose === 'sway') {
          for (const s of [-1, 1]) {
            const sw = s * sn;
            arm(sh, P, shj(s, tor), [s * Math.max(waist_out + 2.8 * F(b, 'arm') + 2.2, arm_clear()), -1 + 2.5 * sw, tor.zW + 1 + 1.5 * cs * s],
              [s * (hip_out + 2.4), 2.5 + 4 * sw, tor.C + 1 + 2 * Math.max(0, sw)]);
          }
        } else {
          // 一手抱著另一隻手臂、腳尖內八
          arm(sh, P, shj(1, tor), [Math.max(waist_out + 2.8 * F(b, 'arm') + 1.4, arm_clear()), -.8, tor.zW - 1], [hip_out + 1.4, .8, tor.C]);
          arm(sh, P, shj(-1, tor), [-(waist_out + 1.6), Math.max(3.2, bo * .55), tor.zW + 1], [waist_out + 2.2, Math.max(4, bo * .5), tor.zW - 4]);
        }
        hair(sh, P, doll, tor, -3 * sn);
        sh.xf = null;
        const bend = sn > .3 ? 1 : sn < -.3 ? -1 : 0;
        if (pose === 'sway') standLegs(shift, bend * .8);
        else for (const s of [-1, 1]) {
          const kb = (s === 1 ? Math.max(0, bend) : Math.max(0, -bend)) * .7;
          leg(sh, P, s, [s * hip_x + shift, 0, P.hipz - .8 * kb], [s * (kx() - 1.6) + shift, .8 + 1.6 * kb, P.knee - .3 * kb],
            [s * 3.4 + shift * .4, .2 + .5 * kb, P.ankle + .8 * kb], [-s * .25, .96, -.2 * kb]);
        }
        return { sh, P };
      }
      if (pose === 'stare') {                  // 走到畫面前盯著你：手背在後、身體前傾、踮一下
        const tip = f ? .9 : 0;
        const tor = torso(sh, P, doll, 0, tip, .07);
        skirt(sh, P, doll, tor);
        for (const s of [-1, 1]) arm(sh, P, shj(s, tor), [s * (waist_out + 2.4), -4.2, tor.zW + .5], [s * 1.9, -6.6, tor.C + 4.5], false);
        for (const s of [-1, 1]) leg(sh, P, s, [s * hip_x, 0, P.hipz + tip], [s * (kx() - .5), .6, P.knee + tip], [s * 2.6, .2, P.ankle + tip],
          [s * .15, .98 - .4 * (tip ? 1 : 0), tip ? -.45 : 0]);
        if (front) definition(sh, P, tor);
        hair(sh, P, doll, tor);
        return { sh, P };
      }
      if (pose === 'twirl') {                  // 撥頭髮／捲髮尾（無聊、害羞）：一手叉腰、一手在耳邊繞
        const w = 1, o = [.9, 0, -.3], th = 2 * Math.PI * f / NF;
        sh.off = o;
        const tor = torso(sh, P, doll);
        skirt(sh, P, doll, tor);
        const sj = shj(w, tor, 0);
        const wrist = [w * (waist_out + (hip_out - waist_out) * .45 + 1.6), .3, tor.zW - .22 * tor.T];
        arm(sh, P, sj, [w * Math.max(waist_out + 2.8 * F(b, 'arm') + 6.2, hip_out + 2.2), -1.8, tor.zW + 2.5], wrist, false);
        sh.ell(BODY, [wrist[0] - w * .6, wrist[1], wrist[2] - .6], [1.8, 1.6, 2.1]);
        const r = [-(7.8 + .9 * Math.cos(th)), 2.6 + .9 * Math.sin(th), tor.zc - 4 + 1.1 * Math.sin(th)];
        arm(sh, P, shj(-1, tor, 0), [-(Math.max(waist_out + 5, bo * .9) + 3.5), 3.5, tor.S - 7], r);
        sh.off = [0, 0, 0];
        for (const s of [-1, 1]) {
          if (s === w) leg(sh, P, s, [s * hip_x + .9, 0, P.hipz + .2], [s * kx() + .5, .4, P.knee], [s * 3.0 + .3, -.2, P.ankle], [s * .3, .95, 0]);
          else leg(sh, P, s, [s * hip_x + .9, 0, P.hipz - .9], [s * kx() + 1.6, 2.2, P.knee - .4], [s * 3.5 + .4, .6, P.ankle + .9], [s * .35, .9, -.25]);
        }
        sh.off = o;
        if (front) definition(sh, P, tor);
        hair(sh, P, doll, tor, 2);
        sh.off = [0, 0, 0];
        return { sh, P };
      }
      if (pose === 'lie_phone') {              // 仰躺滑手機：一腳屈膝、雙手舉著手機
        sh.xf = { R: rotX(90), t: [0, P.H * .45, 7.2] }; sh.floor = true;
        const tor = torso(sh, P, doll, 0, 0, 0, [0, 0, f ? .35 : 0, 0]);
        skirt(sh, P, doll, tor);
        leg(sh, P, -1, [-hip_x, 0, P.hipz], [-kx(), .4, P.knee], [-3.2, -.2, P.ankle], [-.4, .9, 0]);
        const hip = [hip_x, 0, P.hipz], ankle = [3.8 + (f ? .5 : 0), -3.6, P.knee * .62];
        leg(sh, P, 1, hip, ik(hip, ankle, Lt, Ls, [.15, 1, 0]), ankle, [.2, -.1, -.98]);
        const lift = f ? .6 : 0;
        for (const s of [-1, 1]) arm(sh, P, shj(s, tor), [s * (waist_out + 3.6), -3.2, tor.S - 10], [s * 2.8, 9 + lift, tor.S + 1]);
        phone([0, 11.6 + lift, tor.S + 4.6]);
        hair(sh, P, doll, tor);
        sh.xf = null; sh.floor = false;
        return { sh, P };
      }
      if (pose === 'prone_kick') {             // 趴地撐手肘、小腿交互晃
        const lower = { R: rotX(-90), t: [0, -P.H * .5, 5.6] };
        const upper = compose(lower, about(rotX(36), [0, 0, P.hipz]));
        sh.floor = true;
        sh.xf = upper;
        const tor = torso(sh, P, doll);
        for (const s of [-1, 1]) arm(sh, P, shj(s, tor), [s * (waist_out + 2.8), 10, tor.S - 18], [s * 2.6, 5, tor.S + 1.5]);
        hair(sh, P, doll, tor);
        sh.xf = lower;
        skirt(sh, P, doll, tor);
        const ph = 2 * Math.PI * f / NF;
        for (const s of [-1, 1]) {
          const al = (62 + 30 * Math.sin(ph) * s) * Math.PI / 180;
          const knee = [s * kx(), .4, P.knee], ankle = [s * 3.0, .4 - Ls * Math.sin(al), P.knee - Ls * Math.cos(al)];
          leg(sh, P, s, [s * hip_x, 0, P.hipz], knee, ankle, [0, -Math.sin(al), -Math.cos(al)]);
        }
        sh.xf = null; sh.floor = false;
        return { sh, P };
      }
      if (pose === 'sleep_curl') {             // 側躺蜷著睡（呼吸起伏）
        const br = f ? .45 : 0;
        sh.xf = { R: rotY(-90), t: [P.H * .56, 0, Math.max(hip_out - 1, 8.3 * F(b, 'sh') + 1.2)] }; sh.floor = true;
        const tor = torso(sh, P, doll, 0, br * .2, .14, [0, 0, br * .6, 0]);
        for (const s of [-1, 1]) {
          const fw = s > 0 ? 2.5 : 0, a75 = 75 * Math.PI / 180;
          const hip = [s * hip_x * .85, 0, P.hipz];
          const knee = [s * kx() * .8, Lt * Math.sin(a75) + fw, P.hipz - Lt * Math.cos(a75)];
          const ankle = [s * 2.6, knee[1] - Ls * .55, knee[2] - Ls * .83];
          leg(sh, P, s, hip, knee, ankle, [0, -.25, -.97]);
          arm(sh, P, shj(s, tor), [s * (waist_out + 1) * .8, 8 + fw, tor.zW + 4], [s * 1.6, 11 + fw * .4, tor.S + 2]);
        }
        if (doll.skirt) sh.ell(BODY, [0, 4, P.hipz - 4], [9.2 * F(b, 'hip') * 1.05, 9, 7]);
        hair(sh, P, doll, tor);
        sh.xf = null; sh.floor = false;
        return { sh, P };
      }
      if (pose === 'sit_work' || pose === 'sit_scribble' || pose === 'sit_think' || pose === 'sit_phone' || pose === 'sit_stretch') {
        // 2026-11-21 從 content/room_doll.js 搬來（房間黑影改用這個人偶，使用者：套用新的模型做全部的動態）
        // 坐在書桌前（椅面高 seat、桌面 desk＝seat＋7.5、桌子在她前面 +y）。腿都一樣，上半身看動作。
        const seat = opts.seat ?? 35, hipz = seat + 3.8, hip_y = -5.5, desk = seat + 7.5;
        const lean = { sit_work: .16, sit_scribble: f % 2 ? .27 : .23, sit_think: [.09, .11, .13][f] || .11,
          sit_phone: f ? .1 : .08, sit_stretch: -.06 }[pose];
        const tor = torso(sh, P, doll, hip_y, hipz - P.hipz, lean);
        const kz = P.ankle + Ls, ky = hip_y + Math.sqrt(Math.max(1, Lt * Lt - (hipz - kz) ** 2));
        for (const s of [-1, 1]) leg(sh, P, s, [s * hip_x, hip_y, hipz], [s * kx(), ky, kz], [s * 3.0, ky - 1.0, P.ankle], [s * .15, .98, 0]);
        const sj = s => [s * 8.3 * F(b, 'sh'), tor.yl(tor.S) - 1, tor.S - SHJ_DZ];   // 肩膀跟著前傾
        const elbowOut = waist_out + 2.8 * F(b, 'arm');
        const headY = tor.yl(tor.zc) + .3, chinZ = P.chin + (hipz - P.hipz);
        const pen = w => sh.ell(BODY, [w[0] + .5, w[1] - .8, w[2] + 2.2], [.45, .45, 2.4]);
        if (pose === 'sit_work' || pose === 'sit_scribble') {
          // 寫字：左手按著紙、右手握筆來回寫；振筆疾書＝更前傾、筆劃更大更快、手肘跟著甩
          const big = pose === 'sit_scribble';
          const stroke = big ? [[-1, -.6, 0], [3.2, .9, .2], [6.4, 0, 0], [2.6, -.9, 1.4]][f] : [[.4, 0, 0], [2.6, .8, .3], [4.8, 0, 0], [2.4, -.8, 1.2]][f];
          arm(sh, P, sj(-1), [-(elbowOut + .6), hip_y + 9, tor.zW + 1], [-5.2, hip_y + 21, desk + 1]);
          const w = [stroke[0], hip_y + 21.5 + stroke[1], desk + 1.4 + stroke[2]];
          arm(sh, P, sj(1), [elbowOut + .6 + stroke[0] * (big ? .8 : .6), hip_y + 9 + (big ? stroke[1] : 0), tor.zW + 1 + stroke[2]], w);
          pen(w);
        } else if (pose === 'sit_think') {
          // 撐著頭：右手肘撐在桌上、手掌托著下巴；左手拿筆在桌上點
          arm(sh, P, sj(1), [elbowOut + .4, hip_y + 15, desk + 1.6], [5.2, headY + 2.4, chinZ + 1.8]);
          const tap = [0, .9, .3][f] || 0;
          const w = [-3.2, hip_y + 21, desk + 1.2 + tap];
          arm(sh, P, sj(-1), [-(elbowOut + .4), hip_y + 9, tor.zW + 1.2], w);
          pen(w);
        } else if (pose === 'sit_phone') {
          // 手肘撐在桌上、兩手拿手機在臉前面，拇指滑
          const up = f ? .6 : 0, ph = [0, headY + 9.5, chinZ + 4 + up];
          for (const s of [-1, 1]) arm(sh, P, sj(s), [s * (elbowOut - .2), hip_y + 15, desk + 1.6], [s * 2.8, ph[1] - 1.4, ph[2] - 3]);
          phone(ph);
        } else {
          // 伸懶腰：兩手往上伸直、身體微微往後仰（pingpong：舉起→伸到底→放下一點）
          const lift = [0, 2.6, 5][f] || 0;
          for (const s of [-1, 1]) arm(sh, P, sj(s), [s * (9.4 * F(b, 'sh') + 1.2), tor.yl(tor.S) - 1.5, tor.S + 11 + lift * .5], [s * (4.6 + lift * .3), tor.yl(tor.S) - .5, tor.S + 25 + lift]);
        }
        if (doll.skirt) { const hip_r = 9.2 * F(b, 'hip'); sh.ell(BODY, [0, hip_y + 4.5, hipz + 2.4], [hip_r * 1.1, doll.skirt === 'short' ? 9.5 : 12.5, 3.6]); }
        if (front) definition(sh, P, tor);
        hair(sh, P, doll, tor);
        return { sh, P };
      }
      if (pose === 'sit_curl') {               // 蜷在椅子上滑手機：腳收上椅面、膝蓋往兩側
        const seat = opts.seat ?? 35, hipz = seat + 3.8, hip_y = -5.5, lift = f ? 1.4 : 0;
        const tor = torso(sh, P, doll, hip_y, hipz - P.hipz, f ? .11 : .06);   // 滑手機：低頭湊近一點又抬起
        const knees = {};
        for (const s of [-1, 1]) {
          const hip = [s * hip_x, hip_y, hipz], ankle = [s * 4.2, hip_y + 9, seat + P.ankle];
          knees[s] = ik(hip, ankle, Lt, Ls, [s * .35, .7, .9]);
          leg(sh, P, s, hip, knees[s], ankle, [s * .25, .97, 0]);
        }
        const kz = (knees[1][2] + knees[-1][2]) / 2, ky = (knees[1][1] + knees[-1][1]) / 2;
        for (const s of [-1, 1]) arm(sh, P, shj(s, tor), [s * (Math.abs(knees[s][0]) - 1.5), ky - 2, kz - 3], [s * 2.6, ky + 3, kz + 6 + lift]);
        phone([0, ky + 4.2, kz + 9.5 + lift]);
        if (doll.skirt) sh.ell(BODY, [0, hip_y + 3, hipz + 2], [9.2 * F(b, 'hip') * 1.1, 8, 3.2]);
        hair(sh, P, doll, tor);
        return { sh, P };
      }
      // 2026-11-06 接客偷看的後背改用 droom 的 ass_up（使用者：姿勢動作要用 droom 的模型重做）：
      //   整個 ass_up（大腿垂直、臀翹高、腰微凹、胸壓在床上、頭枕手臂）搬到偷看的床上、轉成頭朝左（−y），
      //   每一格照抽送：以膝蓋（床面）為支點往前晃一點＋整個人往前送一點（HER_J，跟原本後背同一個節奏）。
      if (pose === 'sex_doggy' && opts.assUpDoggy) {
        const j = HER_J[f], soft = 1 + .25 * b.soft;
        const r0 = build(doll, 'ass_up', 0, yaw, { ...opts, assUpDoggy: false });
        const Y0 = opts.assUpY ?? 9, kneeY = Y0 - (opts.assUpKnee ?? 2), ang = -(opts.assUpRock ?? 3.5) * j * soft;
        const rock = about(rotX(ang), [0, kneeY, 0]);
        const T = compose({ R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, -1.6 * j * soft, 0] }, compose(rock, { R: rotZ(180), t: [0, Y0, 0] }));
        const mapped = new Map();
        for (const p of r0.sh.prims) { const k = p.xf || null; if (!mapped.has(k)) mapped.set(k, k ? compose(T, k) : T); p.xf = mapped.get(k); }
        for (const st of r0.sh.areolaStamps || []) st.q = toWorld(T, st.q);
        return r0;
      }
      if (SEX_POSES.includes(pose)) return buildSex(doll, pose, f, opts);
      throw new Error('unknown pose ' + pose);
    }

    // -------------------------------------------------- 接客偷看的四種體位（側面；世界 +y＝往右＝客人那邊，床面 z＝0）
    const DOGGY_R = [-1, 0, 0, 0, 0, -1, 0, -1, 0];   // 局部「上」→ 世界 −y（頭朝左）、局部「前」→ 世界 −z（胸口朝床）
    /**
     * v2 姿勢（2026-10-10，照人體力學重做；規格見 docs/PLAN-2026-10.md「偷看體位 v2」）。
     * 共通：j＝她被撞的位移（HER_J，比他晚一格）、u＝上半身再晚一格（HER_U）；頭／髮再跟著 u 甩。
     * 世界：+y＝往右（客人那邊）、z＝上、床面 z＝0。
     */
    function sexRig(P, pose, f) {
      const b = P.b, n = SEX_THRUST.length, i = ((f % n) + n) % n;
      const p = SEX_THRUST[i], j = HER_J[i], u = HER_U[i];
      const Lt = P.hipz - P.knee, Ls = P.knee - P.ankle;
      const hipW = 5.1 * F(b, 'hip') * (1 + .3 * (F(b, 'thigh') - 1));
      const soft = 1 + .25 * b.soft;          // 肉多的被撞位移大一點
      if (pose === 'sex_missionary') {
        // 仰躺、骨盆被枕著微微後傾抬起；膝彎、小腿靠他肩；手抓他上臂。撞擊沿她骨盆軸 → 整個人往枕頭滑、上身晚一格、頭往後仰。
        const H = [0, -3.6 * j * soft, 6.8 + .5 * j];
        return { p, j, u, H, R: mulR(rotX(80), rotX(-6 * u)), lean: -.04 * u, headR: rotX(-22 - 10 * u),
          ankles: (s) => [s * (6 + hipW * .3), H[1] + 17 + (s > 0 ? 2 : 0), 30 + 2 * j], pole: (s) => [s * .35, -.6, 1],
          wrists: (s) => [s * 7.5, 15 - 3 * j, 25], apole: (s) => [s * .8, -.3, -.2],
          toe: [0, .55, .85], axis: 'y', amp: 3.6 };
      }
      if (pose === 'sex_cowgirl') {
        // 跨坐、膝在他腰兩側、小腿貼床往後；上身前傾 ~18°、手撐他胸口（肩在手腕正上方）。
        // 起：慢慢抬（ease），落：快、坐到底時骨盆前後一擺；上半身晚一格、反向擺（counter-rock）。
        const rise = 1 - p;                     // 0＝坐到底
        const H = [0, 3 + 1.4 * j, 10.5 + 13 * rise ** 1.3];
        return { p, j, u, H, R: mulR(rotZ(180), rotX(-4 * u)), lean: .2 + .06 * (u - rise), headR: rotX(16 - 8 * u),
          ankles: (s) => [s * (7.5 + hipW * .25), H[1] + 15, 1.5], pole: (s) => [s * .35, -1, .1],
          wrists: (s) => [s * 6, -13, Math.max(9.5, 9.5 + 2 * rise)], apole: (s) => [s * .7, .4, -.1],
          toe: [0, .25, -.95], axis: 'z', amp: 15 };
      }
      if (pose === 'sex_doggy') {
        // 四肢著地：膝在髖正下方、手腕在肩正下方；腰微塌（骨盆前傾）、背平；臉朝枕頭、頸跟背一直線微抬。
        // 撞擊從臀部推進：骨盆往前、肩晚一格、頭再晚；膝不動（大腿跟著斜一點）。
        const H = [0, 8 - 3.4 * j * soft, Lt + 1.2];
        // 背的斜度由手臂長度決定：肩高≈手臂長×0.8（手腕在肩正下方、手肘彎著撐；背接近水平、腰微塌），髖高≈大腿長（膝在髖正下方）
        const armZ = P.H * .3 * .8, back = (P.S - P.hipz) * .92;
        const tilt = -Math.asin(Math.max(-.6, Math.min(.6, (H[2] - armZ) / back))) * 180 / Math.PI;
        return { p, j, u, H, R: mulR(DOGGY_R, rotX(tilt - 12 + 2.5 * u)), lean: -.05 - .03 * u, headR: rotX(26 + 6 * u),
          knees: (s) => [s * hipW * .85, 8 + .3, 1.8], ankles: (s) => [s * hipW * .75, 8 + Ls + .5, 1.2],
          wrists: 'under', apole: (s) => [s * .3, .6, .2],
          toe: [0, .2, -.98], axis: 'y', amp: 3.2 };
      }
      if (pose === 'sex_reverse') {
        // 背向坐在他腿上（他坐著、在她背後 +y）：她面朝 −y、背貼他胸口；膝往前、腳掌平放床上；手撐他大腿。
        // 她上下套（慢起快落、幅度小於騎乘）；他雙手從後面抓她胸（乳房被壓扁、不太晃）。
        const rise = 1 - p / 1.06;
        const H = [0, 5 + .8 * j, 12 + 7 * rise];
        return { p, j, u, H, R: mulR(rotZ(180), rotX(-8 - 3 * u)), lean: -.06, headR: rotX(-12 - 8 * u),
          ankles: (s) => [s * 8, -15, 1.4], pole: (s) => [s * .5, -1, .6],
          wrists: (s) => [s * 9.5, -3, 9 + 2 * rise], apole: (s) => [s * 1, .3, -.2],
          toe: [0, -1, -.05], foot: 'flat', axis: 'z', amp: 6, grope: true };
      }
      // sex_kiss（v3）：坐在他腿上面對面深吻。不是上下套：骨盆前後畫圈磨（hip roll），上身反向前後＋左右搖，頭側一邊、跟他一起動。
      // 腳：小腿繞到他背後、腳踝自然伸直（腳背順著小腿），兩腳在他腰後交叉。
      const ph = 2 * Math.PI * i / 6, roll = Math.sin(ph), fwd = Math.cos(ph) * (.6 + .4 * SEX_DEPTH[i]);
      const H = [.9 * roll, -4 + 1.2 * fwd, 13.5 + .5 * (1 - Math.abs(fwd))];
      return { p, j, u, H, R: mulR(rotY(6 * roll), rotX(3 * fwd)), lean: .19 + .02 * fwd, headR: mulR(rotY(-18 + 4 * roll), rotX(-12 - 4 * fwd)),
        ankles: (s) => [s * 3.5, 23.5, 15 + s], pole: (s) => [s * 1, .25, .4],
        wrists: (s) => [s * 4, 15.5 + .8 * fwd, 40.5], apole: (s) => [s * 1, -.2, -.4],
        toe: 'shin', axis: 'y', amp: 4, sway: roll, fwd };
    }
    function buildSex(doll, pose, f, opts = {}) {
      const P = proportions(doll), sh = makeShape();
      // 2026-10-13：側面畫布只有 1.28 px／單位，前臂、小腿只剩 2 px 像棍子 → 偷看裡四肢加粗一點（房間人偶不動）
      P.b = { ...P.b, arm: P.b.arm * 1.18, calf: P.b.calf * 1.1 };
      const b = P.b;
      const g = { ...sexRig(P, pose, f) };
      {
        // 2026-10-15 次級動作（不再整塊僵硬平移）：一個 30 格循環裡慢慢扭腰／轉頭（slow），
        // 頭比上半身再晚一格甩（whip），手腳跟著被撞的方向滑一點，每一下都不一樣。
        const nn = SEX_THRUST.length, k = ((f % nn) + nn) % nn, ph = 2 * Math.PI * k / nn;
        const slow = Math.sin(ph), slow2 = Math.cos(ph), lag = HER_U[(k - 1 + nn) % nn], whip = lag - g.u;
        const KW = { sex_missionary: -16, sex_cowgirl: 20, sex_doggy: 14, sex_reverse: -14, sex_kiss: 6 }[pose] ?? 10;
        if (pose !== 'sex_kiss') g.R = mulR(g.R, rotZ(5 * slow));
        g.lean = g.lean + .05 * (lag - .5) * (pose === 'sex_cowgirl' ? 1 : -1);
        g.headR = mulR(g.headR || rotX(0), mulR(rotZ(9 * slow2), mulR(rotY(5 * slow), rotX(KW * whip + 5 * (g.j - .5) * Math.sign(KW)))));
        const wr = g.wrists, an = g.ankles;
        if (typeof wr === 'function') g.wrists = (sd) => { const w = wr(sd); return [w[0] + .6 * sd * slow, w[1] - 1.4 * (lag - .5), w[2] + .9 * Math.sin(ph * 2 + sd)]; };
        if (pose === 'sex_missionary') g.ankles = (sd) => { const a = an(sd); return [a[0] + 1.3 * sd * slow, a[1] + 1.6 * (lag - .5), a[2] + 1.4 * g.j]; };
        g.face = { mouth: Math.min(1, .35 + .65 * g.j) };
      }
      const Lt = P.hipz - P.knee, Ls = P.knee - P.ankle, Lu = P.H * .16, Lf = P.H * .14;
      const hip_x = 5.1 * F(b, 'hip') * (1 + .3 * (F(b, 'thigh') - 1));
      const R = g.R, H = g.H;
      const pivot = [0, 0, P.hipz], rp = mulV(R, pivot);
      const xf = { R, t: [H[0] - rp[0], H[1] - rp[1], H[2] - rp[2]] };
      sh.xf = xf;
      sh.floor = true;   // 床面以下切掉（腳尖、垂下來的髮尾不會穿到床下）
      const n = SEX_THRUST.length, fi = ((f % n) + n) % n;
      // 2026-10-15 修正：HER_J 變大＝她往世界 −axis 移動（被撞往枕頭／往下坐），彈簧位移要反號才是「慢半拍跟著」，原本是搶在身體前面
      const bv = -sexBounce(P, doll, g.axis, g.amp)[fi] * (opts.bounceScale ?? 1) * (g.grope ? .3 : 1);
      // v3：重力跟著身體方向走——把世界「下」換到她的局部座標；站姿（局部 −z）是 0。四肢著地時就往床（局部前方）垂。
      const r0 = cupRadius(P, doll), gl = mulT(R, [0, 0, -1]), sagK = r0 * (.42 + .12 * b.soft) * Math.min(1.3, r0 / 3.4);
      // 甩動方向＝她被撞的世界方向（傳教士／老漢推車：前後擺 → 鐘擺；騎乘：上下），也換到局部
      const ax = mulT(R, g.axis === 'z' ? [0, 0, 1] : [0, 1, 0]);
      const sq = Math.max(-.07, Math.min(.07, -bv * .03 * Math.abs(ax[2])));
      const bnc = [ax[0] * bv + sagK * gl[0], ax[1] * bv + sagK * gl[1] + Math.abs(bv) * .15, ax[2] * bv + sagK * (gl[2] + 1), sq,
        g.grope ? .3 + .08 * g.j : 0, Math.max(0, gl[1])];
      {   // 垂吊用的純甩動（不含站姿下垂補償）：這一格＋上一格（尖端的額外延遲）。×1.5：尖端是最大位移處
        const bvp = -sexBounce(P, doll, g.axis, g.amp)[(fi - 1 + n) % n] * (opts.bounceScale ?? 1) * (g.grope ? .3 : 1);
        bnc[6] = [ax[0] * bv * .9, ax[2] * bv * .9, ax[0] * bvp * .9, ax[2] * bvp * .9];
      }
      if (pose === 'sex_kiss') {
        // v4：面對面坐姿不吃「抽送方向」的彈簧。上身直立 → 自然往下垂（站姿形）；跟著她骨盆畫圈／上身搖，晚一格甩：
        // 主要前後（y）、一點左右（x）；往前貼他胸口時被壓扁（sy）。
        const ph1 = 2 * Math.PI * ((fi - 1 + n) % n) / 6, lagF = Math.cos(ph1), lagR = Math.sin(ph1);
        const kb = r0 * (CUP_BOUNCE[doll.cup] ?? .35) * (.8 + .3 * b.soft) * (opts.bounceScale ?? 1);
        const press = Math.max(0, g.fwd) * .22 * Math.min(1.4, r0 / 3.4);
        bnc[0] = -.5 * kb * lagR; bnc[1] = -.45 * kb * lagF - press * r0 * .4; bnc[2] = -.2 * kb * Math.abs(lagF); bnc[3] = -press * .4; bnc[4] = press; bnc[5] = 0;
      }
      // 肉體撞擊（2026-10-15）：頂到底那一格臀肉被壓扁、往撞的方向推，之後用較快的彈簧晃回來（大腿根晚一格）
      let jig = null;
      if (pose !== 'sex_kiss') {
        const tr = springTrace(g.amp, 4.6, .2), pk = Math.max(...tr.map(Math.abs)) || 1, A = 1.3 * F(b, 'butt') * (1 + .5 * b.soft);
        const jv = -tr[fi] / pk, jv1 = -tr[(fi - 1 + n) % n] / pk, k6 = fi % 6, imp = k6 === 0 ? SEX_DEPTH[fi] : k6 === 1 ? .45 * SEX_DEPTH[fi] : 0;
        jig = { d: [ax[0] * jv * A, ax[1] * jv * A, ax[2] * jv * A], sq: Math.max(-.08, Math.min(.2, .16 * imp + .05 * jv)),
          thigh: [ax[0] * jv1 * A * .7, ax[1] * jv1 * A * .7, ax[2] * jv1 * A * .7] };
      }
      const tor = torso(sh, P, doll, 0, 0, g.lean, bnc, true, jig);
      for (const s of [-1, 1]) {
        const hipL = [s * hip_x, 0, P.hipz], hipW = toWorld(xf, hipL), ankW = g.ankles(s);
        const kneeW = g.knees ? g.knees(s) : ik(hipW, ankW, Lt, Ls, g.pole(s));
        let toe = g.toe;
        if (toe === 'shin') { const d = [ankW[0] - kneeW[0], ankW[1] - kneeW[1], ankW[2] - kneeW[2]], n = Math.hypot(...d) || 1; toe = [d[0] / n * .8, d[1] / n * .8 + .2, d[2] / n * .8 - .45]; }
        leg(sh, P, s, hipL, toLocal(xf, kneeW), toLocal(xf, ankW), mulT(R, toe));
      }
      for (const s of [-1, 1]) {
        const sj = [s * 8.3 * F(b, 'sh'), tor.yl(tor.S) - .4, tor.S - SHJ_DZ], sjW = toWorld(xf, sj);
        const wW = g.wrists === 'under' ? [s * 6.5 * F(b, 'sh'), sjW[1] - 5, 1.2] : g.wrists(s);   // v6：手腕略往前，側面看得到垂下的胸
        const eW = ik(sjW, wW, Lu, Lf, g.apole(s));
        arm(sh, P, sj, toLocal(xf, eW), toLocal(xf, wW));
      }
      // 頭（照姿勢轉）＋頭髮：髮尾再比上半身晚一格（follow-through）
      const neck = [0, tor.yl(tor.S), tor.S + 1.5];
      sh.xf = g.headR ? compose(xf, about(g.headR, neck)) : xf;
      sideHead(sh, P, tor.yl, tor.zc, g.face);
      // v6：四肢著地時長髮收短（塞到耳後／垂到肩為止），不擋住胸
      // 2026-10-13：仰躺（傳教士）長髮也收短——不然整束沿身體斜斜垂到床下面，像一根棍子
      const hdoll = (pose === 'sex_doggy' || pose === 'sex_missionary') && (doll.hair === 'long' || doll.hair === 'waist') ? { ...doll, hair: 'medium' } : doll;
      const Rh = g.headR ? mulR(R, g.headR) : R;
      // 2026-10-15：原本 sway 只加在左右（x），側面看不到 → 頭髮黏在頭上。改成頭在畫面上的前後／上下位置推彈簧，
      // 慢半拍甩、甩過頭再回來；世界位移換到頭的局部座標，髮尾最大。
      const [hsy, hsz] = hairSwing(doll, pose), HG = 1.5, cl = (v) => Math.max(-6.5, Math.min(6.5, v));
      const swing = mulT(Rh, [0, cl(hsy[fi] * HG), cl(hsz[fi] * HG)]);   // 輸入是世界座標 → 彈簧位移就是落後方向，不反號
      swing[1] = Math.min(swing[1], 1.2);   // 頭髮從後腦垂下：往臉／胸那邊只能甩一點，不然蓋住胸口
      hair(sh, P, hdoll, tor, g.sway ? 1.2 * g.sway : 0, mulT(Rh, [0, 0, -1]), true, swing);
      sh.xf = null;
      return { sh, P, xf, H };
    }
    /** 檢查用：這個體位一個循環的乳房位移（局部單位）。 */
    function sexBounceOf(doll, pose) {
      const P = proportions(doll), g = sexRig(P, pose, 0);
      return sexBounce(P, doll, g.axis, g.amp).slice();
    }
    /** 給偷看畫客人用：這一格她的骨盆世界座標、他的抽送深度 p。 */
    function sexAnchor(doll, pose, frame) {
      const P = proportions(doll), g = sexRig(P, pose, frame);
      const n = SEX_THRUST.length, i = ((frame % n) + n) % n;
      const xf = { R: g.R, t: (() => { const rp = mulV(g.R, [0, 0, P.hipz]); return [g.H[0] - rp[0], g.H[1] - rp[1], g.H[2] - rp[2]]; })() };
      const T = P.T, r = cupRadius(P, doll), zB = P.S - .35 * T - (r - 3.1) * .3;
      const chest = toWorld(xf, [0, 3.3 * F(P.b, 'chest') ** .5 + r * 1.1, zB]);
      const headW = toWorld(xf, [0, 0, P.zc]);
      return { hip: g.H.slice(), p: g.p, j: g.j, u: g.u, d: SEX_DEPTH[i], sway: g.sway || 0, fwd: g.fwd || 0, chest, head: headW, cupr: r,
        H: P.H, butt: 6.5 * F(P.b, 'butt'), hipW: 5.1 * F(P.b, 'hip') };
    }

    // -------------------------------------------------- 客人（2026-10-13）：跟她同一套 SDF＋側面投影畫的男人，取代 2D 圓柱棍子
    // M＝客人體型（escort_peek.js MAN_BUILDS：h 身高、w 軀幹粗、lm 四肢粗、belly 肚子、stoop 駝背、chest 胸肌、depth 退出幅度）。
    // 世界座標跟她一樣：+y＝往右（床尾）、z＝上、床面 z＝0、x＝側面視線方向（越大越靠鏡頭）。
    const MAN_RGB = [52, 86, 178], MAN_LINE_RGB = [24, 40, 100], MAN_HAIR_RGB = [26, 44, 108], MAN_A = 240;
    const norm2 = (v) => { const n = Math.hypot(v[0], v[1]) || 1; return [v[0] / n, v[1] / n]; };
    function manRig(doll, pose, frame, M) {
      const a = sexAnchor(doll, pose, frame), h = M.h || 1, hy = a.hip[1], hz = a.hip[2];
      const out = 9 * (1 - a.p) * (M.depth || 1), lean = 5 * (a.p - .5), bp = 3.5 * (M.belly || 0);
      const S = (x, y, z) => [x, y, z];
      if (pose === 'sex_missionary') {
        // 跪坐在她兩腿間：膝往前張開、墊在她屁股下，小腿往後收；上身直、雙手抓她大腿，頭往下看她
        const y0 = hy + 8 + bp * .6;
        return { pel: [y0 + out * 1.4, 9 + .8 * a.p], up: [3 - lean * .6, 30], front: [-1, 0], headR: rotX(-16),
          knee: (s) => S(s * 13, y0 - 12, 3), ankle: (s) => S(s * 9, y0 + 7, 2), toe: [0, 1, -.15],
          wrist: (s) => S(s * 9.5, hy + 13, 22 + 1.5 * a.j), epole: (s) => [s * .7, .6, -.5] };
      }
      if (pose === 'sex_doggy') {
        // 直跪在她後面：大腿直、小腿平貼床往後；雙手抓她兩邊屁股，頭低下來看
        const y0 = hy + 7 + bp * .5;
        return { pel: [y0 + out * 1.1, hz + 1 - (1 - h) * 4], up: [3 - lean * 1.2, 30], front: [-1, 0], headR: rotX(-22),
          knee: (s) => S(s * 7.5, y0 + 3, 3), ankle: (s) => S(s * 7, y0 + 3 + 24 * h, 2), toe: [0, 1, -.1],
          wrist: (s) => S(s * (a.hipW + 3), hy + 3, hz + 4), epole: (s) => [s * .9, .5, -.3] };
      }
      if (pose === 'sex_cowgirl') {
        // 仰躺（頭朝枕頭 −y）：她坐上來時骨盆被壓、她起來時往上頂一點；雙手扶她腰，頭抬起來看
        return { pel: [5, 6.5 + 1.6 * a.p * (M.depth || 1)], up: [-1, .06], front: [0, 1], headR: rotX(-26),
          knee: (s) => S(s * 8, 5 + 24 * h, 6.5), ankle: (s) => S(s * 7.5, 5 + 47 * h, 2.5), toe: [0, .25, 1],
          wrist: (s) => S(s * (a.hipW + 3.5), hy - 1, Math.max(14, hz + 1)), epole: (s) => [s * 1, .1, -1] };
      }
      if (pose === 'sex_reverse') {
        // 坐著、腿往前伸在她腿下；她背貼他胸口坐在腿上，他雙手從後面繞過來抓她的胸
        const y0 = 14 + bp * .4, bob = .6 * (a.j - .5), c = a.chest || [0, hy - 4, hz + 20];
        return { pel: [y0, 8], up: [-.6 + bob, 29], front: [-1, 0], headR: mulR(rotY(10), rotX(-14)),
          knee: (s) => S(s * 8.5, y0 - 24 * h, 7), ankle: (s) => S(s * 8, y0 - 47 * h, 2), toe: [0, -.25, 1],
          wrist: (s) => S(s * 5.6, c[1] + 1.5, c[2] - 1), epole: (s) => [s * 1, .4, -.5], palm: 1.25 };
      }
      // sex_kiss：坐著、腿往前；她面對面坐在腿上、腳繞到他背後。他雙手抱她的背，頭往另一側歪著吻
      const rock = 1.4 * (a.fwd || 0), y0 = 17 + bp * .4 + rock * .5;
      return { pel: [y0, 9], up: [-1 + rock * .5, 27], front: [-1, 0], headR: mulR(rotY(16), rotX(-10)),
        knee: (s) => S(s * 9, y0 - 22 * h, 7.5), ankle: (s) => S(s * 8, y0 - 46 * h, 2), toe: [0, -.2, 1],
        wrist: (s) => S(s * 7.5, hy - 5, 31), epole: (s) => [s * 1, .3, -.5] };
    }
    function buildMan(doll, pose, frame, M) {
      const g = manRig(doll, pose, frame, M), sh = makeShape();
      const h = M.h || 1, w = M.w || 1, lm = M.lm || 1, belly = M.belly || 0, stoop = M.stoop || 0, wd = 1 + (w - 1) * .8;
      const u = norm2(g.up), f0 = norm2(g.front), fd = f0[0] * u[0] + f0[1] * u[1], f = norm2([f0[0] - fd * u[0], f0[1] - fd * u[1]]);
      // 軀幹局部：原點＝骨盆、+z＝上身方向、+y＝胸口朝向
      const xf = { R: [1, 0, 0, 0, f[0], u[0], 0, f[1], u[1]], t: [0, g.pel[0], g.pel[1]] };
      const TL = 34 * h;
      sh.xf = xf;
      // 2026-10-15：骨盆／屁股左右收窄，她的臀肉在接觸點才露在他前面（撞擊時的壓扁、彈晃看得到）
      sh.ell(BODY, [0, -.5, 2], [6.8 * w, 5.8 * wd, 6.5]);                               // 骨盆
      for (const s of [-1, 1]) sh.ell(BODY, [s * 3.4 * w, -3.2, .5], [4.2 * w, 4.6 * wd, 5.6]);   // 屁股
      sh.ell(BODY, [0, 0, 12], [7.4 * w, 5.2 * wd, 9.5]);                                 // 腰腹
      sh.ell(BODY, [0, .3 + 1.2 * stoop, 23.5], [10.2 * w, 6.4 * wd + (M.chest ? 1.2 : 0), 9.8]);   // 胸廓
      if (M.chest) for (const s of [-1, 1]) sh.ell(BODY, [s * 4.6 * w, 5.4 * wd, 25.5], [5.2 * w, 2.6, 4.2]);   // 胸肌
      if (belly) sh.ell(BODY, [0, 3.5 + 5 * belly, 10.5], [(7 + 2 * belly) * w, 4 + 5 * belly, 8 + 2 * belly]);   // 肚子
      const shY = -.5 + 2.6 * stoop, shZ = TL - 1.5 - 1.5 * stoop;
      sh.cone(BODY, [-10.6 * w, shY, shZ], [10.6 * w, shY, shZ], 3.9 * w ** .5, 3.9 * w ** .5);   // 肩
      for (const s of [-1, 1]) sh.cone(BODY, [s * 4.2 * w, shY - .6, shZ + .4], [0, shY + .2, TL + 3], 3.4, 3.2);   // 斜方肌
      const neckB = [0, shY + .3, TL], neckT = [0, shY + 1 + 2.2 * stoop, TL + 6 - 1.2 * stoop];
      sh.cone(BODY, neckB, neckT, 3.5 * w ** .3, 3.1);
      sh.xf = compose(xf, about(g.headR || [1, 0, 0, 0, 1, 0, 0, 0, 1], neckT));
      sh.ell(BODY, [0, neckT[1] + .9, neckT[2] + 7.2], [5.8, 6.6, 7.9]);                  // 頭
      sh.ell(BODY, [0, neckT[1] + 3.4, neckT[2] + 2.6], [4.3, 4.0, 3.2]);                 // 下巴
      sh.ell(HAIR, [0, neckT[1] - .3, neckT[2] + 9.2], [6.3, 7.0, 6.4], { y0: neckT[1] + 1, zc: neckT[2] + 7.2, bang: 4.2, bottom: neckT[2] + 4.5, cut: null });   // 短髮
      sh.xf = null;
      const W = (l) => toWorld(xf, l);
      const Lt = 27 * h, Ls = 25 * h, Lu = 19 * h, Lf = 17 * h;
      for (const s of [-1, 1]) {
        // 2026-10-15：大腿根往內收（4.0）、上端細一點，不然從側面整片蓋住她被撞的臀部
        const hip = W([s * 4.0 * w, 0, 0]), knee = g.knee(s), ank = g.ankle(s);
        const mid = hip.map((v, i) => v + (knee[i] - v) * .45);
        sh.cone(BODY, hip, mid, 5.0 * lm, 4.9 * lm);
        sh.cone(BODY, mid, knee, 4.9 * lm, 3.5 * lm);
        const calf = knee.map((v, i) => v + (ank[i] - v) * .3);
        sh.cone(BODY, knee, calf, 3.4 * lm, 3.9 * lm);
        sh.cone(BODY, calf, ank, 3.9 * lm, 2.0 * lm ** .5);
        const t = g.toe, fl = 8 * h;
        sh.cone(BODY, ank, [ank[0] + t[0] * fl, ank[1] + t[1] * fl, ank[2] + t[2] * fl], 2.2, 1.5);
        const shj = W([s * 10.2 * w, shY, shZ - .5]), wr = g.wrist(s);
        const el = ik(shj, wr, Lu, Lf, g.epole(s));
        sh.cone(BODY, shj, el, 3.5 * lm, 2.6 * lm);
        sh.cone(BODY, el, wr, 2.7 * lm, 1.9 * lm);
        let d = [wr[0] - el[0], wr[1] - el[1], wr[2] - el[2]]; const n = hypot3(...d) || 1; d = d.map(v => v / n);
        const pl = g.palm || 1, tip = wr.map((v, i) => v + d[i] * 5 * pl);
        sh.cone(BODY, wr, tip, 2.3 * pl, 1.8 * pl);                                       // 手掌
      }
      return sh;
    }
    /** 客人一格（側面、跟她同一個畫布）：{width,height,anchor,pixels,depth}；depth 跟她的一樣（世界 x，越大越近）。 */
    function renderMan(doll, pose, frame, M = {}) {
      return renderSide(buildMan(doll, pose, frame, M), null, CANVAS.peek, MAN_PAL);
    }

    // ------------------------------------------------------------ render
    /** 回傳 {width,height,anchor,pixels:Uint8ClampedArray,depth:Float32Array(-Infinity=空)}。 */
    function render(doll, pose = 'idle', frame = 0, yaw = 0, opts = {}) {
      let cv = CANVAS[(POSES[pose] && POSES[pose].canvas) || 'std'];
      // 2026-11-19 opts.shape()：給一份已經建好的 {sh, P}（聊天黑影一組 32 格共用一次建模，襯衫／胸罩建一次要好幾秒）
      const { sh, P } = opts.shape ? opts.shape() : build(doll, pose, frame, yaw, opts);
      // 2026-11-19 聊天正面（chat_shadow.js）：opts.cv＝自訂畫布（手抬起來不會被切掉）；opts.deform(sh, P, H)＝畫之前照部位動零件（呼吸、歪頭、比劃）
      if (opts.cv) cv = opts.cv;
      if (opts.deform) opts.deform(sh, P, { mulV, mulR, rotX, rotY, compose, about, primDist });
      // 2026-11-06 opts.lit：體位（側面畫布）也走一般（遠景）算法——有明暗、線條、白邊，接客偷看用 droom 遠景的樣子。
      //   畫布換成同樣像素大小、同樣錨點，K＝側面的 1.28（像素／單位，可以不是整數），人物大小跟原本側面圖一樣。
      let KL = 0;
      if (cv.side && opts.lit) { KL = cv.scale; yaw = -90; cv = { w: cv.w / KL, h: cv.h / KL, ax: cv.ax / KL, ay: cv.ay / KL, tMax: 95, tMin: -95 }; }
      else if (cv.side) return renderSide(sh, P, cv);
      // 2026-10-30 pt36u：opts.scale＝解析度倍率（2＝寬高各兩倍，同一個模型取樣更細）
      const K = KL || Math.max(1, Math.round(opts.scale || 1));
      const SXF = KL ? -1 : 1;   // lit 體位：從 +x（客人看的那側、跟 renderSide 同一側）看過去，畫面左右翻回來＝螢幕右＝世界 +y
      // 2026-11-03 近景：opts.cam＝透視攝影機（玩家站在她面前）。{ dist 水平距離（模型單位，從她的原點量）, eyeZ 眼睛高, pitch 往下看（弳）, f 焦距（K＝1 的像素）, w, h 畫布（K＝1）, cx, cy 主點（K＝1） }
      //   光線 P(t)＝A＋t·B，t 從 0（攝影機）往負走；|B| 跟正交一樣是「水平拉寬空間」的 2 單位，深度門檻（線條、白邊）不用改。沒有 cam＝原本的正交，程式不變。
      const CAM = opts.cam || null;
      const width = Math.round((CAM ? CAM.w : cv.w) * K), height = Math.round((CAM ? CAM.h : cv.h) * K), ax = cv.ax, ay = cv.ay;
      let prims = opts.onlyMat != null ? sh.prims.filter(p => p.mat === opts.onlyMat) : sh.prims;
      if (opts.parts) prims = prims.filter(p => p.carve || opts.parts.includes(p.part));   // 2026-11-01 拆圖層：只算某些部位
      if (opts.noMarks) prims = prims.filter(p => p.mat !== MARK);   // 2026-11-07 揉乳房：輔助線（胸骨中線、乳房弧線等細管）不畫，打光才不會多一條稜
      // 2026-11-07 揉乳房：kneadOnly＝只畫被揉的那一顆（零件 kw、乳暈 kn）；kneadSkip＝其他全部（底圖畫一次）
      let stamps = sh.areolaStamps || [];
      if (opts.kneadOnly) { prims = prims.filter(p => p.kw || (sh.smoothBust && p.mat === 0 && !p.bust && !p.nip && !p.cloth)); stamps = stamps.filter(st => st.kn); }   // 平滑乳房要連身體一起算（才接得起來）
      else if (opts.kneadSkip) { prims = prims.filter(p => !p.kw); stamps = stamps.filter(st => !st.kn); }
      const np = prims.length;   // onlyMat：只畫某材質（頭髮圖層用）
      // world-space bounding spheres (primitive offsets folded in)
      const bcx = new Float64Array(np), bcy = new Float64Array(np), bcz = new Float64Array(np), brr = new Float64Array(np), pm = new Uint8Array(np), pb = new Uint8Array(np);
      let mnx = 1e9, mny = 1e9, mnz = 1e9, mxx = -1e9, mxy = -1e9, mxz = -1e9;
      for (let i = 0; i < np; i++) {
        const p = prims[i];
        let q = [p.bc[0] + p.off[0], p.bc[1] + p.off[1], p.bc[2] + p.off[2]];
        if (p.xf) { const w = mulV(p.xf.R, q); q = [w[0] + p.xf.t[0], w[1] + p.xf.t[1], w[2] + p.xf.t[2]]; }
        bcx[i] = q[0]; bcy[i] = q[1]; bcz[i] = q[2]; brr[i] = p.br; pm[i] = p.mat; pb[i] = p.cloth ? 4 + p.cloth : p.nip ? p.nip + 1 : p.bust ? 1 : 0;
        mnx = Math.min(mnx, bcx[i] - brr[i]); mxx = Math.max(mxx, bcx[i] + brr[i]);
        mny = Math.min(mny, bcy[i] - brr[i]); mxy = Math.max(mxy, bcy[i] + brr[i]);
        mnz = Math.min(mnz, bcz[i] - brr[i]); mxz = Math.max(mxz, bcz[i] + brr[i]);
      }
      const gcx = (mnx + mxx) / 2, gcy = (mny + mxy) / 2, gcz = (mnz + mxz) / 2;
      const gr = hypot3(mxx - gcx, mxy - gcy, mxz - gcz) + .5;
      const th = yaw * Math.PI / 180, c = Math.cos(th), s = Math.sin(th), gw = KL ? 1 : GIRTH;   // lit 體位（側面）不橫向拉寬，跟 renderSide 一樣大
      let dX = -2 * s / gw, dY = 2 * c / gw, dZ = 0, dd = dX * dX + dY * dY + dZ * dZ;
      let camRay = null, camPx = 1, camRow = null, camPxAt = null, camProj = null;   // camPxAt(q)：'look' 時每點自己的透視倍率
      if (CAM) {   // 攝影機在她前方（yaw 方向的 (−s, c)），往她看、往下 pitch；水平拉寬空間＝模型 x,y × gw
        const cp = Math.cos(CAM.pitch || 0), sp = Math.sin(CAM.pitch || 0), F = CAM.f, D0 = CAM.dist;
        const fw = [s * cp, -c * cp, -sp], rt = [c, s, 0], up = [s * sp, -c * sp, cp];
        const A0 = [-s * D0, c * D0, CAM.eyeZ];
        camPx = F / (D0 * gw);
        camProj = (q) => { const d = [(q[0] - A0[0]) * gw, (q[1] - A0[1]) * gw, q[2] - A0[2]], df = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2];   // 2026-11-07：世界座標 → 畫面像素（針孔）
          return [(F * (d[0] * rt[0] + d[1] * rt[1] + d[2] * rt[2]) / df + CAM.cx) * K - .5, (-F * (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / df + CAM.cy) * K - .5]; };
        camRow = (z) => { const d = [s * D0 * gw, -c * D0 * gw, z - CAM.eyeZ], fz = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2], uz = d[0] * up[0] + d[1] * up[1] + d[2] * up[2]; return (CAM.cy - F * uz / fz) * K; };   // 她中線上高度 z 在畫面第幾列   // 她身上 1 單位 ≈ 幾個像素（K＝1），點乳頭圓之類用
        // 2026-11-05 cam.proj＝'look'（使用者：靠近時臉正常、越往下越短，胸部往前凸、腳變短＝從上往下看進去）：
        //   一般針孔（平面底片）越往畫面下面越被拉長；'look' 改成「每一列＝低頭到那個角度時正中間那條線」：列 v 的俯角＝pitch＋v/f（角度等距），
        //   所以身上每單位高度在畫面上＝f·d/(d²＋z²)，越往下越扁；左右照該列攝影機的針孔（越遠越窄）。play.html 的低頭也是角度等速捲，對得起來。
        const LOOK = CAM.proj === 'look';
        if (LOOK) camRow = (z) => (CAM.cy + F * (Math.atan2(CAM.eyeZ - z, D0 * gw) - (CAM.pitch || 0))) * K;
        if (LOOK) camPxAt = (q) => F / Math.max(1e-6, Math.hypot((q[0] - A0[0]) * gw, (q[1] - A0[1]) * gw, q[2] - A0[2]));
        camRay = (px, py, A, B) => {
          const u = (px + .5) / K - CAM.cx, v = (py + .5) / K - CAM.cy;
          let x, y, z;
          if (LOOK) { const ph = (CAM.pitch || 0) + v / F, cq = Math.cos(ph), sq = Math.sin(ph); x = s * cq * F + rt[0] * u; y = -c * cq * F + rt[1] * u; z = -sq * F; }
          else { x = fw[0] * F + rt[0] * u - up[0] * v; y = fw[1] * F + rt[1] * u - up[1] * v; z = fw[2] * F + rt[2] * u - up[2] * v; }
          const L = Math.hypot(x, y, z); x /= L; y /= L; z /= L;
          A[0] = A0[0]; A[1] = A0[1]; A[2] = A0[2];
          B[0] = -2 * x / gw; B[1] = -2 * y / gw; B[2] = -2 * z;
        };
      }
      const kneadOut = () => {   // 揉乳房：乳頭、指尖、乳房根部的畫面像素（畫黑手用；只有透視攝影機才給）
        const kn = sh.knead; if (!kn || !camProj) return null;
        const h = kn.hand;
        return { side: kn.side, r: kn.r, pxPerUnit: camPx * K, nip: camProj(kn.nip), root: camProj(kn.root), fingers: kn.fingers.map(f => ({ thumb: f.thumb, p: camProj(f.q) })),
          hand: h && { tips: h.tips.map(camProj), knuck: h.knuck.map(camProj), wrist: camProj(h.wrist), thumbBase: camProj(h.thumbBase), thumbTip: camProj(h.thumbTip), fingerR: h.fingerR } };
      };
      const RA = [0, 0, 0], RB = [0, 0, 0];
      const camAt = (px, py, t) => { camRay(px, py, RA, RB); return [RA[0] + t * RB[0], RA[1] + t * RB[1], RA[2] + t * RB[2]]; };
      const n = width * height;
      const hit = new Uint8Array(n), mat = new Uint8Array(n), tt = new Float64Array(n).fill(-1e9), bust = new Uint8Array(n), limb = new Uint8Array(n), sockL = new Uint8Array(n);   // sockL：眼窩挖進去多深（0 沒有、1～3 越來越深）
      const G0 = opts.gbufIn;   // 2026-11-01 拆圖層：直接用疊好的原始資料上色（不跑光線）
      if (G0) { hit.set(G0.hit); mat.set(G0.mat); tt.set(G0.tt); bust.set(G0.bust); limb.set(G0.limb); }
      const STEP = .8 / Math.sqrt(5);
      const dist = [0, 0, 0];
      const carveIdx = []; for (let i = 0; i < np; i++) if (prims[i].carve) carveIdx.push(i);
      const hasSock = carveIdx.some(i => prims[i].carve === 2);   // 2026-11-05 有眼窩：臉部標記不被眼窩挖掉
      const SM = sh.smoothBust || null;   // 2026-11-07：doll.smoothBust＝乳房平滑接上身體（使用者：不是圓筒接一顆球）
      const CULL = opts.cull !== false, CULL_M = SM ? Math.max(1.5, SM.k + .5) : 1.5, cand = new Int32Array(np);   // 2026-11-03 光線先挑零件（opts.cull＝false 關掉）   // 2026-10-31：挖洞零件（從身體減掉，私處打開用）
      const REFINE = !!opts.refine, rowBuf = new Int32Array(np);
      const BOX = opts.box || null;   // 2026-11-07 揉乳房：只算這個框（像素 [x0, y0, x1, y1]），框外留空
      for (let py = BOX ? Math.max(0, BOX[1]) : 0; py < (G0 || !np ? 0 : BOX ? Math.min(height, BOX[3]) : height); py++) {
        const sy = (py + .5) / K - ay;
        // 2026-11-19 加速（衣服零件上千個）：正交、水平光線時 Z 整列一樣 → 先挑這一列碰得到的零件，每格只篩這些
        let rowN = np, rowL = null;
        if (CULL && !camRay && dZ === 0) { rowL = rowBuf; rowN = 0; for (let i = 0; i < np; i++) if (!prims[i].carve && Math.abs(-sy - bcz[i]) <= brr[i] + CULL_M) rowL[rowN++] = i; if (!rowN) continue; }
        for (let px = BOX ? Math.max(0, BOX[0]) : 0; px < (BOX ? Math.min(width, BOX[2]) : width); px++) {
          const sx = SXF * ((px + .5) / K - ax);
          // ray: X = (sx*c - 2t*s)/gw, Y = (sx*s + 2t*c)/gw, Z = t - sy
          if (camRay) { camRay(px, py, RA, RB); dX = RB[0]; dY = RB[1]; dZ = RB[2]; dd = dX * dX + dY * dY + dZ * dZ; }
          const ox = (camRay ? RA[0] : sx * c / gw) - gcx, oy = (camRay ? RA[1] : sx * s / gw) - gcy, oz = (camRay ? RA[2] : -sy) - gcz;
          const bq = 2 * (ox * dX + oy * dY + oz * dZ), cq = ox * ox + oy * oy + oz * oz - gr * gr;
          const disc = bq * bq - 4 * dd * cq;
          if (disc < 0) continue;
          const sq = Math.sqrt(disc);
          let t = Math.min(camRay ? 0 : cv.tMax, (-bq + sq) / (2 * dd));
          const tEnd = Math.max(camRay ? -1e4 : cv.tMin, (-bq - sq) / (2 * dd));
          const idx = py * width + px;
          // 2026-11-03 加速：先挑出這條光線碰得到的零件（包圍球離光線 CULL_M 以內），走的時候只算這些；都碰不到＝這格空白
          let nc = 0;
          if (CULL) {
            const ax0 = camRay ? RA[0] : sx * c / gw, ay0 = camRay ? RA[1] : sx * s / gw, az0 = camRay ? RA[2] : -sy;
            for (let r = 0; r < rowN; r++) {
              const i = rowL ? rowL[r] : r;
              if (prims[i].carve) continue;
              const wx = ax0 - bcx[i], wy = ay0 - bcy[i], wz = az0 - bcz[i], k = (wx * dX + wy * dY + wz * dZ) / dd;
              const ex = wx - k * dX, ey = wy - k * dY, ez = wz - k * dZ, rr = brr[i] + CULL_M;
              if (ex * ex + ey * ey + ez * ez <= rr * rr) cand[nc++] = i;
            }
            if (!nc) continue;
          }
          for (let it = 0; it < 220 && t >= tEnd; it++) {
            const X = camRay ? RA[0] + t * dX : (sx * c - 2 * t * s) / gw, Y = camRay ? RA[1] + t * dY : (sx * s + 2 * t * c) / gw, Z = camRay ? RA[2] + t * dZ : -sy;
            dist[0] = dist[1] = dist[2] = 1e3;
            let dB = 1e3, dBL = 1e3, dT = 1e3, lfT = 0;   // 平滑乳房（SM）：乳房、身體各自的距離
            let bb = 0, lf = 0, ck = 0, dCl = 1e3, bCl = 0, sk = 0;   // dCl／bCl：最近的臉部標記零件（眼窩不挖它們）
            for (let q = 0, qn = CULL ? nc : np; q < qn; q++) {
              const i = CULL ? cand[q] : q;
              if (prims[i].carve) continue;
              const m = pm[i], lb = hypot3(X - bcx[i], Y - bcy[i], Z - bcz[i]) - brr[i];
              if (hasSock && m === 0 && pb[i] >= 4 && lb < dCl) { const d0 = primDist(prims[i], X, Y, Z); if (d0 < dCl) { dCl = d0; bCl = pb[i]; } }   // 臉部標記另外算（在頭裡面時會被下一行跳過）
              if (SM && m === 0 && pb[i] <= 1) {   // 平滑乳房：乳房（pb 1，不含乳頭）彼此平滑接；身體（pb 0）另外記，迴圈後兩者再平滑接
                if (pb[i] === 1) { if (prims[i].bside < 0) { if (lb >= dBL + SM.kb) continue; dBL = smin(dBL, primDist(prims[i], X, Y, Z), SM.kb); } else { if (lb >= dB + SM.kb) continue; dB = smin(dB, primDist(prims[i], X, Y, Z), SM.kb); } }   // 左右兩顆各自平滑、彼此硬接（才有乳溝，不會黏成一團）
                else { if (lb >= dT + SM.kt) continue; const d = primDist(prims[i], X, Y, Z); if (d < dT) lfT = prims[i].limb; dT = prims[i].limb ? Math.min(dT, d) : smin(dT, d, SM.kt); }   // 軀幹零件之間也磨圓（打光才不會一塊一塊）
                continue;
              }
              if (lb >= dist[m]) continue;
              const d = primDist(prims[i], X, Y, Z);
              if (d < dist[m]) { dist[m] = d; if (m === 0) { bb = pb[i]; lf = prims[i].limb; } else if (m === 2) ck = prims[i].crease; }
            }
            if (SM) dB = Math.min(dB, dBL);
            if (SM) {   // 2026-11-07 乳房平滑接上身體：上半（z 高）接得很滑、往下越接越緊，乳房下緣保留摺痕
              const w = Math.max(0, Math.min(1, (Z - SM.z0) / (SM.z1 - SM.z0))), k = SM.k * w * w * (3 - 2 * w) * smKx(SM, X) + .02;
              const dS = smin(dT, dB, k);
              if (dS < dist[0]) { dist[0] = dS; bb = dB < dT + k * .3 ? 1 : 0; lf = bb ? 0 : lfT; }
            }
            if (carveIdx.length) {   // 身體 − 洞：洞壁標紅色內裡（cb 13），比原表面深 0.7 以上標深紅小口（cb 14）
              let cd = 1e3, ct = 1; for (const i of carveIdx) { const v = primDist(prims[i], X, Y, Z); if (v < cd) { cd = v; ct = prims[i].carve; } }
              if (-cd > dist[0]) { const ob = dist[0]; dist[0] = -cd; if (ct === 2) { bb = 0; sk = -ob; } else bb = ob < -.7 ? 14 : 13; lf = 0;   // carve＝2：只挖、不改顏色（眼窩）；sk＝比原本的臉表面深多少
                if (ct === 2 && dCl < dist[0]) { dist[0] = dCl; bb = bCl; sk = 0; }
                if (ct === 2) dist[0] = Math.min(dist[0], .15); }   // 眼窩裡面走小步（步子是距離的 1.8 倍，空心的眼窩會直接跳過貼在裡面的標記）   // 2026-11-05 眼窩不挖臉部標記（眼睛標記貼在眼窩裡，原本被一起挖掉只剩一圈）
            }
            const d = Math.min(dist[0], dist[1], dist[2]);
            if (d < .05) {
              if (REFINE && dist[0] <= d + 1e-9) {   // 2026-11-07 揉乳房要打光：命中後沿光線用距離把 t 修到表面上（不修的話深度誤差 ~0.05，打光會一圈一圈）
                const iL = 1 / Math.sqrt(dd);
                for (let r2 = 0; r2 < 4; r2++) {
                  const X2 = camRay ? RA[0] + t * dX : (sx * c - 2 * t * s) / gw, Y2 = camRay ? RA[1] + t * dY : (sx * s + 2 * t * c) / gw, Z2 = camRay ? RA[2] + t * dZ : -sy;
                  let dm = 1e3, rB = 1e3, rBL = 1e3, rT = 1e3;
                  for (let q = 0, qn = CULL ? nc : np; q < qn; q++) { const i = CULL ? cand[q] : q; if (prims[i].carve || pm[i] !== 0) continue; const v = primDist(prims[i], X2, Y2, Z2);
                    if (SM && pb[i] === 1) { if (prims[i].bside < 0) rBL = smin(rBL, v, SM.kb); else rB = smin(rB, v, SM.kb); } else if (SM && pb[i] === 0) rT = prims[i].limb ? Math.min(rT, v) : smin(rT, v, SM.kt); else if (v < dm) dm = v; }
                  if (SM) rB = Math.min(rB, rBL);
                  if (SM) { const w = Math.max(0, Math.min(1, (Z2 - SM.z0) / (SM.z1 - SM.z0))); dm = Math.min(dm, smin(rT, rB, SM.k * w * w * (3 - 2 * w) * smKx(SM, X2) + .02)); }
                  if (Math.abs(dm) < 1e-4) break;
                  t -= dm * iL;
                }
              }
              hit[idx] = 1; tt[idx] = t;
              let mm = dist[1] < dist[0] + .15 ? 2 : 1;
              if (dist[2] < .05 && dist[1] > .05) mm = 3;
              mat[idx] = mm; bust[idx] = mm === 1 ? bb : mm === 3 && ck ? (ck === 2 ? 98 : ck === 3 ? 97 : ck === 4 ? 96 : 99) : 0; limb[idx] = mm === 1 ? lf : 0;
              sockL[idx] = mm === 1 && sk > .12 ? (sk > .6 ? 3 : sk > .35 ? 2 : 1) : 0;
              break;
            }
            t -= Math.max(d, .08) * STEP;
          }
        }
      }
      if (opts.gbuf) {   // 2026-11-01 拆圖層：只回原始資料（打到沒、深度、材質、標記、手腳）
        if (opts.bakeStamps && stamps.length) {   // 2026-11-03：乳暈／乳頭 stamp 直接烤進 bust 標記（2＝乳暈、3＝乳頭），前端不用世界座標
          const b0 = bust.slice();
          for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            const i = y * width + x; if (!hit[i] || b0[i] !== 1) continue;
            const sx0 = SXF * ((x + .5) / K - ax), sy0 = (y + .5) / K - ay, t0 = tt[i];
            const [X, Y, Z] = camRay ? camAt(x, y, t0) : [(sx0 * c - 2 * t0 * s) / gw, (sx0 * s + 2 * t0 * c) / gw, -sy0];
            for (const st of stamps) { const d = hypot3(X - st.q[0], Y - st.q[1], Z - st.q[2]); if (d <= st.nip) { bust[i] = 3; break; } if (d <= st.ar) bust[i] = 2; }
          }
          for (const st of stamps) {   // 乳頭中心那顆圓（同 render 最後一段）：找離乳頭最近的乳房像素，畫半徑 0.9K 的圓
            let best = -1, bestD = 1e9, bx = 0, by = 0;
            for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
              const i = y * width + x; if (!hit[i] || b0[i] !== 1) continue;
              const sx0 = SXF * ((x + .5) / K - ax), sy0 = (y + .5) / K - ay, t0 = tt[i];
              const [X, Y, Z] = camRay ? camAt(x, y, t0) : [(sx0 * c - 2 * t0 * s) / gw, (sx0 * s + 2 * t0 * c) / gw, -sy0], d = hypot3(X - st.q[0], Y - st.q[1], Z - st.q[2]);
              if (d < bestD) { bestD = d; best = i; bx = x; by = y; }
            }
            if (best < 0) continue;
            const rPix = Math.max(2, Math.round(0.9 * K * (camPxAt ? camPxAt(st.q) : camPx)));
            for (let oy = -rPix; oy <= rPix; oy++) for (let ox = -rPix; ox <= rPix; ox++) {
              if (ox * ox + oy * oy > rPix * rPix + 0.2) continue;
              const xx = bx + ox, yy = by + oy; if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
              const i = yy * width + xx; if (hit[i] && b0[i] === 1) bust[i] = 3;
            }
          }
        }
        return { width, height, hit, mat, tt, bust, limb, knead: kneadOut() };
      }
      // clean single-pixel specks and pinholes
      const m = new Uint8Array(n), holes = new Uint8Array(n);
      const at = (a, x, y) => (x < 0 || y < 0 || x >= width || y >= height) ? 0 : a[y * width + x];
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = y * width + x, n4 = at(hit, x, y - 1) + at(hit, x, y + 1) + at(hit, x - 1, y) + at(hit, x + 1, y);
        if (hit[i] && n4 > 0) m[i] = 1;
        else if (!hit[i] && n4 >= 3) { m[i] = 1; holes[i] = 1; }
      }
      const pixels = new Uint8ClampedArray(n * 4), depth = new Float32Array(n).fill(-Infinity);
      const sheenRow = camRow ? camRow(P.H * .55) : (ay - P.H * .55) * K;
      const set = (i, rgb, a) => { pixels[i * 4] = rgb[0]; pixels[i * 4 + 1] = rgb[1]; pixels[i * 4 + 2] = rgb[2]; pixels[i * 4 + 3] = a; };
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (!m[i]) continue;
        const isHair = mat[i] === 2, isMark = mat[i] === 3;
        if (isHair) {
          const upHair = y > 0 && m[i - width] && mat[i - width] === 2;
          set(i, !upHair && y < sheenRow ? HAIR_HI_RGB : HAIR_RGB, HAIR_A);
        } else if (isMark) set(i, bust[i] === 98 ? FAINT_RGB : bust[i] === 97 ? BUST_RGB : bust[i] === 99 ? CREASE_RGB : bust[i] === 96 ? NAVEL_RGB : MARK_RGB, BODY_A);   // 97：乳房線條（胸罩托出來的乳溝、上乳弧線；2026-11-21），跟乳房輪廓線同色
        else {
          const di = hit[i] ? tt[i] : -1e9;
          let near = false;
          for (const [nx, ny] of [[x, y - 1], [x, y + 1], [x - 1, y], [x + 1, y]]) {
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const j = ny * width + nx;
            if (m[j] && hit[j] && tt[j] > di + 4.5) { near = true; break; }
          }
          if (bust[i] >= 5) { const cb = bust[i]; set(i, cb === 9 ? PUBIC_RGB : cb === 10 ? LABIA_RGB : cb === 11 ? (near ? LACE_LO_RGB : LACE_RGB) : cb === 12 ? BAND_RGB : cb === 13 ? OPEN_RGB : cb === 14 ? HOLE_RGB : cb === 15 ? PUBIC_EDGE_RGB : cb === 16 ? (near ? BLIND_LO_RGB : BLIND_RGB) : cb === 17 ? (near ? NOSE_LO_RGB : NOSE_RGB) : cb === 18 ? (near ? MOUTH_LO_RGB : MOUTH_RGB) : cb === 20 ? (near ? LIPLO_LO_RGB : LIPLO_RGB) : cb === 19 ? (near ? EYE_LO_RGB : EYE_RGB) : cb === 21 ? (near ? BROW_LO_RGB : BROW_RGB) : cb === 6 ? TRIM_RGB : cb === 7 ? CHAIN_RGB : cb === 8 ? (near ? WEIGHT_LO_RGB : WEIGHT_RGB) : near ? CLOTH_LO_RGB : CLOTH_RGB, CLOTH_A); if (hit[i]) depth[i] = (2 * tt[i] + (tt[i] - ((y + .5) / K - ay))) / 32; continue; }
          let stampRgb = null;
          if (stamps.length && bust[i] === 1 && hit[i]) {
            const sx0 = SXF * ((x + .5) / K - ax), sy0 = (y + .5) / K - ay, t0 = tt[i];
            const [X, Y, Z] = camRay ? camAt(x, y, t0) : [(sx0 * c - 2 * t0 * s) / gw, (sx0 * s + 2 * t0 * c) / gw, -sy0];
            for (const st of stamps) {
              const d = hypot3(X - st.q[0], Y - st.q[1], Z - st.q[2]);
              if (d <= st.nip) { stampRgb = NIP_RGB; break; }
              if (d <= st.ar && !stampRgb) stampRgb = AREOLA_RGB;
            }
          }
          if (stampRgb) set(i, stampRgb, 255);
          else {
            let edge = false;   // 2026-10-31：手腳的邊緣，旁邊是比較遠的身體／另一隻腳 → 白邊 1px
            if (limb[i] && hit[i]) for (const [nx, ny] of [[x, y - 1], [x, y + 1], [x - 1, y], [x + 1, y]]) {
              if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
              const j = ny * width + nx;
              if (m[j] && hit[j] && mat[j] === 1 && tt[j] < di - EDGE_DEPTH) { edge = true; break; }
            }
            set(i, bust[i] === 3 ? NIP_RGB : bust[i] === 2 ? AREOLA_RGB : near ? LINE_RGB : edge ? EDGE_RGB : bustEdge(bust, hit, tt, i, x, y, width, height, BUST_DEPTH) ? BUST_RGB : sockL[i] ? SOCK_RGB[sockL[i] - 1] : BODY_RGB, BODY_A);
          }
        }
        if (hit[i]) depth[i] = KL ? ((SXF * ((x + .5) / K - ax)) * c - 2 * tt[i] * s) / gw : (2 * tt[i] + (tt[i] - ((y + .5) / K - ay))) / 32;   // lit 體位：深度用世界 x（跟 renderSide／renderMan 同一套，偷看照深度合成她和客人）
      }
      if (stamps.length) {
        for (const st of stamps) {
          const qx = st.q[0], qy = st.q[1], qz = st.q[2];
          let best = -1, bestD = 1e9, bx = 0, by = 0;
          for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            const i = y * width + x;
            if (!m[i] || !hit[i] || bust[i] !== 1) continue;
            const sx0 = SXF * ((x + .5) / K - ax), sy0 = (y + .5) / K - ay, t0 = tt[i];
            const [X, Y, Z] = camRay ? camAt(x, y, t0) : [(sx0 * c - 2 * t0 * s) / gw, (sx0 * s + 2 * t0 * c) / gw, -sy0];
            const d = hypot3(X - qx, Y - qy, Z - qz);
            if (d < bestD) { bestD = d; best = i; bx = x; by = y; }
          }
          if (best < 0) continue;
          const rPix = Math.max(2, Math.round(0.9 * K * (camPxAt ? camPxAt([qx, qy, qz]) : camPx)));
          for (let oy = -rPix; oy <= rPix; oy++) for (let ox = -rPix; ox <= rPix; ox++) {
            if (ox * ox + oy * oy > rPix * rPix + 0.2) continue;
            const xx = bx + ox, yy = by + oy;
            if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
            const i = yy * width + xx;
            if (!m[i] || bust[i] !== 1) continue;
            set(i, NIP_RGB, 255);
          }
        }
      }
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {   // pinholes take their neighbours' depth
        const i = y * width + x;
        if (!holes[i]) continue;
        let sum = 0, cnt = 0;
        for (const j of [i - width, i + width, i - 1, i + 1]) if (j >= 0 && j < n && Number.isFinite(depth[j]) && hit[j]) { sum += depth[j]; cnt++; }
        depth[i] = cnt ? sum / cnt : 0;
      }
      return { width, height, anchor: { x: ax * K, y: ay * K }, pixels, depth, bust, knead: kneadOut() };   // 2026-11-29 bust：每格是不是乳房（1 皮膚、2 乳暈、3 乳頭；聊天肉色陰影分乳房／胸廓用）
    }
    // 2026-11-01 拆圖層樣品：各部位分開算原始資料，每格取最近（tt 最大）的那個，再統一上色。union of SDF＝每格最近的表面，所以結果應與整張一起算相同。
    const PARTS = ['head', 'chest', 'waist', 'hips', 'torso', 'breast', 'armL', 'armR', 'legs', 'over'];   // 2026-11-03 torso 只剩各姿勢另加的小零件（手掌墊、手機…）
    function renderParts(doll, pose, frame, yaw, opts = {}) {
      const bufs = {}; for (const pt of PARTS) bufs[pt] = render(doll, pose, frame, yaw, { ...opts, parts: [pt], gbuf: true });
      return { bufs, composite: renderComposite(doll, pose, frame, yaw, opts, bufs) };
    }
    function renderComposite(doll, pose, frame, yaw, opts, bufs) {
      const B = Object.values(bufs), n = B[0].hit.length, G = { hit: new Uint8Array(n), mat: new Uint8Array(n), tt: new Float64Array(n).fill(-1e9), bust: new Uint8Array(n), limb: new Uint8Array(n) };
      for (let i = 0; i < n; i++) for (const b of B) if (b.hit[i] && (!G.hit[i] || b.tt[i] > G.tt[i])) { G.hit[i] = 1; G.tt[i] = b.tt[i]; G.mat[i] = b.mat[i]; G.bust[i] = b.bust[i]; G.limb[i] = b.limb[i]; }
      return render(doll, pose, frame, yaw, { ...opts, gbufIn: G });
    }
    /** 側面正交投影（接客偷看）：視線沿 −x，螢幕 x＝ax＋y·scale、螢幕 y＝ay−z·scale。深度＝x（越大越近）。 */
    function renderSide(sh, P, cv, pal = SIDE_PAL) {
      const bodyRGB = pal.body, lineRGB = pal.line, bodyA = pal.a, hairRGB = pal.hair, hairHi = pal.hairHi, bustRGB = pal.bust;
      const width = cv.w, height = cv.h, ax = cv.ax, ay = cv.ay, k = cv.scale;
      const prims = sh.prims, np = prims.length;
      const wb = prims.map(p => { let q = [p.bc[0] + p.off[0], p.bc[1] + p.off[1], p.bc[2] + p.off[2]]; if (p.xf) { const w = mulV(p.xf.R, q); q = [w[0] + p.xf.t[0], w[1] + p.xf.t[1], w[2] + p.xf.t[2]]; } return q; });
      let xmax = -1e9, xmin = 1e9;
      for (let i = 0; i < np; i++) { xmax = Math.max(xmax, wb[i][0] + prims[i].br); xmin = Math.min(xmin, wb[i][0] - prims[i].br); }
      const n = width * height, hit = new Uint8Array(n), mat = new Uint8Array(n), tt = new Float64Array(n).fill(-1e9), bust = new Uint8Array(n), flat = new Uint8Array(n);
      const dist = [0, 0, 0];
      for (let py = 0; py < height; py++) {
        const Z = (ay - py - .5) / k;
        for (let px = 0; px < width; px++) {
          const Y = (px + .5 - ax) / k;
          const cand = [];
          for (let i = 0; i < np; i++) { const r = prims[i].br, dy = Y - wb[i][1], dz = Z - wb[i][2]; if (dy * dy + dz * dz < r * r) cand.push(i); }
          if (!cand.length) continue;
          const idx = py * width + px;
          let X = xmax;
          for (let it = 0; it < 160 && X >= xmin; it++) {
            dist[0] = dist[1] = dist[2] = 1e3;
            let bb = 0, fl = 0;
            for (const i of cand) { const m = prims[i].mat, d = primDist(prims[i], X, Y, Z); if (d < dist[m]) { dist[m] = d; if (m === 0) { bb = prims[i].bust ? 1 : 0; fl = prims[i].flat ? 1 : 0; } } }
            const d = Math.min(dist[0], dist[1], dist[2]);
            if (d < .05) { hit[idx] = 1; tt[idx] = X; let mm = dist[1] < dist[0] + .15 ? 2 : 1; if (dist[2] < .05 && dist[1] > .05) mm = 3; mat[idx] = mm; bust[idx] = mm === 1 ? bb : 0; flat[idx] = mm === 1 ? fl : 0; break; }
            X -= Math.max(d, .08) * .9;
          }
        }
      }
      const pixels = new Uint8ClampedArray(n * 4), depth = new Float32Array(n).fill(-Infinity), tone = new Uint8Array(n);   // tone：0＝不是明暗格、1 暗／2 中／3 亮
      const set = (i, rgb, a) => { pixels[i * 4] = rgb[0]; pixels[i * 4 + 1] = rgb[1]; pixels[i * 4 + 2] = rgb[2]; pixels[i * 4 + 3] = a; };
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (!hit[i]) continue;
        if (mat[i] === 2) { const up = y > 0 && hit[i - width] && mat[i - width] === 2; set(i, up ? hairRGB : hairHi, HAIR_A); }
        else if (mat[i] === 3) set(i, MARK_RGB, BODY_A);
        else {
          let near = false;
          for (const j of [i - width, i + width, i - 1, i + 1]) if (j >= 0 && j < n && hit[j] && tt[j] > tt[i] + 3.5 && !(flat[i] && flat[j])) { near = true; break; }
          if (flat[i] && !near) { tone[i] = 2; pixels[i * 4 + 3] = bodyA; }
          else if (near) set(i, lineRGB, bodyA);
          else if (bustEdge(bust, hit, tt, i, x, y, width, height, BUST_DEPTH)) set(i, bustRGB, bodyA);
          else { tone[i] = pal.flat ? 2 : sideTone(hit, mat, tt, i, x, y, width, height, k); pixels[i * 4 + 3] = bodyA; }
        }
        depth[i] = tt[i];
      }
      // 去雜點：一格跟上下左右（有明暗的）都不同階、而且鄰居多數同一階 → 併過去
      const tn = tone.slice(), TONES = [null, pal.lo, pal.body, pal.hi];
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = y * width + x; if (!tone[i]) continue;
        const cnt = [0, 0, 0, 0]; let m = 0;
        for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1]) if (j >= 0 && tone[j]) { cnt[tone[j]]++; m++; }
        if (m >= 3 && !cnt[tone[i]]) tn[i] = cnt.indexOf(Math.max(...cnt));
      }
      for (let i = 0; i < n; i++) if (tn[i]) { const c = TONES[tn[i]]; pixels[i * 4] = c[0]; pixels[i * 4 + 1] = c[1]; pixels[i * 4 + 2] = c[2]; }
      return { width, height, anchor: { x: ax, y: ay }, pixels, depth, scale: k };
    }
    // 2026-10-13：偷看側面的她改亮一點＋三階明暗（燈在左上前方），黑影疊黑影看不出形體
    // 2026-10-15：紫灰影子 → 暖燈下的膚色（使用者：太假）
    const SIDE_PAL = { body: [170, 118, 108], hi: [212, 158, 138], lo: [116, 76, 80], line: [70, 40, 48], hair: [38, 26, 34], hairHi: [76, 54, 62],
      bust: [226, 176, 156], a: 236, flat: true };   // flat：身體也平塗（使用者），只留前後重疊的分界線和乳房弧線
    const MAN_PAL = { body: [52, 86, 178], hi: [86, 124, 216], lo: [34, 58, 132], line: [22, 36, 96], hair: [26, 44, 108], hairHi: [26, 44, 108],
      bust: [52, 86, 178], a: 240 };
    const LIGHT = (() => { const v = [.55, -.55, .65], n = Math.hypot(...v); return v.map(c => c / n); })();
    /** 側面一格的明暗：用深度圖（世界 x）估法線，跟燈的方向做 Lambert，切成亮／中／暗三階。 */
    function sideTone(hit, mat, tt, i, x, y, w, h, k) {
      const d = (j) => (j >= 0 && hit[j] && mat[j] === 1 && Math.abs(tt[j] - tt[i]) < 2.5 ? tt[j] : null);
      const l = x > 0 ? d(i - 1) : null, r = x < w - 1 ? d(i + 1) : null, u = y > 0 ? d(i - w) : null, dn = y < h - 1 ? d(i + w) : null;
      const gy = l !== null && r !== null ? (r - l) / 2 : l !== null ? tt[i] - l : r !== null ? r - tt[i] : 0;
      const gz = u !== null && dn !== null ? (u - dn) / 2 : u !== null ? u - tt[i] : dn !== null ? tt[i] - dn : 0;
      const nx = 1, ny = -gy * k, nz = -gz * k, nn = Math.hypot(nx, ny, nz);
      const lam = (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / nn;
      return lam > .8 ? 3 : lam < .3 ? 1 : 2;
    }
    /** 乳房邊緣：這格是乳房，旁邊是身體（比它遠 ≥ thr）或外面 → 描線。 */
    function bustEdge(bust, hit, tt, i, x, y, w, h, thr) {
      if (!bust[i]) return false;
      // 上緣（往胸口接上去那邊）不描，只描下緣弧線和外側，不然正面看像穿了胸罩
      for (const [nx, ny, up] of [[x, y - 1, 1], [x, y + 1, 0], [x - 1, y, 0], [x + 1, y, 0]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) return true;
        const j = ny * w + nx;
        if (!hit[j]) return true;
        if (!up && !bust[j] && tt[j] < tt[i] - thr) return true;
      }
      return false;
    }
    function mirror(f) {
      const { width, height } = f, pixels = new Uint8ClampedArray(f.pixels.length), depth = new Float32Array(f.depth.length);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const a = y * width + x, b = y * width + (width - 1 - x);
        pixels.set(f.pixels.subarray(a * 4, a * 4 + 4), b * 4); depth[b] = f.depth[a];
      }
      return { width, height, anchor: { x: width - f.anchor.x, y: f.anchor.y }, pixels, depth };
    }
    /** 2026-10-31：頭髮圖層（只留頭髮像素）。舊做法用圓形 D 的身體算遮擋，換成大胸／下垂時，原本從縫裡露出的後髮會蓋在乳房上變成黑洞。
     * 新做法：頭髮單獨畫一次（全部頭髮）＋用最大的身體（H 罩杯 圓形／鐘型／下垂／托高）各畫一次；
     * 四種身體都看得到的像素＝擋在身體前面 → HAIR_A（一律蓋上）；其餘頭髮像素 → HAIR_BACK_A（前端只畫在身體以外）。 */
    function renderHairLayer(doll, pose = 'walk', frame = 0, yaw = 0, opts = {}) {
      const solo = render(doll, pose, frame, yaw, { ...opts, onlyMat: HAIR });
      const vars = [['round', 0], ['bell', 0], ['pendulous', 0], ['round', 1]].map(([shape, sup]) => render({ ...doll, cup: 'H', shape, braSupport: !!sup }, pose, frame, yaw, opts).pixels);
      const src = solo.pixels, out = new Uint8ClampedArray(src.length);
      for (let i = 0; i < src.length; i += 4) {
        if (src[i + 3] !== HAIR_A) continue;
        if (vars.every(v => v[i + 3] === HAIR_A)) { for (let j = 0; j < 4; j++) out[i + j] = vars[0][i + j]; }
        else { out[i] = src[i]; out[i + 1] = src[i + 1]; out[i + 2] = src[i + 2]; out[i + 3] = HAIR_BACK_A; }
      }
      return { ...solo, pixels: out };
    }
    /** 房間座位朝向 → 模型 yaw（left=往 +v 左下，right=往 +u 右下）。 */
    const SEAT_YAW = { left: -45, right: 45, 'back-right': 135, 'back-left': -135 };
    return { ANIME_HEAD, bodyDist, primDist, smin, FAINT_RGB, PARTS, renderParts, renderComposite, POSES, BROW_RGB, BROW_LO_RGB, LIPLO_RGB, LIPLO_LO_RGB, EYE_RGB, EYE_LO_RGB, MOUTH_RGB, MOUTH_LO_RGB, NOSES, NOSE_STYLES, NOSE_RGB, NOSE_LO_RGB, BLINDS, BLIND_RGB, BLIND_LO_RGB, PUBICS, LABIAS, PANTS, PUBIC_RGB, PUBIC_EDGE_RGB, LABIA_RGB, OPEN_RGB, HOLE_RGB, LACE_RGB, LACE_LO_RGB, BAND_RGB, CLOTHES, TRIM_RGB, CHAIN_RGB, WEIGHT_RGB, WEIGHT_LO_RGB, CLOTH_RGB, CLOTH_LO_RGB, CLOTH_A, SEX_DEPTH, W, H_CANVAS, ANCHOR, BODY_RGB, HAIR_RGB, HAIR_HI_RGB, LINE_RGB, MARK_RGB, BODY_A, HAIR_A, CUP_R, CUP_BOUNCE,
      BUILDS, BUILD_SPRING, SPRING, HAIRS, HAIR_MAP, WALK_FRAMES, WALK_FPS, DEFAULT, SEAT_YAW, POSES, CANVAS,
      SEX_THRUST, SEX_FRAME_MS, HER_J, SEX_POSES, PEEK_BED_Z, sexAnchor, sexBounceOf, renderMan, MAN_RGB, MAN_LINE_RGB, BUST_RGB, SIDE_PAL, MAN_PAL,
      lookToDoll, dollKey, hairStyle, renderHairLayer, EDGE_RGB, CREASE_RGB, HAIR_BACK_A, BACK_HAIRS, FRONT_HAIRS, skirtOf, proportions, cupRadius, bounceCurve, bounceAt, build, render, mirror };
  }
  const api = factory();
  api.factorySource = factory.toString();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.RoomDoll = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
