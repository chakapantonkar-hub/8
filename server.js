'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { randomInt } = require('crypto');
const { WebSocketServer } = require('ws');
const { Room, GameError } = require('./room');

const PORT = process.env.PORT || 3000;
const MAX_ROOMS = 500;
const IDLE_REMOVE_MS = 3 * 60 * 1000;

const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

const server = http.createServer((req, res) => {
  const file = FILES[req.url.split('?')[0]];
  if (!file) { res.writeHead(404).end('not found'); return; }
  res.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-cache' });
  fs.createReadStream(path.join(__dirname, 'public', file[0])).pipe(res);
});

const rooms = new Map(); // code -> Room
const sockets = new Map(); // playerId -> ws

const send = (ws, msg) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg));

function broadcast(room) {
  if (!room.players.length) { rooms.delete(room.code); return; }
  for (const p of room.players) {
    const ws = sockets.get(p.id);
    if (ws) send(ws, { t: 'state', state: room.viewFor(p.id) });
  }
}

function newRoom() {
  if (rooms.size >= MAX_ROOMS) throw new GameError('ห้องเต็มทั้งระบบ ลองใหม่ภายหลัง');
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do code = Array.from({ length: 5 }, () => letters[randomInt(letters.length)]).join('');
  while (rooms.has(code));
  const room = new Room(code, () => broadcast(room));
  rooms.set(code, room);
  return room;
}

function attach(ws, room, player) {
  const old = sockets.get(player.id);
  if (old && old !== ws) { old.session = null; old.close(); }
  clearTimeout(player.idleTimer);
  player.online = true;
  ws.session = { room, id: player.id };
  sockets.set(player.id, ws);
  send(ws, { t: 'joined', code: room.code, token: player.token });
}

function handle(ws, msg) {
  if (!ws.session) {
    let room;
    let player;
    if (msg.t === 'create') {
      room = newRoom();
      player = room.addPlayer(msg.name);
    } else {
      room = rooms.get(String(msg.code || '').toUpperCase());
      if (msg.t === 'resume') {
        player = room?.players.find((p) => p.token === msg.token && !p.left);
        if (!player) { send(ws, { t: 'expired' }); return; }
      } else if (msg.t === 'join') {
        if (!room) throw new GameError('ไม่พบห้องนี้');
        player = room.addPlayer(msg.name);
      } else return;
    }
    attach(ws, room, player);
    broadcast(room);
    return;
  }

  const { room, id } = ws.session;
  switch (msg.t) {
    case 'bet': room.bet(id, msg.amount); break;
    case 'deal': room.deal(id); break;
    case 'draw': room.act(id, true); break;
    case 'stand': room.act(id, false); break;
    case 'catch': room.catchPlayer(id, msg.id); break;
    case 'dealer': room.setDealer(id, msg.id); break;
    case 'leave':
      room.leave(id);
      sockets.delete(id);
      ws.session = null;
      send(ws, { t: 'expired' });
      break;
    default: return;
  }
  broadcast(room);
}

const wss = new WebSocketServer({ server, maxPayload: 1024 });

wss.on('connection', (ws) => {
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data);
      if (msg && typeof msg === 'object') handle(ws, msg);
    } catch (err) {
      if (err instanceof GameError) send(ws, { t: 'error', msg: err.message });
      else if (!(err instanceof SyntaxError)) console.error(err);
    }
  });
  ws.on('close', () => {
    if (!ws.session) return;
    const { room, id } = ws.session;
    sockets.delete(id);
    const player = room.get(id);
    if (!player) return;
    player.online = false;
    const expire = () => {
      // กลางตาอยู่ให้รอจบตาก่อน
      if (room.phase !== 'betting') { player.idleTimer = setTimeout(expire, 30000); return; }
      room.leave(id);
      broadcast(room);
    };
    player.idleTimer = setTimeout(expire, IDLE_REMOVE_MS);
    broadcast(room);
  });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 25000).unref();

server.listen(PORT, () => console.log(`ป๊อกเด้งเปิดที่ http://localhost:${PORT}`));
