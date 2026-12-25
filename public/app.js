'use strict';
const $ = (id) => document.getElementById(id);
const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RANK = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };

let ws;
let state = null;
let pending = null; // ข้อความที่รอส่งเมื่อเชื่อมต่อได้
let deadline = null;

// sessionStorage: เปิดหลายแท็บ = หลายผู้เล่น, รีเฟรชแล้วยังอยู่ที่นั่งเดิม
const session = () => JSON.parse(sessionStorage.getItem('pokdeng') || 'null');

function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.onopen = () => {
    const s = session();
    if (s) send({ t: 'resume', ...s });
    else if (pending) send(pending);
    pending = null;
  };
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.t === 'joined') {
      sessionStorage.setItem('pokdeng', JSON.stringify({ code: msg.code, token: msg.token }));
      history.replaceState(null, '', `?room=${msg.code}`);
    } else if (msg.t === 'state') {
      state = msg.state;
      deadline = state.timeLeft === null ? null : Date.now() + state.timeLeft;
      render();
    } else if (msg.t === 'error') {
      toast(msg.msg);
    } else if (msg.t === 'expired') {
      sessionStorage.removeItem('pokdeng');
      state = null;
      $('table').hidden = true;
      $('lobby').hidden = false;
    }
  };
  ws.onclose = () => {
    if (state) toast('หลุดการเชื่อมต่อ กำลังต่อใหม่…');
    setTimeout(connect, 1500);
  };
}

function send(msg) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  else pending = msg;
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2500);
}

// สร้าง element โดยใช้ textContent เสมอ (ชื่อผู้เล่นมาจากคนอื่น)
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, onClick, cls) {
  const b = el('button', cls, text);
  b.onclick = onClick;
  return b;
}

function cardsEl(p) {
  const wrap = el('div', 'cards');
  for (let i = 0; i < p.cardCount; i++) {
    const c = p.cards && p.cards[i];
    if (!c) { wrap.append(el('div', 'card back')); continue; }
    const card = el('div', `card${c.s === 'H' || c.s === 'D' ? ' red' : ''}`);
    card.setAttribute('aria-label', `${RANK[c.r] || c.r}${SUIT[c.s]}`);
    card.append(el('span', '', RANK[c.r] || c.r), el('span', 'suit', SUIT[c.s]));
    wrap.append(card);
  }
  return wrap;
}

function seatEl(p) {
  const s = state;
  const seat = el('div', 'seat');
  if (p.id === s.turnId) seat.classList.add('turn');
  if (p.id === s.you) seat.classList.add('me');
  if (!p.online) seat.classList.add('off');

  const head = el('div', 'head');
  head.append(el('b', '', p.name));
  if (p.id === s.dealerId) head.append(el('span', 'tag', 'เจ้ามือ'));
  if (p.id === s.you) head.append(el('span', 'tag you', 'คุณ'));
  seat.append(head);

  const bet = p.id === s.dealerId ? '' : p.bet ? ` · เดิมพัน ${p.bet}` : ' · นั่งพัก';
  seat.append(el('div', 'chips', `ชิป ${p.chips}${bet}${p.online ? '' : ' · หลุด'}`));
  seat.append(cardsEl(p));
  if (p.hand) seat.append(el('div', 'hand', p.hand));
  if (p.result) {
    const a = p.result.amount;
    seat.append(el('div', `result ${a > 0 ? 'win' : a < 0 ? 'lose' : ''}`, a > 0 ? `+${a}` : a < 0 ? `${a}` : 'เสมอ'));
  }

  const me = s.players.find((q) => q.id === s.you);
  if (s.phase === 'dealer' && s.you === s.dealerId && me.cardCount === 2
      && p.id !== s.dealerId && p.inRound && !p.settled) {
    seat.append(button(`จับ (${p.cardCount} ใบ)`, () => send({ t: 'catch', id: p.id })));
  }
  if (s.phase === 'betting' && p.id !== s.dealerId && (s.you === s.hostId || s.you === s.dealerId)) {
    seat.append(button('ให้เป็นเจ้ามือ', () => send({ t: 'dealer', id: p.id }), 'link'));
  }
  return seat;
}

function statusText() {
  const s = state;
  const turn = s.players.find((p) => p.id === s.turnId);
  const sec = deadline ? ` (${Math.max(0, Math.ceil((deadline - Date.now()) / 1000))} วิ)` : '';
  if (s.phase === 'turns') return (s.turnId === s.you ? 'ตาคุณ จั่วหรืออยู่?' : `รอ ${turn.name}`) + sec;
  if (s.phase === 'dealer') return (s.turnId === s.you ? 'ตาเจ้ามือ: จับ จั่ว หรืออยู่' : 'รอเจ้ามือ') + sec;
  if (s.players.length < 2) return 'รอเพื่อนเข้าห้อง — กด “คัดลอกลิงก์ชวน”';
  if (s.you === s.dealerId) return 'รอขาวางเดิมพัน แล้วกดแจกไพ่';
  return s.players.find((p) => p.id === s.you).bet ? 'รอเจ้ามือแจกไพ่' : 'เลือกเดิมพันเพื่อร่วมตานี้';
}

function renderActions(me) {
  const s = state;
  const box = $('actions');
  box.replaceChildren();
  if (s.phase === 'betting') {
    if (me.id === s.dealerId) {
      const b = button('แจกไพ่', () => send({ t: 'deal' }), 'primary');
      b.disabled = !s.players.some((p) => p.id !== me.id && p.bet > 0 && p.online);
      box.append(b);
    } else {
      for (const n of [10, 50, 100, 200, 500]) {
        box.append(button(String(n), () => send({ t: 'bet', amount: n }), me.bet === n ? 'primary' : ''));
      }
      box.append(button('พัก', () => send({ t: 'bet', amount: 0 }), me.bet === 0 ? 'primary' : ''));
    }
  } else if (s.turnId === me.id) {
    box.append(
      button('จั่ว', () => send({ t: 'draw' }), 'primary'),
      button('อยู่', () => send({ t: 'stand' })),
    );
  }
}

function render() {
  const s = state;
  $('lobby').hidden = true;
  $('table').hidden = false;
  $('roomCode').textContent = s.code;
  $('count').textContent = `${s.players.length}/${s.maxPlayers} คน`;

  const me = s.players.find((p) => p.id === s.you);
  const dealer = s.players.find((p) => p.id === s.dealerId);
  $('dealerSeat').replaceChildren(seatEl(dealer));
  $('seats').replaceChildren(...s.players.filter((p) => p !== dealer).map(seatEl));
  $('status').textContent = statusText();

  const mine = $('mine');
  mine.replaceChildren();
  if (me.cardCount) mine.append(cardsEl(me), el('div', 'hand', me.hand));
  renderActions(me);
  $('log').replaceChildren(...s.log.slice().reverse().map((t) => el('li', '', t)));
}

setInterval(() => { if (state && deadline) $('status').textContent = statusText(); }, 500);

function enter(type) {
  const name = $('name').value.trim();
  if (!name) { toast('ใส่ชื่อก่อน'); $('name').focus(); return; }
  localStorage.setItem('pokdeng-name', name);
  const code = $('code').value.trim().toUpperCase();
  if (type === 'join' && !code) { toast('ใส่รหัสห้อง'); return; }
  send({ t: type, name, code });
}

$('create').onclick = () => enter('create');
$('join').onclick = () => enter('join');
$('leave').onclick = () => { if (confirm('ออกจากห้อง?')) send({ t: 'leave' }); };
$('share').onclick = async () => {
  const url = `${location.origin}/?room=${state.code}`;
  try { await navigator.clipboard.writeText(url); toast('คัดลอกลิงก์แล้ว'); }
  catch { prompt('คัดลอกลิงก์นี้ส่งให้เพื่อน', url); }
};

$('name').value = localStorage.getItem('pokdeng-name') || '';
const invited = new URLSearchParams(location.search).get('room');
if (invited) {
  $('code').value = invited.toUpperCase().slice(0, 5);
  if (session() && session().code !== $('code').value) sessionStorage.removeItem('pokdeng');
}
connect();
