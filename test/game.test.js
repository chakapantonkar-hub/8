'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { evaluate, compare, makeDeck } = require('../game');
const { Room } = require('../room');

// 'AS' = เอโพดำ, 'TH' = 10 โพแดง
const c = (str) => str.split(' ').map((x) => ({ r: 'A23456789TJQK'.indexOf(x[0]) + 1, s: x[1] }));

test('สำรับมี 52 ใบไม่ซ้ำ', () => {
  assert.strictEqual(new Set(makeDeck().map((x) => x.r + x.s)).size, 52);
});

test('ประเภทไพ่และเด้ง', () => {
  assert.strictEqual(evaluate(c('4S 5H')).name, 'ป๊อก 9');
  assert.strictEqual(evaluate(c('4S 4H')).name, 'ป๊อก 8 2 เด้ง');
  assert.strictEqual(evaluate(c('2S 3S')).name, '5 แต้ม 2 เด้ง');
  assert.strictEqual(evaluate(c('7S 7H 7D')).name, 'ตอง 5 เด้ง');
  assert.strictEqual(evaluate(c('QS KS AS')).name, 'สเตรทฟลัช 5 เด้ง');
  assert.strictEqual(evaluate(c('2S 3H 4D')).name, 'เรียง 3 เด้ง');
  assert.strictEqual(evaluate(c('AS 2H 3D')).name, '6 แต้ม');
  assert.strictEqual(evaluate(c('JS JH KD')).name, 'เซียน 3 เด้ง');
  assert.strictEqual(evaluate(c('2H 5H 9H')).name, '6 แต้ม 3 เด้ง');
});

test('การเปรียบเทียบ', () => {
  assert.strictEqual(compare(c('4S 5H'), c('4D 4C')), 1); // ป๊อก 9 > ป๊อก 8
  assert.strictEqual(compare(c('4S 4H'), c('2S 3H 4D')), 2); // ป๊อก > เรียง
  assert.strictEqual(compare(c('7S 7H 7D'), c('QS KS AS')), 5); // ตอง > สเตรทฟลัช
  assert.strictEqual(compare(c('2S 3H'), c('JS JH KD')), -3); // แพ้เซียน
  assert.strictEqual(compare(c('2S 3H'), c('4D AC')), 0); // แต้มเท่ากัน = เสมอ
});

function setup(n, cards) {
  const room = new Room('TEST');
  const ps = Array.from({ length: n }, (_, i) => room.addPlayer(`p${i}`));
  if (cards) room.buildDeck = () => cards.slice().reverse(); // ใบแรกถูกแจกก่อน
  return { room, ps };
}

test('สูงสุด 8 คน', () => {
  const { room } = setup(8);
  assert.throws(() => room.addPlayer('p9'), /ห้องเต็ม/);
});

test('8 คนเล่นครบตา ชิปรวมคงที่ ไม่เปิดไพ่คนอื่น', () => {
  for (let trial = 0; trial < 300; trial++) {
    const { room, ps } = setup(8);
    for (const p of ps.slice(1)) room.bet(p.id, 100);
    room.deal(ps[0].id);
    while (room.phase !== 'betting') {
      const view = room.viewFor(ps[1].id);
      for (const q of view.players) {
        if (q.id !== ps[1].id && !room.get(q.id).revealed) assert.strictEqual(q.cards, null);
      }
      room.act(room.turnId, Math.random() < 0.6);
    }
    assert.strictEqual(ps.reduce((s, p) => s + p.chips, 0), 8000);
    assert.ok(ps.slice(1).every((p) => p.settled));
    room.clearTimer();
  }
});

test('เจ้ามือป๊อก จบตาทันที', () => {
  // ลำดับแจก: ขา, เจ้ามือ, ขา, เจ้ามือ
  const { room, ps } = setup(2, c('2S 4H 3D 5C'));
  room.bet(ps[1].id, 100);
  room.deal(ps[0].id);
  assert.strictEqual(room.phase, 'betting');
  assert.strictEqual(ps[1].chips, 900);
  assert.strictEqual(ps[0].chips, 1100);
});

test('เจ้ามือจับขาก่อนจั่ว', () => {
  const { room, ps } = setup(3, c('2S 3H TD 2H 3D KC 9S'));
  room.bet(ps[1].id, 100);
  room.bet(ps[2].id, 100);
  room.deal(ps[0].id);
  room.act(ps[1].id, false);
  room.act(ps[2].id, false);
  room.catchPlayer(ps[0].id, ps[1].id); // ขา 4 แต้ม 2 เด้ง (คู่) vs เจ้ามือ 0 แต้ม
  assert.strictEqual(ps[1].chips, 1200);
  assert.strictEqual(room.phase, 'dealer');
  room.act(ps[0].id, true); // เจ้ามือจั่ว 9
  assert.strictEqual(room.phase, 'betting');
  assert.strictEqual(ps[2].chips, 900);
});

test('เจ้ามือออกกลางตา ตำแหน่งถูกส่งต่อ', () => {
  const { room, ps } = setup(3, c('2S 3H TD 2H 3D KC'));
  room.bet(ps[1].id, 100);
  room.bet(ps[2].id, 100);
  room.deal(ps[0].id);
  room.leave(ps[0].id);
  assert.strictEqual(room.phase, 'betting');
  assert.strictEqual(room.players.length, 2);
  assert.strictEqual(room.dealerId, ps[1].id);
  assert.strictEqual(room.hostId, ps[1].id);
});
