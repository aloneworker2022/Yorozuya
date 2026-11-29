/* 習慣系統（2026-11-29 使用者，PLAN §4.10）：妻子以上會提醒你的生活習慣（喝水、運動、看書、寫日誌…），
   提醒時在今天的筆記加一筆 • 待辦（「喝水 #習慣」），打勾＝做到一次。
   純資料＋純函式：app.js 擁有 state.habits（存檔），房間（test_room_summon.js）經 window.YorozuyaHabits 讀寫；node 測試共用。

   state.habits = {
     list: [{ id, name, on, from, to, goal, kind? }],   // from／to：時段（點，to 可到 24）；goal：一天目標次數
     log: { [id]: { day, count, lastAt, rem:{at, nag, nagAt}|null, angryDay, praisedDay, streak, streakDay, misses:[day] } },
     suggestAt, declined: { [id]: at }, late: [day]       // 她每週最多建議一次；拒絕的 30 天內不再提；熬夜的日子
   }
   一次「提醒週期」：提醒（nag 0）→ 60 分鐘沒做再唸（nag 1）→ 再 60 分鐘還沒做小生氣（nag 2，週期結束）。
   打勾就結束週期。一天多次的習慣（喝水）下一次提醒在上一次做完／週期結束後 every 分鐘。 */

const MIN = 60e3, DAY_MS = 864e5;
export const HABIT_KNOBS = {
  NAG_AFTER_MS: 60 * MIN,      // 提醒後多久沒做 → 再唸一次
  ANGRY_AFTER_MS: 60 * MIN,    // 再唸後多久沒做 → 小生氣
  ANGRY: { normal: [10, 14], pathological_wife: [14, 18] },
  EVERY_MAX_MIN: 120,          // 一天多次：最多每 2 小時一次（時段 ÷ 次數，取小的）
  EVERY_MIN_MIN: 30,
  STREAK_GOLD_CAP: 5,          // 連續第 n 天達標多給 min(n, 5) 金（跟日誌連寫同一套）
  SUGGEST_GAP_MS: 7 * DAY_MS,  // 一週最多建議一次
  DECLINE_MS: 30 * DAY_MS,     // 說「不用」的那個 30 天內不再提
  RECENT_DAYS: 7,
  MAX_HABITS: 12,
};
const K = HABIT_KNOBS;

export const DEFAULT_HABITS = [
  { id: "water", name: "喝水", on: true, from: 8, to: 22, goal: 6 },
  { id: "exercise", name: "運動", on: true, from: 17, to: 21, goal: 1 },
  { id: "read", name: "看書", on: true, from: 21, to: 24, goal: 1 },
  { id: "journal", name: "寫日誌", on: true, from: 21, to: 24, goal: 1, kind: "journal" },
  { id: "sleep", name: "早睡", on: false, from: 23, to: 24, goal: 1 },
];
/** 她會建議的（不在清單或關著的才提）。why：她看到的狀況（給模型寫台詞）。 */
export const SUGGEST_POOL = [
  { id: "stretch", name: "伸展", from: 10, to: 20, goal: 2, hint: "坐太久了，起來伸展一下" },
  { id: "walk", name: "散步", from: 16, to: 21, goal: 1, hint: "出去走一走、曬曬太陽" },
];

const clampInt = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
function cleanHabit(h, i = 0) {
  if (!h || typeof h !== "object") return null;
  const name = String(h.name || "").trim().slice(0, 12);
  if (!name) return null;
  const from = clampInt(h.from, 0, 23, 8);
  const to = Math.max(from + 1, clampInt(h.to, 1, 24, 22));
  const out = { id: String(h.id || `h${i}`).slice(0, 24), name, on: h.on !== false, from, to, goal: clampInt(h.goal, 1, 12, 1) };
  if (h.kind === "journal") out.kind = "journal";
  return out;
}

/** 補齊／修正存檔（沒有就放預設）。回傳 hs。 */
export function ensureHabits(s) {
  if (!s) return null;
  const hs = s.habits && typeof s.habits === "object" ? s.habits : {};
  const src = Array.isArray(hs.list) ? hs.list : DEFAULT_HABITS.map((h) => ({ ...h }));
  const seen = new Set();
  hs.list = src.map(cleanHabit).filter((h) => h && !seen.has(h.id) && seen.add(h.id)).slice(0, K.MAX_HABITS);
  hs.log = hs.log && typeof hs.log === "object" ? hs.log : {};
  hs.suggestAt = Number(hs.suggestAt) || 0;
  hs.declined = hs.declined && typeof hs.declined === "object" ? hs.declined : {};
  hs.late = Array.isArray(hs.late) ? hs.late.filter(Number.isFinite).slice(-14) : [];
  s.habits = hs;
  return hs;
}

/** 一天多次：兩次提醒的間隔（分鐘）；一天一次回 0。 */
export function everyMin(h) {
  if (!h || h.goal <= 1) return 0;
  return Math.max(K.EVERY_MIN_MIN, Math.min(K.EVERY_MAX_MIN, Math.floor((h.to - h.from) * 60 / h.goal)));
}
/** 今天這個習慣的紀錄（換日就歸零當天的次數與週期；連續天數保留）。 */
export function logOf(hs, id, day) {
  const L = hs.log[id] && typeof hs.log[id] === "object" ? hs.log[id] : (hs.log[id] = {});
  if (L.day !== day) {
    L.day = day; L.count = 0; L.lastAt = 0; L.rem = null;
  }
  L.count = Number(L.count) || 0;
  L.streak = Number(L.streak) || 0;
  L.misses = Array.isArray(L.misses) ? L.misses.filter((d) => d > day - 30) : [];
  return L;
}
const inWindow = (h, hour) => hour >= h.from && hour < h.to;
const habitById = (hs, id) => hs.list.find((h) => h.id === id) || null;

/**
 * 現在該提醒哪一個（最急的一個）。opts：{now, day, hour（含小數，例 21.5）, journalDone}。
 * 回傳 {habit, nag:0|1, log} 或 null。nag 1＝已經提醒過、還沒做，再唸一次。
 */
export function dueHabit(hs, { now = Date.now(), day, hour, journalDone = false } = {}) {
  if (!hs) return null;
  const out = [];
  for (const h of hs.list) {
    if (!h.on || !inWindow(h, hour)) continue;
    if (h.kind === "journal" && journalDone) continue;
    const L = logOf(hs, h.id, day);
    if (L.count >= h.goal) continue;
    if (L.rem) {
      if (L.rem.nag === 0 && now - L.rem.at >= K.NAG_AFTER_MS) out.push({ habit: h, nag: 1, log: L, at: L.rem.at });
      continue;
    }
    const ev = everyMin(h);
    if (L.lastAt) {
      if (!ev) continue;                                  // 一天一次：今天的週期結束了（生氣過）
      if (now - L.lastAt < ev * MIN) continue;
    }
    out.push({ habit: h, nag: 0, log: L, at: L.lastAt || 0 });
  }
  if (!out.length) return null;
  out.sort((a, b) => b.nag - a.nag || a.at - b.at);   // 再唸優先，其次等最久的
  const { habit, nag, log } = out[0];
  return { habit, nag, log };
}

/** 她提醒了（nag 0）／再唸了（nag 1）。 */
export function markReminded(hs, id, { now = Date.now(), day, nag = 0 } = {}) {
  const L = logOf(hs, id, day);
  if (nag >= 1 && L.rem) { L.rem.nag = 1; L.rem.nagAt = now; }
  else L.rem = { at: now, nag: 0, nagAt: 0 };
  return L;
}

/**
 * 打勾做到一次。回傳 {count, goal, reached（這次剛達標）, streak, bonus（連續天數金）}。
 * 連續天數：當天達到目標算一天；昨天也達標就 +1，不然從 1 算。
 */
export function noteDone(hs, id, { now = Date.now(), day } = {}) {
  const h = habitById(hs, id);
  if (!h) return null;
  const L = logOf(hs, id, day);
  L.count += 1;
  L.lastAt = now;
  L.rem = null;
  const reached = L.count === h.goal;
  let bonus = 0;
  if (reached && L.streakDay !== day) {
    L.streak = L.streakDay === day - 1 ? L.streak + 1 : 1;
    L.streakDay = day;
    bonus = Math.min(L.streak, K.STREAK_GOLD_CAP);
  }
  return { count: L.count, goal: h.goal, reached, streak: L.streak, bonus };
}
/** 打勾時她在家：稱讚＋感情 +1，每個習慣一天最多一次。回 true＝這次算。 */
export function takePraise(hs, id, day) {
  const L = logOf(hs, id, day);
  if (L.praisedDay === day) return false;
  L.praisedDay = day;
  return true;
}
/** 連續天數（今天還沒達標、昨天有達標，也照算到昨天）。 */
export function streakOf(hs, id, day) {
  const L = hs.log[id];
  if (!L) return 0;
  return L.streakDay === day || L.streakDay === day - 1 ? Number(L.streak) || 0 : 0;
}

/**
 * 再唸了還不做 → 小生氣。回傳 [{habit, level, cause}]（同一個習慣一天最多一次），並結束那個週期。
 * rnd 決定 10～14（病態 14～18）。
 */
export function overdue(hs, { now = Date.now(), day, stage = "wife", rnd = Math.random } = {}) {
  if (!hs) return [];
  const out = [];
  for (const h of hs.list) {
    if (!hs.log[h.id] || hs.log[h.id].day !== day) continue;
    const L = logOf(hs, h.id, day);
    if (!L.rem || L.rem.nag !== 1) continue;
    if (now - (L.rem.nagAt || L.rem.at) < K.ANGRY_AFTER_MS) continue;
    L.rem = null;
    L.lastAt = now;                                       // 週期結束（一天多次的照 every 再來）
    if (!L.misses.includes(day)) L.misses.push(day);
    if (L.angryDay === day) continue;
    L.angryDay = day;
    const [lo, hi] = K.ANGRY[stage === "pathological_wife" ? "pathological_wife" : "normal"];
    out.push({ habit: h, level: Math.round(lo + (hi - lo) * rnd()), cause: `提醒你${h.name}兩次了你都不理她` });
  }
  return out;
}

/** 現在這個習慣有沒有正在等你的提醒（筆記那筆還沒打勾）。 */
export function pendingOf(hs, id, day) {
  const L = hs?.log?.[id];
  return !!(L && L.day === day && L.rem);
}

/** 熬夜（凌晨 1～5 點還在用）記一天，給建議「早睡」用。 */
export function noteLate(hs, day, hour) {
  if (!hs || !(hour >= 1 && hour < 5)) return false;
  if (hs.late.includes(day)) return false;
  hs.late = [...hs.late, day].slice(-14);
  return true;
}

/**
 * 她看你的狀況建議一個新習慣（一週最多一次）。ctx：{now, day, journalStreakBroke}。
 * 回傳 {id, name, from, to, goal, why} 或 null。
 */
export function suggestHabit(hs, { now = Date.now(), day, journalStreakBroke = false } = {}) {
  if (!hs || now - (hs.suggestAt || 0) < K.SUGGEST_GAP_MS) return null;
  if (hs.list.filter((h) => h.on).length >= K.MAX_HABITS) return null;
  const ok = (id) => now - (Number(hs.declined[id]) || 0) >= K.DECLINE_MS && !hs.list.some((h) => h.id === id && h.on);
  const recent = (d) => d > day - K.RECENT_DAYS;
  const cand = [];
  const lateN = hs.late.filter(recent).length;
  const def = (id) => DEFAULT_HABITS.find((h) => h.id === id);
  if (lateN >= 2 && ok("sleep")) cand.push({ ...def("sleep"), why: `他這禮拜有 ${lateN} 天熬夜到凌晨` });
  if (journalStreakBroke && ok("journal")) cand.push({ ...def("journal"), why: "他的日誌連寫斷掉了" });
  for (const h of hs.list) {
    if (!h.on) continue;
    const L = hs.log[h.id];
    const miss = (L?.misses || []).filter(recent).length;
    // 常沒做到的：改建議「時段早一點、次數少一點」不是新習慣——這裡只拿來提「散步」代替運動
    if (h.id === "exercise" && miss >= 3 && ok("walk")) cand.push({ ...SUGGEST_POOL.find((x) => x.id === "walk"), why: "他最近運動常沒做到，散步比較輕鬆" });
  }
  for (const h of DEFAULT_HABITS) if (h.id !== "sleep" && ok(h.id)) cand.push({ ...h, why: `他沒有「${h.name}」這個習慣` });
  for (const h of SUGGEST_POOL) if (ok(h.id)) cand.push({ ...h, why: h.hint });
  const c = cand[0];
  if (!c) return null;
  const { id, name, from, to, goal, why, kind } = c;
  return kind ? { id, name, from, to, goal, why, kind } : { id, name, from, to, goal, why };
}
/** 她提了建議（不論答應與否，一週內不再提）。 */
export function noteSuggested(hs, now = Date.now()) { if (hs) hs.suggestAt = now; }
/** 好啊：加進清單（已有就打開）。 */
export function acceptSuggestion(hs, sug) {
  if (!hs || !sug) return null;
  const cur = habitById(hs, sug.id);
  if (cur) { cur.on = true; return cur; }
  const h = cleanHabit({ ...sug, on: true }, hs.list.length);
  if (h && hs.list.length < K.MAX_HABITS) hs.list.push(h);
  return h;
}
export function declineSuggestion(hs, sug, now = Date.now()) {
  if (hs && sug?.id) hs.declined[sug.id] = now;
}

/** 設定頁：新增一個（名字重複不加）。 */
export function addHabit(hs, { name, from = 9, to = 21, goal = 1 } = {}) {
  const nm = String(name || "").trim().slice(0, 12);
  if (!hs || !nm || hs.list.length >= K.MAX_HABITS || hs.list.some((h) => h.name === nm)) return null;
  let id = `u${Date.now().toString(36)}`;
  while (hs.list.some((h) => h.id === id)) id += "x";
  const h = cleanHabit({ id, name: nm, on: true, from, to, goal });
  hs.list.push(h);
  return h;
}
export function removeHabit(hs, id) {
  if (!hs) return false;
  const n = hs.list.length;
  hs.list = hs.list.filter((h) => h.id !== id);
  delete hs.log[id];
  return hs.list.length !== n;
}
export function updateHabit(hs, id, patch = {}) {
  const i = hs?.list.findIndex((h) => h.id === id) ?? -1;
  if (i < 0) return null;
  const h = cleanHabit({ ...hs.list[i], ...patch, id }, i);
  if (h) hs.list[i] = h;
  return h;
}

/** 筆記那筆的文字。 */
export function taskText(h) { return `${h.name} #習慣`; }
/** 本地提醒句（模型掛了用）。wife：妻子以上前面加「老公」。 */
export function fallbackRemind(h, nag = 0, rnd = Math.random) {
  const n = h?.name || "喝水";
  const pool = nag ? [`${n}啦！剛剛就跟你說了，怎麼還沒去？`, `欸，${n}呢？不要裝沒聽到喔。`]
    : [`${n}囉～我幫你記在筆記上了。`, `該${n}了喔，記得打勾給我看。`];
  return `老公，${pool[Math.floor(rnd() * pool.length)]}`;
}
