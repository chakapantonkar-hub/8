'use strict';
const { randomBytes } = require('crypto');
const { makeDeck, shuffle, evaluate, compare, isPok } = require('./game');

const MAX_PLAYERS = 8; // รวมเจ้ามือ
const START_CHIPS = 1000;
const MIN_BET = 10;
const MAX_BET = 500;
const TURN_MS = 30000;
const DEALER_MS = 45000;

class GameError extends Error {}
const fail = (msg) => { throw new GameError(msg); };

class Room {
  constructor(code, onChange = () => {}) {
    this.code = code;
    this.onChange = onChange;
    this.players = []; // เรียงตามที่นั่ง
    this.phase = 'betting'; // betting | turns | dealer
    this.deck = [];
    this.hostId = null;
    this.dealerId = null;
    this.turnId = null;
    this.deadline = null;
    this.timer = null;
    this.round = 0;
    this.log = [];
    this.buildDeck = () => shuffle(makeDeck()); // เปลี่ยนได้ตอนทดสอบ
  }

  get(id) { return this.players.find((p) => p.id === id); }
  get dealer() { return this.get(this.dealerId); }

  addPlayer(name) {
    if (this.players.length >= MAX_PLAYERS) fail(`ห้องเต็มแล้ว (สูงสุด ${MAX_PLAYERS} คน)`);
    let clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'ผู้เล่น';
    const base = clean;
    for (let n = 2; this.players.some((p) => p.name === clean); n++) clean = `${base} ${n}`;
    const p = {
      id: randomBytes(6).toString('hex'),
      token: randomBytes(16).toString('hex'),
      name: clean,
      chips: START_CHIPS,
      bet: 0,
      cards: [],
      inRound: false,
      settled: false,
      revealed: false,
      result: null,
      online: true,
      left: false,
    };
    this.players.push(p);
    if (!this.hostId) this.hostId = p.id;
    if (!this.dealerId) this.dealerId = p.id;
    this.note(`${p.name} เข้าห้อง`);
    return p;
  }

  note(text) {
    this.log.push(text);
    if (this.log.length > 30) this.log.shift();
  }

  // ---------- ช่วงวางเดิมพัน ----------
  bet(id, amount) {
    const p = this.get(id);
    if (this.phase !== 'betting') fail('ตอนนี้วางเดิมพันไม่ได้');
    if (id === this.dealerId) fail('เจ้ามือไม่ต้องวางเดิมพัน');
    if (!Number.isInteger(amount) || (amount !== 0 && (amount < MIN_BET || amount > MAX_BET))) {
      fail(`เดิมพันได้ ${MIN_BET}-${MAX_BET}`);
    }
    p.bet = amount;
  }

  setDealer(byId, targetId) {
    if (this.phase !== 'betting') fail('เปลี่ยนเจ้ามือได้หลังจบตาเท่านั้น');
    if (byId !== this.hostId && byId !== this.dealerId) fail('เฉพาะหัวห้องหรือเจ้ามือ');
    const target = this.get(targetId);
    if (!target) fail('ไม่พบผู้เล่น');
    this.clearTable();
    this.dealerId = target.id;
    target.bet = 0;
    this.note(`${target.name} เป็นเจ้ามือ`);
  }

  clearTable() {
    for (const p of this.players) {
      Object.assign(p, { cards: [], inRound: false, settled: false, revealed: false, result: null });
    }
  }

  deal(byId) {
    if (this.phase !== 'betting') fail('กำลังเล่นอยู่');
    if (byId !== this.dealerId) fail('เฉพาะเจ้ามือเท่านั้นที่แจกไพ่ได้');
    const betting = this.players.filter((p) => p.id !== this.dealerId && p.bet > 0 && p.online);
    if (!betting.length) fail('ยังไม่มีใครวางเดิมพัน');

    this.clearTable();
    this.round++;
    this.deck = this.buildDeck();
    const order = this.seatsAfterDealer().filter((p) => betting.includes(p));
    const all = [...order, this.dealer];
    for (const p of all) p.inRound = true;
    for (let i = 0; i < 2; i++) for (const p of all) p.cards.push(this.deck.pop());
    this.note(`--- ตาที่ ${this.round} ---`);

    if (isPok(this.dealer.cards)) {
      this.note(`เจ้ามือ${evaluate(this.dealer.cards).name}!`);
      for (const p of order) this.settle(p);
      this.endRound();
      return;
    }
    for (const p of order) if (isPok(p.cards)) this.settle(p);
    this.phase = 'turns';
    this.nextTurn();
  }

  seatsAfterDealer() {
    const i = this.players.findIndex((p) => p.id === this.dealerId);
    return [...this.players.slice(i + 1), ...this.players.slice(0, i)];
  }

  // ---------- ช่วงจั่ว ----------
  nextTurn() {
    const order = this.seatsAfterDealer().filter((p) => p.inRound && !p.settled);
    const next = order.find((p) => !p.acted && !p.left);
    if (next) {
      this.turnId = next.id;
      this.setTimer(TURN_MS, () => this.act(next.id, false));
      return;
    }
    this.turnId = null;
    if (!order.length) { this.endRound(); return; }
    this.phase = 'dealer';
    this.turnId = this.dealerId;
    this.setTimer(DEALER_MS, () => this.act(this.dealerId, false));
  }

  // draw = true จั่ว, false อยู่
  act(id, draw) {
    if (this.phase !== 'turns' && this.phase !== 'dealer') fail('ยังไม่ถึงช่วงจั่ว');
    if (id !== this.turnId) fail('ยังไม่ถึงตาคุณ');
    const p = this.get(id);
    if (draw) p.cards.push(this.deck.pop());
    this.note(`${p.name} ${draw ? 'จั่ว' : 'อยู่'}`);
    if (this.phase === 'turns') {
      p.acted = true;
      this.nextTurn();
    } else {
      for (const q of this.players) if (q.inRound && !q.settled && q.id !== this.dealerId) this.settle(q);
      this.endRound();
    }
  }

  // เจ้ามือ "จับ" ขาใดขาหนึ่งด้วยไพ่ 2 ใบ ก่อนตัดสินใจจั่ว
  catchPlayer(byId, targetId) {
    if (this.phase !== 'dealer' || byId !== this.dealerId) fail('จับไม่ได้ตอนนี้');
    if (this.dealer.cards.length !== 2) fail('จับได้เฉพาะตอนมีไพ่ 2 ใบ');
    const t = this.get(targetId);
    if (!t || !t.inRound || t.settled || t.id === this.dealerId) fail('จับคนนี้ไม่ได้');
    this.note(`เจ้ามือจับ ${t.name}`);
    this.settle(t);
    if (!this.players.some((q) => q.inRound && !q.settled && q.id !== this.dealerId)) this.endRound();
  }

  settle(p) {
    const dealer = this.dealer;
    const mult = compare(p.cards, dealer.cards);
    const amount = mult * p.bet;
    p.chips += amount;
    dealer.chips -= amount;
    p.settled = true;
    p.revealed = true;
    p.result = { amount };
    const word = amount > 0 ? `ได้ ${amount}` : amount < 0 ? `เสีย ${-amount}` : 'เสมอ';
    this.note(`${p.name} (${evaluate(p.cards).name}) ${word}`);
  }

  endRound() {
    this.clearTimer();
    const dealer = this.dealer;
    dealer.revealed = true;
    dealer.result = {
      amount: -this.players.reduce((s, p) => s + (p.id !== dealer.id && p.result ? p.result.amount : 0), 0),
    };
    this.phase = 'betting';
    this.turnId = null;
    for (const p of this.players) delete p.acted;
    for (const p of [...this.players]) if (p.left) this.remove(p.id);
  }

  // ---------- ออกจากห้อง ----------
  leave(id) {
    const p = this.get(id);
    if (!p) return;
    this.note(`${p.name} ออกจากห้อง`);
    if (this.phase === 'betting') { this.remove(id); return; }

    p.left = true;
    p.online = false;
    if (id === this.dealerId) {
      // เจ้ามือออกกลางตา: ยกเลิกขาที่ยังไม่คิดเงิน
      this.note('เจ้ามือออก ยกเลิกตานี้สำหรับขาที่ยังไม่คิดเงิน');
      this.endRound();
    } else if (this.turnId === id) {
      this.act(id, false);
    }
    if (this.hostId === id) this.passHost(id);
  }

  passHost(fromId) {
    const next = this.players.find((p) => p.id !== fromId && !p.left && p.online)
      || this.players.find((p) => p.id !== fromId && !p.left);
    if (next) this.hostId = next.id;
  }

  remove(id) {
    const i = this.players.findIndex((p) => p.id === id);
    if (i < 0) return;
    if (this.hostId === id) this.passHost(id);
    const wasDealer = this.dealerId === id;
    this.players.splice(i, 1);
    if (wasDealer && this.players.length) {
      const next = this.players[i % this.players.length];
      this.dealerId = next.id;
      next.bet = 0;
      this.note(`${next.name} เป็นเจ้ามือ`);
    }
    if (!this.players.length) { this.hostId = null; this.dealerId = null; this.clearTimer(); }
  }

  setTimer(ms, fn) {
    this.clearTimer();
    this.deadline = Date.now() + ms;
    this.timer = setTimeout(() => { fn(); this.onChange(); }, ms);
    this.timer.unref?.();
  }

  clearTimer() {
    clearTimeout(this.timer);
    this.timer = null;
    this.deadline = null;
  }

  // ข้อมูลที่ส่งให้แต่ละคน: ไม่ส่งไพ่ของคนอื่นที่ยังไม่เปิด
  viewFor(id) {
    return {
      code: this.code,
      you: id,
      hostId: this.hostId,
      dealerId: this.dealerId,
      turnId: this.turnId,
      phase: this.phase,
      round: this.round,
      timeLeft: this.deadline ? Math.max(0, this.deadline - Date.now()) : null,
      minBet: MIN_BET,
      maxBet: MAX_BET,
      maxPlayers: MAX_PLAYERS,
      log: this.log.slice(-12),
      players: this.players.map((p) => {
        const visible = p.id === id || p.revealed;
        return {
          id: p.id,
          name: p.name,
          chips: p.chips,
          bet: p.bet,
          online: p.online,
          inRound: p.inRound,
          settled: p.settled,
          result: p.result,
          cardCount: p.cards.length,
          cards: visible ? p.cards : null,
          hand: visible && p.cards.length ? evaluate(p.cards).name : null,
        };
      }),
    };
  }
}

module.exports = { Room, GameError, MAX_PLAYERS };
