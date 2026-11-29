// node tests/habits.test.mjs — 習慣系統（web/content/habits.js，PLAN §4.10）
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const dir = fileURLToPath(new URL("../web/content/", import.meta.url));
const H = await import(`${dir}habits.js`);
let pass = 0;
const t = (name, fn) => { fn(); pass += 1; console.log("ok -", name); };
const MIN = 60e3, T0 = Date.UTC(2026, 10, 29, 0), D = 20000;
const fresh = () => H.ensureHabits({});

t("預設清單：喝水／運動／看書／寫日誌開、早睡關", () => {
  const hs = fresh();
  assert.deepEqual(hs.list.map((h) => [h.id, h.on]), [["water", true], ["exercise", true], ["read", true], ["journal", true], ["sleep", false]]);
  assert.equal(H.everyMin(hs.list[0]), 120);
  assert.equal(H.everyMin(hs.list[1]), 0);
});
t("時段外不提醒；時段內第一次提醒", () => {
  const hs = fresh();
  assert.equal(H.dueHabit(hs, { now: T0, day: D, hour: 7 }), null);
  const d = H.dueHabit(hs, { now: T0, day: D, hour: 9 });
  assert.equal(d.habit.id, "water"); assert.equal(d.nag, 0);
});
t("提醒後 60 分再唸，再 60 分小生氣，一天只氣一次", () => {
  const hs = fresh();
  H.markReminded(hs, "water", { now: T0, day: D });
  assert.equal(H.dueHabit(hs, { now: T0 + 30 * MIN, day: D, hour: 9.5 }), null);
  const d = H.dueHabit(hs, { now: T0 + 61 * MIN, day: D, hour: 10 });
  assert.equal(d.nag, 1);
  H.markReminded(hs, "water", { now: T0 + 61 * MIN, day: D, nag: 1 });
  assert.deepEqual(H.overdue(hs, { now: T0 + 100 * MIN, day: D }), []);
  const a = H.overdue(hs, { now: T0 + 122 * MIN, day: D, rnd: () => 0 });
  assert.equal(a.length, 1); assert.equal(a[0].level, 10);
  assert.equal(H.overdue(hs, { now: T0 + 200 * MIN, day: D }).length, 0);
  // 週期結束：喝水 2 小時後再提醒；第二次也不理 → 不再生氣
  assert.equal(H.dueHabit(hs, { now: T0 + 200 * MIN, day: D, hour: 12 }), null);
  assert.equal(H.dueHabit(hs, { now: T0 + 243 * MIN, day: D, hour: 13 }).habit.id, "water");
  H.markReminded(hs, "water", { now: T0 + 243 * MIN, day: D });
  H.markReminded(hs, "water", { now: T0 + 304 * MIN, day: D, nag: 1 });
  assert.equal(H.overdue(hs, { now: T0 + 400 * MIN, day: D }).length, 0);
});
t("病態妻子氣比較多", () => {
  const hs = fresh();
  H.markReminded(hs, "water", { now: T0, day: D });
  H.markReminded(hs, "water", { now: T0 + 60 * MIN, day: D, nag: 1 });
  assert.equal(H.overdue(hs, { now: T0 + 130 * MIN, day: D, stage: "pathological_wife", rnd: () => 1 })[0].level, 18);
});
t("打勾結束週期；達標算連續天數，第 n 天 min(n,5) 金", () => {
  const hs = fresh();
  for (let day = D; day < D + 7; day++) {
    const r = H.noteDone(hs, "exercise", { now: T0 + (day - D) * 864e5, day });
    assert.equal(r.reached, true);
    assert.equal(r.bonus, Math.min(day - D + 1, 5));
  }
  // 斷一天 → 從 1 算
  assert.equal(H.noteDone(hs, "exercise", { now: T0, day: D + 8 }).bonus, 1);
  // 一天多次：第 6 次才達標
  for (let i = 1; i <= 6; i++) assert.equal(H.noteDone(hs, "water", { now: T0 + i * MIN, day: D }).reached, i === 6);
  assert.equal(H.dueHabit(hs, { now: T0 + 999 * MIN, day: D, hour: 15 })?.habit.id === "water", false);
});
t("做完喝水 2 小時內不再提醒喝水", () => {
  const hs = fresh();
  H.markReminded(hs, "water", { now: T0, day: D });
  H.noteDone(hs, "water", { now: T0 + 10 * MIN, day: D });
  assert.equal(H.pendingOf(hs, "water", D), false);
  assert.equal(H.dueHabit(hs, { now: T0 + 100 * MIN, day: D, hour: 10 }), null);
  assert.equal(H.dueHabit(hs, { now: T0 + 131 * MIN, day: D, hour: 11 }).habit.id, "water");
});
t("寫日誌：寫滿了就不提醒", () => {
  const hs = fresh();
  H.updateHabit(hs, "water", { on: false }); H.updateHabit(hs, "read", { on: false });
  assert.equal(H.dueHabit(hs, { now: T0, day: D, hour: 21.5 }).habit.id, "journal");
  assert.equal(H.dueHabit(hs, { now: T0, day: D, hour: 21.5, journalDone: true }), null);
});
t("換日歸零當天次數，保留連續天數", () => {
  const hs = fresh();
  H.noteDone(hs, "read", { now: T0, day: D });
  assert.equal(H.streakOf(hs, "read", D + 1), 1);
  const L = H.logOf(hs, "read", D + 1);
  assert.equal(L.count, 0); assert.equal(L.streak, 1);
  assert.equal(H.streakOf(hs, "read", D + 3), 0);
});
t("稱讚一天每個習慣一次", () => {
  const hs = fresh();
  assert.equal(H.takePraise(hs, "water", D), true);
  assert.equal(H.takePraise(hs, "water", D), false);
  assert.equal(H.takePraise(hs, "read", D), true);
  assert.equal(H.takePraise(hs, "water", D + 1), true);
});
t("建議：熬夜 2 天 → 早睡；一週一次；不用 30 天不再提", () => {
  const hs = fresh();
  H.noteLate(hs, D - 1, 2); H.noteLate(hs, D, 3); H.noteLate(hs, D, 3.5);
  assert.equal(hs.late.length, 2);
  const s = H.suggestHabit(hs, { now: T0, day: D });
  assert.equal(s.id, "sleep"); assert.match(s.why, /熬夜/);
  H.noteSuggested(hs, T0);
  assert.equal(H.suggestHabit(hs, { now: T0 + 864e5, day: D + 1 }), null);
  H.declineSuggestion(hs, s, T0);
  const s2 = H.suggestHabit(hs, { now: T0 + 8 * 864e5, day: D + 8 });
  assert.notEqual(s2?.id, "sleep");
  assert.equal(s2.id, "stretch");
  H.acceptSuggestion(hs, s2);
  assert.ok(hs.list.some((h) => h.id === "stretch" && h.on));
});
t("設定：新增／改／刪；名字重複不加；壞資料修正", () => {
  const hs = fresh();
  const h = H.addHabit(hs, { name: "冥想", from: 7, to: 9, goal: 1 });
  assert.ok(h);
  assert.equal(H.addHabit(hs, { name: "冥想" }), null);
  assert.equal(H.updateHabit(hs, h.id, { goal: 99, from: 20, to: 3 }).goal, 12);
  assert.equal(hs.list.find((x) => x.id === h.id).to, 21);
  assert.equal(H.removeHabit(hs, h.id), true);
  const bad = H.ensureHabits({ habits: { list: [{ name: "" }, { id: "a", name: "x" }, { id: "a", name: "y" }], log: 3 } });
  assert.equal(bad.list.length, 1); assert.deepEqual(bad.log, {});
});
t("本地提醒句有老公、筆記文字有 #習慣", () => {
  assert.match(H.fallbackRemind({ name: "喝水" }, 0, () => 0), /^老公，喝水/);
  assert.match(H.fallbackRemind({ name: "運動" }, 1, () => 0), /剛剛/);
  assert.equal(H.taskText({ name: "看書" }), "看書 #習慣");
});
console.log(`\n${pass} passed`);
