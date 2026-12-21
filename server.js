const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { nanoid } = require("nanoid");
const fs = require("fs");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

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
  // Short words (1-4 chars): forbid typos to avoid false matches (сок/сон, дом/дым, вода/еда)
  if (maxLen <= 4 || minLen <= 3) return false;
  if (Math.abs(a.length - b.length) > (maxLen >= 9 ? 2 : 1)) return false;

  const dist = damerauLevenshtein(a, b);
  if (maxLen <= 5) {
    // Require matching first letter on 5-letter words (avoid паста/каста, ручка/тучка)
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
  // перечитаем вопросы при построении новой колоды (чтобы обновления файла подхватывались после рестарта/правки)
  // Если хочешь подхватывать изменения без перезапуска — можно оставить так, оно будет читать файл каждый раз.
  const fresh = loadQuestions();
  if (fresh.length >= 10) QUESTIONS = fresh;

  const lim = clampInt(limit, 10, 20, 10);
  if (!QUESTIONS.length) return [];
  return shuffle(QUESTIONS).slice(0, lim);
}

/*
  mode:
    - host   (есть ведущий, вручную next/results/finish)
    - solo   (без ведущего, 1 игрок, авто-переходы)
    - auto2  (без ведущего, 2+ игроков, старт при >=2, авто-переходы)
*/
function createRoom({ hostSocketId = null, mode = "host", questionCount = 10, questionDuration = 60 } = {}) {
  const m = ["host", "solo", "auto2"].includes(mode) ? mode : "host";
  const qc = clampInt(questionCount, 10, 20, 10);
  const dur = clampInt(questionDuration, 10, 300, 60);

  const minPlayersToStart = m === "auto2" ? 2 : 1;
  const autoAdvance = m === "solo" || m === "auto2";

  return {
    code: nanoid(6).toUpperCase(),
    hostSocketId,
    mode: m,

    phase: "lobby", // lobby | question | results | finished
    currentIndex: -1,

    players: new Map(),      // socketId -> {name, score}
    submissions: new Map(),  // socketId -> {text, points}

    timer: null,
    timeLeft: 0,
    questionDuration: dur,

    deck: buildDeck(qc),

    autoAdvance,
    minPlayersToStart,

    autoTimer: null,
    autoToken: 0,
  };
}

function stopTimer(room) {
  if (room.timer) clearInterval(room.timer);
  room.timer = null;
}

function stopAuto(room) {
  room.autoToken++;
  if (room.autoTimer) clearTimeout(room.autoTimer);
  room.autoTimer = null;
}

function startTimer(room) {
  stopTimer(room);
  room.timeLeft = room.questionDuration;

  room.timer = setInterval(() => {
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

function allAnswered(room) {
  const playerCount = room.players.size;
  if (playerCount === 0) return false;
  return room.submissions.size >= playerCount;
}

function getPublicState(room) {
  const qObj = getQuestion(room);

  const submissions = [];
  for (const [sid, sub] of room.submissions.entries()) {
    const p = room.players.get(sid);
    if (!p) continue;
    submissions.push({
      name: p.name,
      text: sub.text,
      points: sub.points,
      manual: Boolean(sub.manual),
      matchedText: sub.matchedText || null,
    });
  }
  submissions.sort((a, b) => (b.points - a.points) || a.name.localeCompare(b.name, "ru"));

  const players = Array.from(room.players.values()).sort(
    (a, b) => (b.score - a.score) || a.name.localeCompare(b.name, "ru")
  );

  return {
    code: room.code,
    mode: room.mode,
    phase: room.phase,
    questionNumber: room.currentIndex + 1,
    totalQuestions: room.deck.length,
    question: qObj ? qObj.q : "—",

    players,
    submissions,

    answeredCount: room.submissions.size,
    playerCount: room.players.size,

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
  for (const [sid, sub] of room.submissions.entries()) {
    const p = room.players.get(sid);
    if (!p) continue;
    submissions.push({
      sid,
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
  if (room.players.size < room.minPlayersToStart) return;

  startNextQuestion(room);
}

const AUTO_RESULTS_DELAY_MS = 3000;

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

/* ===== Socket ===== */
io.on("connection", (socket) => {
  /* Host mode */
  socket.on("host:create", () => {
    const room = createRoom({ hostSocketId: socket.id, mode: "host", questionCount: 10, questionDuration: 60 });
    rooms.set(room.code, room);
    socket.join(room.code);
    socket.emit("host:created", { code: room.code });
    emitUpdates(room);
  });

  /* Auto create (solo / auto2) */
  socket.on("auto:create", ({ mode, name, seconds, count }) => {
    const m = mode === "auto2" ? "auto2" : "solo";
    const room = createRoom({
      hostSocketId: null,
      mode: m,
      questionCount: count,
      questionDuration: seconds,
    });

    rooms.set(room.code, room);

    const safeName = (name || "Игрок").trim().slice(0, 24) || "Игрок";
    room.players.set(socket.id, { name: safeName, score: 0 });
    socket.join(room.code);

    socket.emit("auto:created", {
      code: room.code,
      mode: room.mode,
    });

    emitUpdates(room);
    maybeStartAutoGame(room);
  });

  /* Player join into existing room */
  socket.on("player:join", ({ code, name }) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room) return socket.emit("error:msg", "Комната не найдена");

    const safeName = (name || "Игрок").trim().slice(0, 24) || "Игрок";
    room.players.set(socket.id, { name: safeName, score: 0 });
    socket.join(room.code);

    emitUpdates(room);
    maybeStartAutoGame(room);
  });

  socket.on("host:set_time", ({ code, seconds }) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.hostSocketId !== socket.id) return;

    room.questionDuration = clampInt(seconds, 10, 300, room.questionDuration);

    if (room.phase === "question") room.timeLeft = Math.min(room.timeLeft, room.questionDuration);
    emitUpdates(room);
  });

  socket.on("host:set_qcount", ({ code, count }) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.phase !== "lobby") return;

    const c = clampInt(count, 10, 20, 10);
    room.deck = buildDeck(c);
    room.currentIndex = -1;
    room.submissions.clear();
    room.timeLeft = 0;
    emitUpdates(room);
  });

  socket.on("host:next", ({ code }) => {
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

  socket.on("host:show_results", ({ code }) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.phase !== "question") return;

    stopTimer(room);
    room.timeLeft = 0;
    room.phase = "results";
    emitUpdates(room);
  });

  socket.on("host:finish", ({ code }) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.hostSocketId !== socket.id) return;

    stopAuto(room);
    stopTimer(room);
    room.timeLeft = 0;
    room.phase = "finished";
    emitUpdates(room);
  });

  socket.on("host:reset", ({ code }) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.hostSocketId !== socket.id) return;

    stopAuto(room);
    stopTimer(room);

    room.timeLeft = 0;
    room.currentIndex = -1;
    room.phase = "lobby";
    room.submissions.clear();
    for (const p of room.players.values()) p.score = 0;

    emitUpdates(room);
  });

  socket.on("host:manual_score", ({ code, sid, answerIndex, points }) => {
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

  socket.on("host:undo_score", ({ code, sid }) => {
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
      room.hostSocketId = null;
      rooms.delete(room.code);
      socket.to(room.code).emit("error:msg", "Ведущий покинул игру. Комната закрыта.");
      io.in(room.code).socketsLeave(room.code);
    }

    if (typeof ack === "function") ack({ ok: true });
  });

  socket.on("player:answer", ({ code, text }) => {
    const room = rooms.get((code || "").toUpperCase());
    if (!room || room.phase !== "question") return;
    if (room.submissions.has(socket.id)) return;

    const qObj = getQuestion(room);
    if (!qObj) return;

    const match = matchAnswer(qObj, text);
    const points = match ? Number(match.points) || 0 : 0;

    const player = room.players.get(socket.id);
    if (!player) return;

    player.score += points;
    room.submissions.set(socket.id, {
      text: (text || "").trim().slice(0, 60),
      points,
      autoPoints: points,
      autoMatchedIndex: match ? match.index : -1,
      autoMatchedText: match ? match.answer.text : null,
      matchedIndex: match ? match.index : -1,
      matchedText: match ? match.answer.text : null,
      matchedBy: match ? match.matchedBy : null,
      manual: false,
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

      const removed = room.players.delete(socket.id);
      if (removed) {
        room.submissions.delete(socket.id);
      }

      // Clean up empty rooms so no dangling rooms remain in memory
      if (!room.hostSocketId && room.players.size === 0) {
        stopAuto(room);
        stopTimer(room);
        rooms.delete(room.code);
        continue;
      }

      if (removed) {
        if (room.phase === "question" && allAnswered(room)) {
          stopTimer(room);
          room.timeLeft = 0;
          room.phase = "results";
          emitUpdates(room);
          maybeScheduleAutoNext(room);
          continue;
        }

        // если авто2 и игроков стало меньше минимума — вернёмся в lobby
        if (room.mode === "auto2" && room.players.size < room.minPlayersToStart) {
          stopAuto(room);
          stopTimer(room);
          room.timeLeft = 0;
          room.phase = "lobby";
          room.submissions.clear();
          emitUpdates(room);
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
