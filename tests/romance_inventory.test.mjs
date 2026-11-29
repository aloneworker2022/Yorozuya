import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
const room = fs.readFileSync(new URL('../web/content/test_room_summon.js', import.meta.url), 'utf8');
function fixture(main = true) {
  const ctx = vm.createContext({ window: {}, state: { inventory: { bouquet: 1, ring: 1 } },
    bootFailed: false, dirty: false, saves: 0, renders: 0,
    localInv: { bouquet: 0, ring: 0 }, girl: { stage: 'close_friend', affection: 300 },
    STAGE_AT: { girlfriend: 300 }, talkBusy: false, sheetOpen: () => true, sceneOpen: () => false });
  vm.runInContext(`function scheduleSave(){saves++} function renderInventory(){renders++}
    function playerInv(){return localInv}`, ctx);
  if (main) vm.runInContext(app.match(/window\.YorozuyaInventory = \{[\s\S]*?\n\};/)[0], ctx);
  for (const name of ['datingStages', 'romanceInv', 'consumeRomanceItem', 'canConfessGirl', 'canProposeGirl']) {
    vm.runInContext(room.match(new RegExp(`function ${name}\\([^]*?\\n\\}`))[0], ctx);
  }
  return ctx;
}
test('shop bouquet unlocks confession despite empty room inventory, consumes and saves once', () => {
  const c = fixture();
  assert.equal(c.canConfessGirl(), true);
  c.girl.affection = 299; assert.equal(c.canConfessGirl(), false);
  c.girl.affection = 350;
  assert.equal(c.consumeRomanceItem('bouquet'), true);
  assert.equal(c.state.inventory.bouquet, 0);
  assert.equal(c.canConfessGirl(), false);
  assert.equal(c.consumeRomanceItem('bouquet'), false);
  assert.equal(c.saves, 1); assert.equal(c.renders, 1);
});
test('current main inventory remains authoritative after replacement, stale room items do not unlock', () => {
  const c = fixture();
  c.localInv.bouquet = 9; c.state.inventory = { bouquet: 0, ring: 1 };
  assert.equal(c.canConfessGirl(), false);
  c.girl.stage = 'girlfriend'; assert.equal(c.canProposeGirl(), true);
  assert.equal(c.consumeRomanceItem('ring'), true);
  assert.equal(c.canProposeGirl(), false);
  c.bootFailed = true; c.state.inventory.bouquet = 1; c.girl.stage = 'close_friend';
  assert.equal(c.canConfessGirl(), false);
});
test('standalone sandbox retains local inventory', () => {
  const c = fixture(false); c.localInv.bouquet = 1;
  assert.equal(c.canConfessGirl(), true);
  assert.equal(c.consumeRomanceItem('bouquet'), true);
  assert.equal(c.localInv.bouquet, 0); assert.equal(c.saves, 0);
});
