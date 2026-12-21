
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');
const path = require('path');

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: '*' }
});

// הצגת המשחק מתוך התיקייה הראשית
app.use(express.static(__dirname));

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

const rooms = new Map();

const makeCode = () =>
  crypto.randomBytes(3).toString('hex').toUpperCase();

function roomView(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    players: [...room.players.values()].map(p => ({
      id: p.id,
      name: p.name,
      color: p.color
    }))
  };
}

function sendRoom(room) {
  io.to(room.code).emit('roomUpdate', roomView(room));
}

io.on('connection', socket => {

  socket.on('createRoom', (profile, cb) => {
    let code;

    do {
      code = makeCode();
    } while (rooms.has(code));

    const room = {
      code,
      hostId: socket.id,
      players: new Map(),
      track: null,
      racing: false
    };

    room.players.set(socket.id, {
      id: socket.id,
      name: String(profile?.name || 'שחקן').slice(0, 12),
      color: /^#[0-9a-f]{6}$/i.test(profile?.color)
        ? profile.color
        : '#ffd24a'
    });

    rooms.set(code, room);
    socket.join(code);
    socket.data.room = code;

    cb?.({ ok: true, room: roomView(room) });
    sendRoom(room);
  });

  socket.on('joinRoom', (payload, cb) => {
    const code = String(payload?.code || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');

    const room = rooms.get(code);

    if (!room)
      return cb?.({
        ok: false,
        error: 'לא מצאתי חדר עם הקוד הזה.'
      });

    if (room.racing)
      return cb?.({
        ok: false,
        error: 'המרוץ כבר התחיל. בקשו מהמארח לפתוח מרוץ חדש.'
      });

    if (room.players.size >= 4)
      return cb?.({
        ok: false,
        error: 'החדר מלא (עד 4 שחקנים).'
      });

    room.players.set(socket.id, {
      id: socket.id,
      name: String(payload?.name || 'שחקן').slice(0, 12),
      color: /^#[0-9a-f]{6}$/i.test(payload?.color)
        ? payload.color
        : '#4ad2ff'
    });

    socket.join(code);
    socket.data.room = code;

    cb?.({ ok: true, room: roomView(room) });
    sendRoom(room);
  });

  socket.on('startRace', track => {
    const room = rooms.get(socket.data.room);

    if (!room || room.hostId !== socket.id)
      return;

    room.track = track;
    room.racing = true;

    io.to(room.code).emit('raceStart', {
      track,
      players: roomView(room).players
    });
  });

  socket.on('playerState', state => {
    const room = rooms.get(socket.data.room);

    if (!room || !room.racing || !room.players.has(socket.id))
      return;

    const safe = {};

    for (const k of [
      'x', 'y', 'vx', 'vy', 'g', 'gr',
      'fin', 'ft', 'ab', 'sh', 'tb', 'inv'
    ]) {
      if (Number.isFinite(state?.[k]))
        safe[k] = state[k];
    }

    io.to(room.code)
      .except(socket.id)
      .emit('playerState', {
        id: socket.id,
        state: safe
      });
  });

  socket.on('raceFinished', () => {
    const room = rooms.get(socket.data.room);

    if (room)
      io.to(room.code).emit('playerFinished', socket.id);
  });

  socket.on('leaveRoom', () => leave(socket));

  socket.on('disconnect', () => leave(socket));
});

function leave(socket) {
  const code = socket.data.room;

  if (!code) return;

  const room = rooms.get(code);
  socket.data.room = null;

  if (!room) return;

  room.players.delete(socket.id);
  socket.leave(code);

  if (!room.players.size) {
    rooms.delete(code);
  } else {
    if (room.hostId === socket.id) {
      room.hostId = room.players.keys().next().value;
    }

    sendRoom(room);
  }
}

const port = process.env.PORT || 3000;

server.listen(port, '0.0.0.0', () => {
  console.log(`Race server listening on ${port}`);
});
