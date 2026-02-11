const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const rooms = new Map();

const CARD_ORDER = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const SUITS = ["♠", "♥", "♦", "♣"];

const isBlackKing = (card) => card.rank === "K" && (card.suit === "♠" || card.suit === "♣");
const isRedKing = (card) => card.rank === "K" && (card.suit === "♥" || card.suit === "♦");

const cardValue = (card) => {
  if (card.rank === "JOKER") return 0;
  if (isRedKing(card)) return -1;
  if (isBlackKing(card)) return 12;
  if (card.rank === "J" || card.rank === "Q") return 11;
  if (card.rank === "A") return 1;
  return Number(card.rank);
};

const cardAbility = (card) => {
  if (["7", "8"].includes(card.rank)) return "peek-own";
  if (["9", "10"].includes(card.rank)) return "peek-other";
  if (["J", "Q"].includes(card.rank)) return "blind-swap";
  if (isBlackKing(card)) return "king-look-swap";
  return null;
};

function createDeck() {
  const deck = [];
  let id = 0;
  for (const suit of SUITS) {
    for (const rank of CARD_ORDER) {
      deck.push({ id: `c-${id++}`, rank, suit, value: cardValue({ rank, suit }) });
    }
  }
  deck.push({ id: `c-${id++}`, rank: "JOKER", suit: "🃏", value: 0 });
  deck.push({ id: `c-${id++}`, rank: "JOKER", suit: "🃏", value: 0 });
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function gameView(room, viewerId) {
  const state = room.state;
  return {
    roomCode: room.code,
    started: state.started,
    turnPlayerId: state.turnPlayerId,
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      cardCount: p.hand.length,
      locked: Boolean(p.locked),
      cards: p.hand.map((card) => {
        const canSee = viewerId === p.id && (p.knownCardIds.has(card.id) || state.revealed);
        return canSee ? { id: card.id, label: `${card.rank}${card.suit}` } : { id: card.id, label: "🂠" };
      }),
      score: p.hand.reduce((sum, c) => sum + c.value, 0),
    })),
    discardTop: state.discard[state.discard.length - 1]
      ? `${state.discard[state.discard.length - 1].rank}${state.discard[state.discard.length - 1].suit}`
      : null,
    drawnCard: state.drawnCard && state.drawnCard.ownerId === viewerId
      ? `${state.drawnCard.card.rank}${state.drawnCard.card.suit}`
      : null,
    abilityPrompt: state.abilityPrompt && state.abilityPrompt.playerId === viewerId ? state.abilityPrompt : null,
    logs: state.logs.slice(-8),
    winner: state.winner,
    revealed: state.revealed,
    cambioCallerId: state.cambioCallerId,
  };
}

function getRoom(code) {
  return rooms.get(code);
}

function emitRoom(room) {
  room.state.players.forEach((p) => {
    io.to(p.id).emit("state", gameView(room, p.id));
  });
}

function nextTurn(state) {
  const idx = state.players.findIndex((p) => p.id === state.turnPlayerId);
  for (let n = 1; n <= state.players.length; n += 1) {
    const p = state.players[(idx + n) % state.players.length];
    if (p.hand.length >= 0) {
      state.turnPlayerId = p.id;
      return p;
    }
  }
  return null;
}

function startGame(room) {
  const state = room.state;
  state.started = true;
  state.revealed = false;
  state.logs = ["Game started."];
  state.deck = createDeck();
  state.discard = [];
  state.cambioCallerId = null;
  state.winner = null;

  state.players.forEach((p) => {
    p.hand = [state.deck.pop(), state.deck.pop(), state.deck.pop(), state.deck.pop()];
    p.locked = false;
    p.knownCardIds = new Set([p.hand[2].id, p.hand[3].id]);
  });

  state.turnPlayerId = state.players[Math.floor(Math.random() * state.players.length)].id;
}

function canInteractTarget(target) {
  return !target.locked;
}

function penaltyCard(state, player) {
  if (!state.deck.length) return;
  const penalty = state.deck.pop();
  player.hand.push(penalty);
  state.logs.push(`${player.name} took a penalty card.`);
}

function revealAndScore(state) {
  state.revealed = true;
  const withScore = state.players.map((p) => ({
    id: p.id,
    name: p.name,
    score: p.hand.reduce((sum, c) => sum + c.value, 0),
  }));
  withScore.sort((a, b) => a.score - b.score);
  const best = withScore[0];
  const tied = withScore.filter((p) => p.score === best.score);
  if (tied.length === 1) {
    state.winner = { ...best, penaltyApplied: false };
    state.logs.push(`${best.name} wins with ${best.score}.`);
  } else {
    state.winner = { ...best, tie: true, penaltyApplied: false };
    state.logs.push(`Round tied at ${best.score}.`);
  }

  if (state.cambioCallerId) {
    const caller = withScore.find((p) => p.id === state.cambioCallerId);
    const callerWonOutright = caller && state.winner && !state.winner.tie && state.winner.id === caller.id;
    if (!callerWonOutright && caller) {
      state.logs.push(`${caller.name} called Cambio but did not win outright (+10).`);
      state.winner.penaltyApplied = true;
    }
  }
}

io.on("connection", (socket) => {
  socket.on("create-room", ({ name }) => {
    const code = Math.random().toString(36).slice(2, 6).toUpperCase();
    const room = {
      code,
      state: {
        started: false,
        players: [],
        turnPlayerId: null,
        deck: [],
        discard: [],
        drawnCard: null,
        abilityPrompt: null,
        logs: [],
        winner: null,
        revealed: false,
        cambioCallerId: null,
      },
    };
    rooms.set(code, room);
    socket.emit("room-created", { code });
    socket.emit("joined", { code });
    socket.join(code);

    room.state.players.push({ id: socket.id, name: name || "Player", hand: [], knownCardIds: new Set(), locked: false });
    emitRoom(room);
  });

  socket.on("join-room", ({ code, name }) => {
    const room = getRoom(code);
    if (!room) {
      socket.emit("error-message", "Room not found.");
      return;
    }
    if (room.state.started) {
      socket.emit("error-message", "Game already started.");
      return;
    }
    if (room.state.players.length >= 6) {
      socket.emit("error-message", "Room full.");
      return;
    }
    room.state.players.push({ id: socket.id, name: name || "Player", hand: [], knownCardIds: new Set(), locked: false });
    socket.join(code);
    socket.emit("joined", { code });
    emitRoom(room);
  });

  socket.on("start-game", ({ code }) => {
    const room = getRoom(code);
    if (!room) return;
    if (room.state.players.length < 3) {
      socket.emit("error-message", "Need at least 3 players.");
      return;
    }
    startGame(room);
    emitRoom(room);
  });

  socket.on("action", ({ code, type, payload }) => {
    const room = getRoom(code);
    if (!room) return;
    const state = room.state;
    const me = state.players.find((p) => p.id === socket.id);
    if (!me || !state.started) return;

    if (type === "quick-own") {
      const top = state.discard[state.discard.length - 1];
      if (!top) return;
      const card = me.hand[payload.index];
      if (!card) return;
      if (`${card.rank}${card.suit}` === `${top.rank}${top.suit}`) {
        me.hand.splice(payload.index, 1);
        state.logs.push(`${me.name} quick-discarded their own matching card.`);
      } else {
        penaltyCard(state, me);
      }
      emitRoom(room);
      return;
    }

    if (type === "quick-other") {
      const top = state.discard[state.discard.length - 1];
      const target = state.players.find((p) => p.id === payload.targetId);
      if (!top || !target || !canInteractTarget(target)) return;
      const targetCard = target.hand[payload.targetIndex];
      if (!targetCard) return;

      if (`${targetCard.rank}${targetCard.suit}` === `${top.rank}${top.suit}`) {
        const giverCard = me.hand[payload.giveIndex];
        if (!giverCard) return;
        target.hand.splice(payload.targetIndex, 1, giverCard);
        me.hand.splice(payload.giveIndex, 1);
        state.logs.push(`${me.name} successfully quick-discarded from ${target.name}.`);
      } else {
        penaltyCard(state, me);
      }
      emitRoom(room);
      return;
    }

    if (state.turnPlayerId !== socket.id) return;

    if (type === "call-cambio") {
      state.cambioCallerId = me.id;
      me.locked = true;
      state.logs.push(`${me.name} called CAMBIO.`);
      nextTurn(state);
      if (state.turnPlayerId === state.cambioCallerId) {
        revealAndScore(state);
      }
      emitRoom(room);
      return;
    }

    if (state.drawnCard && state.drawnCard.ownerId !== me.id) return;

    if (type === "draw") {
      if (state.drawnCard || !state.deck.length) return;
      state.drawnCard = { ownerId: me.id, card: state.deck.pop(), fromDiscard: false };
      emitRoom(room);
      return;
    }

    if (type === "take-discard") {
      if (state.drawnCard || !state.discard.length) return;
      state.drawnCard = { ownerId: me.id, card: state.discard.pop(), fromDiscard: true };
      emitRoom(room);
      return;
    }

    if (type === "discard-drawn") {
      if (!state.drawnCard) return;
      const dc = state.drawnCard;
      state.discard.push(dc.card);
      state.drawnCard = null;
      const ability = !dc.fromDiscard ? cardAbility(dc.card) : null;
      if (ability) {
        state.abilityPrompt = { playerId: me.id, ability, stage: "select" };
      } else {
        nextTurn(state);
        if (state.turnPlayerId === state.cambioCallerId) revealAndScore(state);
      }
      emitRoom(room);
      return;
    }

    if (type === "swap-drawn") {
      if (!state.drawnCard) return;
      if (me.locked) return;
      const index = payload.index;
      const old = me.hand[index];
      if (!old) return;
      me.hand[index] = state.drawnCard.card;
      state.discard.push(old);
      state.drawnCard = null;
      nextTurn(state);
      if (state.turnPlayerId === state.cambioCallerId) revealAndScore(state);
      emitRoom(room);
      return;
    }

    if (type === "ability") {
      const prompt = state.abilityPrompt;
      if (!prompt || prompt.playerId !== me.id) return;
      if (prompt.ability === "peek-own") {
        const card = me.hand[payload.index];
        if (!card) return;
        me.knownCardIds.add(card.id);
      }
      if (prompt.ability === "peek-other") {
        const t = state.players.find((p) => p.id === payload.targetId);
        if (!t) return;
        const card = t.hand[payload.index];
        if (!card) return;
        socket.emit("peek-result", `${t.name}: ${card.rank}${card.suit}`);
      }
      if (prompt.ability === "blind-swap") {
        const a = state.players.find((p) => p.id === payload.aPlayerId);
        const b = state.players.find((p) => p.id === payload.bPlayerId);
        if (!a || !b || !canInteractTarget(a) || !canInteractTarget(b)) return;
        const ca = a.hand[payload.aIndex];
        const cb = b.hand[payload.bIndex];
        if (!ca || !cb) return;
        a.hand[payload.aIndex] = cb;
        b.hand[payload.bIndex] = ca;
      }
      if (prompt.ability === "king-look-swap") {
        const a = state.players.find((p) => p.id === payload.aPlayerId);
        const b = state.players.find((p) => p.id === payload.bPlayerId);
        if (!a || !b || !canInteractTarget(a) || !canInteractTarget(b)) return;
        const ca = a.hand[payload.aIndex];
        const cb = b.hand[payload.bIndex];
        if (!ca || !cb) return;
        socket.emit("peek-result", `A: ${ca.rank}${ca.suit}, B: ${cb.rank}${cb.suit}`);
        if (payload.swap) {
          a.hand[payload.aIndex] = cb;
          b.hand[payload.bIndex] = ca;
        }
      }
      state.abilityPrompt = null;
      nextTurn(state);
      if (state.turnPlayerId === state.cambioCallerId) revealAndScore(state);
      emitRoom(room);
    }
  });

  socket.on("disconnect", () => {
    rooms.forEach((room, code) => {
      const before = room.state.players.length;
      room.state.players = room.state.players.filter((p) => p.id !== socket.id);
      if (!room.state.players.length) {
        rooms.delete(code);
      } else if (room.state.players.length !== before) {
        if (room.state.turnPlayerId === socket.id) {
          room.state.turnPlayerId = room.state.players[0].id;
        }
        emitRoom(room);
      }
    });
  });
});

const port = process.env.PORT || 3000;
server.listen(port, () => {
  console.log(`Cambio server running on http://localhost:${port}`);
});
