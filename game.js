'use strict';
// กติกาป๊อกเด้ง (ฟังก์ชันล้วน ไม่มี state)
const { randomInt } = require('crypto');

const SUITS = ['S', 'H', 'D', 'C'];

function makeDeck() {
  const deck = [];
  for (const s of SUITS) for (let r = 1; r <= 13; r++) deck.push({ r, s });
  return deck;
}

function shuffle(deck) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

const points = (cards) => cards.reduce((sum, c) => sum + (c.r >= 10 ? 0 : c.r), 0) % 10;

// cls: ป๊อก 6 > ตอง 5 > สเตรทฟลัช 4 > เรียง 3 > เซียน 2 > แต้ม 1
function evaluate(cards) {
  const p = points(cards);
  const sameSuit = cards.every((c) => c.s === cards[0].s);
  const sameRank = cards.every((c) => c.r === cards[0].r);

  if (cards.length === 2) {
    const deng = sameSuit || sameRank ? 2 : 1;
    const suffix = deng > 1 ? ` ${deng} เด้ง` : '';
    if (p >= 8) return { cls: 6, sub: p, deng, name: `ป๊อก ${p}${suffix}` };
    return { cls: 1, sub: p, deng, name: `${p} แต้ม${suffix}` };
  }

  const high = (r) => (r === 1 ? 14 : r);
  if (sameRank) return { cls: 5, sub: high(cards[0].r), deng: 5, name: 'ตอง 5 เด้ง' };

  // เรียง: 2-3-4 ต่ำสุด, Q-K-A สูงสุด (A-2-3 และ K-A-2 ไม่นับ)
  const v = cards.map((c) => high(c.r)).sort((a, b) => a - b);
  if (v[1] === v[0] + 1 && v[2] === v[1] + 1) {
    return sameSuit
      ? { cls: 4, sub: v[2], deng: 5, name: 'สเตรทฟลัช 5 เด้ง' }
      : { cls: 3, sub: v[2], deng: 3, name: 'เรียง 3 เด้ง' };
  }
  if (cards.every((c) => c.r >= 11)) return { cls: 2, sub: 0, deng: 3, name: 'เซียน 3 เด้ง' };

  const deng = sameSuit ? 3 : 1;
  return { cls: 1, sub: p, deng, name: `${p} แต้ม${deng > 1 ? ` ${deng} เด้ง` : ''}` };
}

// คืนตัวคูณจากมุมมองผู้เล่น: +เด้ง = ชนะ, -เด้ง = แพ้, 0 = เสมอ
function compare(playerCards, dealerCards) {
  const a = evaluate(playerCards);
  const b = evaluate(dealerCards);
  const diff = a.cls - b.cls || a.sub - b.sub;
  if (diff > 0) return a.deng;
  if (diff < 0) return -b.deng;
  return 0;
}

const isPok = (cards) => cards.length === 2 && points(cards) >= 8;

module.exports = { makeDeck, shuffle, points, evaluate, compare, isPok };
