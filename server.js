const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(express.static("public"));
app.get("/health", (_req, res) => res.json({ ok: true }));

const rooms = new Map();
function makeCode() {
  let code;
  do { code = String(100000 + crypto.randomInt(900000)); } while (rooms.has(code));
  return code;
}
io.on("connection", socket => {
  socket.on("createRoom", ({ name, color } = {}) => {
    const code = makeCode();
    const room = { seed: crypto.randomInt(1, 0x7fffffff), players: new Map() };
    rooms.set(code, room);
    join(socket, code, room, name, color);
  });
  socket.on("joinRoom", ({ code, name, color } = {}) => {
    code = String(code || "").replace(/\D/g, "");
    const room = rooms.get(code);
    if (!/^\d{6}$/.test(code) || !room) return socket.emit("roomError", "הקוד לא נמצא. בדוק שהקלדת נכון.");
    if (room.players.size >= 8) return socket.emit("roomError", "החדר מלא (עד 8 שחקנים).");
    join(socket, code, room, name, color);
  });
  function join(sock, code, room, name, color) {
    sock.data.roomCode = code;
    room.players.set(sock.id, { name: String(name || "שחקן").slice(0, 12), color: /^#[0-9a-f]{6}$/i.test(color || "") ? color : "#4ad2ff" });
    sock.join(code);
    sock.emit("roomJoined", { code, seed: room.seed });
  }
  socket.on("playerUpdate", state => {
    const code = socket.data.roomCode;
    if (!code || !rooms.has(code) || !state || typeof state.x !== "number" || typeof state.y !== "number") return;
    const player = rooms.get(code).players.get(socket.id);
    if (!player) return;
    io.to(code).except(socket.id).emit("playerUpdate", {
      id: socket.id, name: player.name, color: player.color,
      x: state.x, y: state.y, vx: state.vx, vy: state.vy,
      g: state.g, gr: state.gr, fin: state.fin, ft: state.ft,
      ab: state.ab, sh: state.sh, tb: state.tb
    });
  });
  socket.on("disconnect", () => {
    const code = socket.data.roomCode;
    if (!code || !rooms.has(code)) return;
    const room = rooms.get(code);
    room.players.delete(socket.id);
    socket.to(code).emit("playerLeft", socket.id);
    if (room.players.size === 0) rooms.delete(code);
  });
});

const port = process.env.PORT || 3000;
server.listen(port, "0.0.0.0", () => console.log(`Server listening on ${port}`));
