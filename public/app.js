const socket = io();

let roomCode = "";
let latestState = null;

const els = {
  name: document.getElementById("name"),
  room: document.getElementById("room"),
  create: document.getElementById("create"),
  join: document.getElementById("join"),
  start: document.getElementById("start"),
  players: document.getElementById("players"),
  state: document.getElementById("state"),
  logs: document.getElementById("logs"),
  msg: document.getElementById("message"),
};

function render(state) {
  latestState = state;
  els.room.value = state.roomCode;
  els.players.innerHTML = "";

  state.players.forEach((p) => {
    const row = document.createElement("div");
    row.className = "player";
    row.innerHTML = `<strong>${p.name}</strong> ${state.turnPlayerId === p.id ? "(turn)" : ""} ${p.locked ? "🔒" : ""}
      <div>Cards: ${p.cardCount} | Score: ${state.revealed ? p.score : "?"}</div>`;

    const cards = document.createElement("div");
    cards.className = "cards";
    p.cards.forEach((c, i) => {
      const b = document.createElement("button");
      b.className = "card";
      b.textContent = c.label;
      b.onclick = () => {
        const quickMode = prompt("Action: swap / own / ability-own / ability-other / ability-swap / ability-king / other");
        if (quickMode === "swap") send("swap-drawn", { index: i });
        if (quickMode === "own") send("quick-own", { index: i });
        if (quickMode === "ability-own") send("ability", { index: i });
        if (quickMode === "ability-other") {
          const targetId = prompt("Target player id?");
          send("ability", { targetId, index: i });
        }
        if (quickMode === "ability-swap") {
          const aPlayerId = prompt("A player id");
          const aIndex = Number(prompt("A index"));
          const bPlayerId = prompt("B player id");
          const bIndex = Number(prompt("B index"));
          send("ability", { aPlayerId, aIndex, bPlayerId, bIndex });
        }
        if (quickMode === "ability-king") {
          const aPlayerId = prompt("A player id");
          const aIndex = Number(prompt("A index"));
          const bPlayerId = prompt("B player id");
          const bIndex = Number(prompt("B index"));
          const swap = confirm("Swap after peek?");
          send("ability", { aPlayerId, aIndex, bPlayerId, bIndex, swap });
        }
      };
      cards.appendChild(b);
    });
    row.appendChild(cards);

    if (latestState && p.id !== socket.id) {
      const btn = document.createElement("button");
      btn.textContent = "Quick discard from this player";
      btn.onclick = () => {
        const targetIndex = Number(prompt("Target card index"));
        const giveIndex = Number(prompt("Your card index to give on success"));
        send("quick-other", { targetId: p.id, targetIndex, giveIndex });
      };
      row.appendChild(btn);
    }

    els.players.appendChild(row);
  });

  els.logs.innerHTML = "";
  state.logs.forEach((line) => {
    const li = document.createElement("li");
    li.textContent = line;
    els.logs.appendChild(li);
  });

  els.state.textContent = JSON.stringify(
    {
      turnPlayerId: state.turnPlayerId,
      discardTop: state.discardTop,
      drawnCard: state.drawnCard,
      abilityPrompt: state.abilityPrompt,
      winner: state.winner,
      cambioCallerId: state.cambioCallerId,
    },
    null,
    2,
  );
}

function send(type, payload = {}) {
  if (!roomCode) return;
  socket.emit("action", { code: roomCode, type, payload });
}

els.create.onclick = () => socket.emit("create-room", { name: els.name.value.trim() || "Player" });
els.join.onclick = () => socket.emit("join-room", { code: els.room.value.trim().toUpperCase(), name: els.name.value.trim() || "Player" });
els.start.onclick = () => socket.emit("start-game", { code: roomCode });

document.querySelectorAll("[data-action]").forEach((btn) => {
  btn.onclick = () => send(btn.dataset.action, {});
});

socket.on("room-created", ({ code }) => {
  roomCode = code;
  els.msg.textContent = `Room created: ${code}`;
});

socket.on("joined", ({ code }) => {
  roomCode = code;
  els.msg.textContent = `Joined: ${code}`;
});

socket.on("state", render);
socket.on("peek-result", (msg) => alert(msg));
socket.on("error-message", (msg) => (els.msg.textContent = msg));
