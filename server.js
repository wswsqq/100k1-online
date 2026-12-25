const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const session = require("express-session");
const { nanoid } = require("nanoid");
const fs = require("fs");
const path = require("path");
const authShopRoutes = require("./authShopRoutes");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const isProd = process.env.NODE_ENV === "production" || Boolean(process.env.RENDER);

app.set("trust proxy", 1);
app.use(express.json());
app.use(
  session({
    secret: process.env.SESSION_SECRET || "dev_secret_change_me",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      maxAge: 1000 * 60 * 60 * 24 * 14,
    },
  })
);
app.use("/api", authShopRoutes);
app.use(express.static("public"));

/* ===== Questions (из questions.json) ===== */
const QUESTIONS_PATH = path.join(__dirname, "questions.json");

function loadQuestions() {
  try {
    const raw = fs.readFileSync(QUESTIONS_PATH, "utf-8");
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) throw new Error("questions.json должен быть массивом");
    return data;
  } catch (e) {
    console.error("Не удалось загрузить questions.json:", e.message);
    return [];
  }
}

let QUESTIONS = loadQuestions();

if (QUESTIONS.length < 10) {
  console.warn("В questions.json мало вопросов (нужно хотя бы 10). Сейчас:", QUESTIONS.length);
}

const rooms = new Map();
const DISCONNECT_GRACE_MS = 25000;

const HOMOGLYPH_TO_CYR = {
  a: "а", b: "в", c: "с", e: "е", h: "н", k: "к",
  m: "м", o: "о", p: "р", t: "т", x: "х", y: "у",
};

function fixMixedHomoglyphs(text) {
  if (!/[а-яё]/i.test(text) || !/[a-z]/i.test(text)) return text;
  return text.replace(/[а-яёa-z0-9]+/gi, (tok) => {
    if (/[а-яё]/i.test(tok) && /[a-z]/i.test(tok)) {
      return tok.replace(/[a-z]/gi, (ch) => HOMOGLYPH_TO_CYR[ch.toLowerCase()] || ch);
    }
    return tok;
  });
}

function normalize(text) {
  let s = String(text || "").toLowerCase();
  s = fixMixedHomoglyphs(s);
  s = s.replace(/ё/g, "е");
  s = s.replace(/[-–—]+/g, " ");
  s = s.replace(/[^a-zа-я0-9\s]/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

const PREPOSITIONS = new Set(["в", "во", "на", "к", "ко", "с", "со", "из", "за", "от", "по", "до", "о", "об", "для", "при"]);

const VERB_REFLEXIVE = /(ться|тся|сь|ся)$/;
const RU_ENDINGS = [
  "уются", "ются", "атся", "ятся", "иться", "аться", "яться", "еться",
  "ями", "ами", "ого", "его", "ому", "ему", "ыми", "ими", "ешь", "ете", "ите",
  "ать", "ять", "ить", "еть", "ыть", "уть", "ой", "ей", "ом", "ем",
  "ам", "ям", "ах", "ях", "ов", "ев", "ых", "их", "ая", "яя", "ое", "ее",
  "ую", "юю", "ый", "ий", "ут", "ют", "ат", "ят", "ла", "ло", "ли", "ть",
  "а", "я", "о", "е", "у", "ю", "ы", "и", "ь",
];

function stemRu(word) {
  if (!word || word.length <= 3) return word;
  let w = word;
  if (w.length > 5 && VERB_REFLEXIVE.test(w)) {
    const cut = w.replace(VERB_REFLEXIVE, "");
    if (cut.length >= 3) w = cut;
  }
  for (const end of RU_ENDINGS) {
    if (w.endsWith(end)) {
      const stem = w.slice(0, -end.length);
      if (stem.length >= 3) {
        return stem;
      }
    }
  }
  return w;
}

function damerauLevenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const d = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) d[i][0] = i;
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[m][n];
}

function meaningfulTokens(normText) {
  const parts = normText ? normText.split(" ").filter(Boolean) : [];
  const filtered = parts.filter((t) => !PREPOSITIONS.has(t));
  return filtered.length ? filtered : parts;
}

function tokenTypoOk(a, b) {
  if (a === b) return true;
  const maxLen = Math.max(a.length, b.length);
  const minLen = Math.min(a.length, b.length);
  if (maxLen <= 4 || minLen <= 3) return false;
  if (Math.abs(a.length - b.length) > (maxLen >= 9 ? 2 : 1)) return false;

  const dist = damerauLevenshtein(a, b);
  if (maxLen <= 5) {
    return dist === 1 && a[0] === b[0];
  }
  if (maxLen <= 8) {
    return dist <= 1;
  }
  return dist <= 2;
}

function comparePhrases(inputNorm, candNorm) {
  if (!inputNorm || !candNorm) return null;
  if (inputNorm === candNorm) return "exact";

  const inToks = meaningfulTokens(inputNorm);
  const candToks = meaningfulTokens(candNorm);
  if (inToks.length === 0 || inToks.length !== candToks.length) return null;

  let allStem = true;
  let allTypo = true;
  for (let i = 0; i < inToks.length; i++) {
    const a = inToks[i];
    const b = candToks[i];
    if (a === b) continue;
    const sa = stemRu(a);
    const sb = stemRu(b);
    if (sa === sb && sa.length >= 3) {
      continue;
    }
    allStem = false;
    if (!tokenTypoOk(a, b) && !tokenTypoOk(sa, sb)) {
      allTypo = false;
      break;
    }
  }
  if (allStem) return "stem";
  if (allTypo) return "typo";
  return null;
}

function getAnswerVariants(answerObj) {
  const extra = [];
  if (Array.isArray(answerObj.aliases)) extra.push(...answerObj.aliases);
  if (Array.isArray(answerObj.synonyms)) extra.push(...answerObj.synonyms);
  return extra;
}

function matchAnswer(qObj, rawText) {
  const inputNorm = normalize(rawText);
  if (!inputNorm || !qObj || !Array.isArray(qObj.a)) return null;

  const RANK = { exact: 4, alias: 3, stem: 2, typo: 1 };
  let best = null;

  for (let i = 0; i < qObj.a.length; i++) {
    const a = qObj.a[i];
    const primaryNorm = normalize(a.text);
    const variants = getAnswerVariants(a);

    let hit = null;
    if (inputNorm === primaryNorm) {
      hit = "exact";
    } else {
      for (const v of variants) {
        if (inputNorm === normalize(v)) {
          hit = "alias";
          break;
        }
      }
      if (!hit) {
        const pCmp = comparePhrases(inputNorm, primaryNorm);
        if (pCmp === "stem") hit = "stem";
        else if (pCmp === "typo") hit = "typo";
      }
      if (!hit) {
        for (const v of variants) {
          const vCmp = comparePhrases(inputNorm, normalize(v));
          if (vCmp === "stem") {
            hit = "stem";
            break;
          }
          if (vCmp === "typo" && !hit) {
            hit = "typo";
          }
        }
      }
    }

    if (hit) {
      const candidate = { index: i, answer: a, points: a.points, matchedBy: hit };
      if (
        !best ||
        RANK[candidate.matchedBy] > RANK[best.matchedBy] ||
        (RANK[candidate.matchedBy] === RANK[best.matchedBy] && candidate.points > best.points)
      ) {
        best = candidate;
      }
    }
  }

  return best;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function clampInt(v, min, max, def) {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function buildDeck(limit) {
  const fresh = loadQuestions();
  if (fresh.length >= 10) QUESTIONS = fresh;

  const lim = clampInt(limit, 10, 20, 10);
  if (!QUESTIONS.length) return [];
  return shuffle(QUESTIONS).slice(0, lim);
}

function createRoom({ hostSocketId = null, mode = "host", questionCount = 10, questionDuration = 65 } = {}) {
  const m = ["host", "solo", "auto2"].includes(mode) ? mode : "host";
  const qc = clampInt(questionCount, 10, 20, 10);
  const dur = clampInt(questionDuration, 10, 300, 65);

  const minPlayersToStart = m === "auto2" ? 2 : 1;
  const autoAdvance = m === "solo" || m === "auto2";

  return {
    code: nanoid(6).toUpperCase(),
    hostSocketId,
    mode: m,

    phase: "lobby", // lobby | question | results | finished
    currentIndex: -1,

    players: new Map(),      // playerId -> { id, name, score, socketId, connected, ready, disconnectTimer }
    submissions: new Map(),  // playerId -> { text, points, autoPoints, matchedIndex, matchedText, matchedBy, manual }

    timer: null,
    paused: false,
    timeLeft: 0,
    questionDuration: dur,
    questionCount: qc,

    deck: buildDeck(qc),

    autoAdvance,
    minPlayersToStart,

    autoTimer: null,
    autoToken: 0,
  };
}

function findPlayerBySocket(room, socketId) {
  for (const p of room.players.values()) {
    if (p.socketId === socketId) return p;
  }
  return null;
}

function clearPlayerDisconnectTimers(room) {
  for (const p of room.players.values()) {
    if (p.disconnectTimer) {
      clearTimeout(p.disconnectTimer);
      p.disconnectTimer = null;
    }
  }
}

function resetReady(room) {
  for (const p of room.players.values()) p.ready = false;
}

function stopTimer(room) {
  if (room.timer) clearInterval(room.timer);
  room.timer = null;
  room.paused = false;
}

function stopAuto(room) {
  room.autoToken++;
  if (room.autoTimer) clearTimeout(room.autoTimer);
  room.autoTimer = null;
}

function startTimer(room, initialSeconds = null) {
  stopTimer(room);
  room.timeLeft = initialSeconds !== null ? initialSeconds : room.questionDuration;
  room.paused = false;

  room.timer = setInterval(() => {
    if (room.paused) return;
    room.timeLeft--;
    if (room.timeLeft <= 0) {
      stopTimer(room);
      room.timeLeft = 0;
      if (room.phase === "question") {
        room.phase = "results";
        emitUpdates(room);
        maybeScheduleAutoNext(room);
      } else {
        emitUpdates(room);
      }
      return;
    }
    emitUpdates(room);
  }, 1000);
}

function getQuestion(room) {
  if (room.currentIndex < 0 || room.currentIndex >= room.deck.length) return null;
  return room.deck[room.currentIndex];
}

function getConnectedPlayerCount(room) {
  let n = 0;
  for (const p of room.players.values()) {
    if (p.connected) n++;
  }
  return n;
}

function allAnswered(room) {
  const active = Array.from(room.players.values()).filter((p) => p.connected);
  if (active.length === 0) return false;
  return active.every((p) => room.submissions.has(p.id));
}

function getAnswerKey(qObj) {
  if (!qObj || !Array.isArray(qObj.a)) return [];
  return qObj.a
    .map((item, idx) => ({ text: item.text, points: item.points, index: idx }))
    .sort((a, b) => b.points - a.points);
}

function getPublicState(room) {
  const qObj = getQuestion(room);

  const submissions = [];
  for (const [pid, sub] of room.submissions.entries()) {
    const p = room.players.get(pid);
    if (!p) continue;
    submissions.push({
      pid,
      name: p.name,
      text: sub.text,
      points: sub.points,
      manual: Boolean(sub.manual),
      matchedText: sub.matchedText || null,
    });
  }
  submissions.sort((a, b) => (b.points - a.points) || a.name.localeCompare(b.name, "ru"));

  let readyCount = 0;
  let connectedCount = 0;
  for (const p of room.players.values()) {
    if (p.connected) {
      connectedCount++;
      if (p.ready) readyCount++;
    }
  }
  const allReady = connectedCount >= room.minPlayersToStart && readyCount === connectedCount;

  const players = Array.from(room.players.values())
    .map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      connected: p.connected,
      ready: Boolean(p.ready),
      answered: room.submissions.has(p.id),
    }))
    .sort((a, b) => (b.score - a.score) || a.name.localeCompare(b.name, "ru"));

  const showAnswerKey = room.phase === "results" || room.phase === "finished";

  return {
    code: room.code,
    mode: room.mode,
    phase: room.phase,
    paused: room.paused,
    questionNumber: room.currentIndex + 1,
    totalQuestions: room.deck.length,
    question: qObj ? qObj.q : "—",
    answerKey: showAnswerKey ? getAnswerKey(qObj) : [],

    players,
    submissions,

    answeredCount: room.submissions.size,
    playerCount: room.players.size,
    connectedCount,
    readyCount,
    allReady,

    timeLeft: room.timeLeft,
    questionDuration: room.questionDuration,
    minPlayersToStart: room.minPlayersToStart,
  };
}

function getHostState(room) {
  const base = getPublicState(room);
  const qObj = getQuestion(room);
  const key = qObj
    ? qObj.a
        .map((item, idx) => ({ text: item.text, points: item.points, index: idx }))
        .sort((a, b) => a.points - b.points)
    : [];

  const submissions = [];
  for (const [pid, sub] of room.submissions.entries()) {
    const p = room.players.get(pid);
    if (!p) continue;
    submissions.push({
      sid: pid,
      name: p.name,
      text: sub.text,
      points: sub.points,
      autoPoints: sub.autoPoints ?? sub.points,
      matchedIndex: Number.isInteger(sub.matchedIndex) ? sub.matchedIndex : -1,
      matchedText: sub.matchedText || null,
      matchedBy: sub.matchedBy || null,
      manual: Boolean(sub.manual),
    });
  }
  submissions.sort((a, b) => (b.points - a.points) || a.name.localeCompare(b.name, "ru"));

  return { ...base, key, submissions };
}

function emitUpdates(room) {
  io.to(room.code).emit("room:update", getPublicState(room));
  if (room.hostSocketId) io.to(room.hostSocketId).emit("host:update", getHostState(room));
}

function startNextQuestion(room) {
  stopAuto(room);
  stopTimer(room);

  room.currentIndex++;

  if (room.currentIndex >= room.deck.length) {
    room.currentIndex = room.deck.length - 1;
    room.phase = "finished";
    room.timeLeft = 0;
    emitUpdates(room);
    return;
  }

  room.phase = "question";
  room.submissions.clear();
  startTimer(room);
  emitUpdates(room);
}

function maybeStartAutoGame(room) {
  if (!room.autoAdvance) return;
  if (room.phase !== "lobby") return;

  const connected = Array.from(room.players.values()).filter((p) => p.connected);
  if (connected.length < room.minPlayersToStart) return;

  if (room.mode === "auto2") {
    const everyoneReady = connected.every((p) => p.ready);
    if (!everyoneReady) return;
  }

  startNextQuestion(room);
}

const AUTO_RESULTS_DELAY_MS = 4500;

function maybeScheduleAutoNext(room) {
  if (!room.autoAdvance) return;
  if (room.phase !== "results") return;

  const token = ++room.autoToken;
  room.autoTimer = setTimeout(() => {
    if (token !== room.autoToken) return;

    const isLast = (room.currentIndex + 1) >= room.deck.length;
    if (isLast) {
      room.phase = "finished";
      room.timeLeft = 0;
      emitUpdates(room);
      return;
    }
    startNextQuestion(room);
  }, AUTO_RESULTS_DELAY_MS);
}

function upsertPlayer(room, socket, { name, playerId }) {
  const safeName = (name || "Игрок").trim().slice(0, 24) || "Игрок";
  const pid = (typeof playerId === "string" && playerId.trim())
    ? playerId.trim().slice(0, 40)
    : nanoid(12);

  let p = room.players.get(pid);
  if (p) {
    if (p.disconnectTimer) {
      clearTimeout(p.disconnectTimer);
      p.disconnectTimer = null;
    }
    p.name = safeName;
    p.socketId = socket.id;
    p.connected = true;
  } else {
    p = {
      id: pid,
      name: safeName,
      score: 0,
      socketId: socket.id,
      connected: true,
      ready: false,
      disconnectTimer: null,
    };
    room.players.set(pid, p);
  }
  return p;
}

/* ===== Socket ===== */
io.on("connection", (socket) => {
  /* Host mode */
  socket.on("host:create", () => {
    const room = createRoom({ hostSocketId: socket.id, mode: "host", questionCount: 10, questionDuration: 65 });
    rooms.set(room.code, room);
    socket.join(room.code);
    socket.emit("host:created", { code: room.code });
    emitUpdates(room);
  });

  /* Auto create (solo / auto2) */
  socket.on("auto:create", ({ mode, name, seconds, count, playerId } = {}) => {
    const m = mode === "auto2" ? "auto2" : "solo";
    const room = createRoom({
      hostSocketId: null,
      mode: m,
      questionCount: count,
      questionDuration: seconds,
    });

    rooms.set(room.code, room);

    const p = upsertPlayer(room, socket, { name, playerId });
    socket.join(room.code);

    socket.emit("auto:created", {
      code: room.code,
      mode: room.mode,
      playerId: p.id,
    });

    emitUpdates(room);
    maybeStartAutoGame(room);
  });

  /* Player join or reconnect into existing room */
  socket.on("player:join", ({ code, name, playerId } = {}) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room) return socket.emit("error:msg", "Комната не найдена");

    const p = upsertPlayer(room, socket, { name, playerId });
    socket.join(room.code);
    socket.emit("player:session", { code: room.code, playerId: p.id });

    emitUpdates(room);
    maybeStartAutoGame(room);
  });

  /* Ready toggle in auto2 lobby */
  socket.on("player:set_ready", ({ code, ready } = {}) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.phase !== "lobby") return;

    const player = findPlayerBySocket(room, socket.id);
    if (!player) return;

    player.ready = Boolean(ready);
    emitUpdates(room);
    maybeStartAutoGame(room);
  });

  /* Restart solo/auto2 room with same players */
  socket.on("auto:restart", ({ code } = {}) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || !room.autoAdvance) return;

    stopAuto(room);
    stopTimer(room);

    room.deck = buildDeck(room.questionCount);
    room.currentIndex = -1;
    room.phase = "lobby";
    room.timeLeft = 0;
    room.submissions.clear();
    resetReady(room);
    for (const p of room.players.values()) p.score = 0;

    emitUpdates(room);
    maybeStartAutoGame(room);
  });

  socket.on("host:set_time", ({ code, seconds } = {}) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.hostSocketId !== socket.id) return;

    room.questionDuration = clampInt(seconds, 10, 300, room.questionDuration);
    if (room.phase === "question") room.timeLeft = Math.min(room.timeLeft, room.questionDuration);
    emitUpdates(room);
  });

  socket.on("host:set_qcount", ({ code, count } = {}) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.phase !== "lobby") return;

    const c = clampInt(count, 10, 20, 10);
    room.questionCount = c;
    room.deck = buildDeck(c);
    room.currentIndex = -1;
    room.submissions.clear();
    room.timeLeft = 0;
    emitUpdates(room);
  });

  socket.on("host:toggle_pause", ({ code } = {}) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.phase !== "question") return;

    room.paused = !room.paused;
    emitUpdates(room);
  });

  socket.on("host:add_time", ({ code, delta = 15 } = {}) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.phase !== "question") return;

    const add = clampInt(delta, 1, 120, 15);
    room.timeLeft = Math.min(300, (room.timeLeft || 0) + add);
    room.questionDuration = Math.max(room.questionDuration, room.timeLeft);
    emitUpdates(room);
  });

  socket.on("host:next", ({ code } = {}) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.hostSocketId !== socket.id) return;
    if (!(room.phase === "lobby" || room.phase === "results")) return;

    stopAuto(room);
    stopTimer(room);

    room.currentIndex++;
    if (room.currentIndex >= room.deck.length) {
      room.currentIndex = room.deck.length - 1;
      room.phase = "results";
      room.timeLeft = 0;
      emitUpdates(room);
      return;
    }

    room.phase = "question";
    room.submissions.clear();
    startTimer(room);
    emitUpdates(room);
  });

  socket.on("host:show_results", ({ code } = {}) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.phase !== "question") return;

    stopTimer(room);
    room.timeLeft = 0;
    room.phase = "results";
    emitUpdates(room);
  });

  socket.on("host:finish", ({ code } = {}) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.hostSocketId !== socket.id) return;

    stopAuto(room);
    stopTimer(room);
    room.timeLeft = 0;
    room.phase = "finished";
    emitUpdates(room);
  });

  socket.on("host:reset", ({ code } = {}) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.hostSocketId !== socket.id) return;

    stopAuto(room);
    stopTimer(room);

    room.timeLeft = 0;
    room.currentIndex = -1;
    room.phase = "lobby";
    room.submissions.clear();
    resetReady(room);
    for (const p of room.players.values()) p.score = 0;

    emitUpdates(room);
  });

  socket.on("host:manual_score", ({ code, sid, answerIndex, points } = {}) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.phase !== "results") return;

    const qObj = getQuestion(room);
    if (!qObj) return;

    const player = room.players.get(sid);
    const sub = room.submissions.get(sid);
    if (!player || !sub) return;

    let newPoints = null;
    let matchedIndex = -1;
    let matchedText = null;

    if (Number.isInteger(answerIndex) && answerIndex >= 0 && answerIndex < qObj.a.length) {
      newPoints = Number(qObj.a[answerIndex].points) || 0;
      matchedIndex = answerIndex;
      matchedText = qObj.a[answerIndex].text;
    } else if (answerIndex === -1) {
      newPoints = 0;
      matchedIndex = -1;
      matchedText = null;
    } else if (Number.isFinite(Number(points))) {
      newPoints = clampInt(points, 0, 100, sub.points);
      matchedIndex = -1;
      matchedText = null;
    } else {
      return;
    }

    const oldPoints = Number(sub.points) || 0;
    player.score += (newPoints - oldPoints);
    sub.points = newPoints;
    sub.matchedIndex = matchedIndex;
    sub.matchedText = matchedText;
    sub.manual = true;

    emitUpdates(room);
  });

  socket.on("host:undo_score", ({ code, sid } = {}) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.phase !== "results") return;

    const player = room.players.get(sid);
    const sub = room.submissions.get(sid);
    if (!player || !sub || !sub.manual) return;

    const oldPoints = Number(sub.points) || 0;
    const autoPoints = Number(sub.autoPoints) || 0;
    player.score += (autoPoints - oldPoints);
    sub.points = autoPoints;
    sub.matchedIndex = Number.isInteger(sub.autoMatchedIndex) ? sub.autoMatchedIndex : -1;
    sub.matchedText = sub.autoMatchedText || null;
    sub.manual = false;

    emitUpdates(room);
  });

  socket.on("host:leave", ({ code } = {}, ack) => {
    const normalizedCode = (code || "").toUpperCase();
    let targets = [];
    if (normalizedCode) {
      const r = rooms.get(normalizedCode);
      if (r && r.hostSocketId === socket.id) targets.push(r);
    } else {
      for (const r of rooms.values()) {
        if (r.hostSocketId === socket.id) targets.push(r);
      }
    }

    for (const room of targets) {
      stopAuto(room);
      stopTimer(room);
      clearPlayerDisconnectTimers(room);
      room.hostSocketId = null;
      rooms.delete(room.code);
      socket.to(room.code).emit("error:msg", "Ведущий покинул игру. Комната закрыта.");
      io.in(room.code).socketsLeave(room.code);
    }

    if (typeof ack === "function") ack({ ok: true });
  });

  socket.on("player:answer", ({ code, text } = {}) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.phase !== "question") return;

    const player = findPlayerBySocket(room, socket.id);
    if (!player) return;
    if (room.submissions.has(player.id)) return;

    const clean = String(text || "").replace(/\s+/g, " ").trim().slice(0, 60);
    if (clean.length < 2) {
      return socket.emit("error:msg", "Введите хотя бы 2 символа.");
    }

    const qObj = getQuestion(room);
    if (!qObj) return;

    const match = matchAnswer(qObj, clean);
    const points = match ? Number(match.points) || 0 : 0;

    player.score += points;
    room.submissions.set(player.id, {
      text: clean,
      points,
      autoPoints: points,
      autoMatchedIndex: match ? match.index : -1,
      autoMatchedText: match ? match.answer.text : null,
      matchedIndex: match ? match.index : -1,
      matchedText: match ? match.answer.text : null,
      matchedBy: match ? match.matchedBy : null,
      manual: false,
    });

    socket.emit("player:answered", {
      points,
      matchedText: match ? match.answer.text : null,
    });

    if (allAnswered(room)) {
      stopTimer(room);
      room.timeLeft = 0;
      room.phase = "results";
      emitUpdates(room);
      maybeScheduleAutoNext(room);
      return;
    }

    emitUpdates(room);
  });

  socket.on("disconnect", () => {
    for (const room of Array.from(rooms.values())) {
      let hostLeft = false;
      if (room.hostSocketId === socket.id) {
        room.hostSocketId = null;
        hostLeft = true;
      }

      const player = findPlayerBySocket(room, socket.id);
      if (player) {
        player.connected = false;
        player.socketId = null;
        if (player.disconnectTimer) clearTimeout(player.disconnectTimer);

        player.disconnectTimer = setTimeout(() => {
          const cur = rooms.get(room.code);
          if (!cur) return;
          const target = cur.players.get(player.id);
          if (!target || target.connected) return;

          cur.players.delete(player.id);
          cur.submissions.delete(player.id);

          if (!cur.hostSocketId && getConnectedPlayerCount(cur) === 0) {
            stopAuto(cur);
            stopTimer(cur);
            clearPlayerDisconnectTimers(cur);
            rooms.delete(cur.code);
            return;
          }

          if (cur.phase === "question" && allAnswered(cur)) {
            stopTimer(cur);
            cur.timeLeft = 0;
            cur.phase = "results";
            emitUpdates(cur);
            maybeScheduleAutoNext(cur);
            return;
          }

          if (cur.mode === "auto2" && getConnectedPlayerCount(cur) < cur.minPlayersToStart) {
            stopAuto(cur);
            stopTimer(cur);
            cur.timeLeft = 0;
            cur.phase = "lobby";
            cur.submissions.clear();
            resetReady(cur);
          }

          emitUpdates(cur);
        }, DISCONNECT_GRACE_MS);
      }

      if (!room.hostSocketId && getConnectedPlayerCount(room) === 0 && room.players.size === 0) {
        stopAuto(room);
        stopTimer(room);
        rooms.delete(room.code);
        continue;
      }

      if (player) {
        if (room.phase === "question" && allAnswered(room)) {
          stopTimer(room);
          room.timeLeft = 0;
          room.phase = "results";
          emitUpdates(room);
          maybeScheduleAutoNext(room);
          continue;
        }
        emitUpdates(room);
      } else if (hostLeft) {
        stopAuto(room);
        stopTimer(room);
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log("Сервер запущен на порту:", PORT));
```[cite: 6]
