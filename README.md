# Cambio Online (Prototype)

A realtime browser prototype for the card game **Cambio**, designed for private rooms (3–6 players) with no public matchmaking.

## What is implemented

- Private room creation and join flow via room code.
- Realtime multiplayer sync with Socket.IO.
- Full deal flow (4 cards each), with initial memory rule support (bottom two are revealed once to each player).
- Turn actions:
  - draw from deck,
  - take discard (swap-only path),
  - discard drawn card,
  - swap drawn card into hand.
- Card values:
  - red king = -1,
  - black king = 12,
  - joker = 0,
  - J/Q = 11,
  - A = 1.
- Ability triggers when discarding applicable cards from deck draw:
  - 7/8: peek own card,
  - 9/10: peek another player's card,
  - J/Q: blind swap two in-play cards,
  - black king: look at two in-play cards and optionally swap.
- Quick discard (reaction) support for:
  - matching your own card,
  - matching another player's card and giving one of yours on success,
  - failure penalties.
- Penalty cards increase hand size.
- Cambio call flow:
  - caller locks own cards,
  - other players cannot interact with locked cards,
  - round reveals when turn returns,
  - caller receives +10 risk penalty note if not an outright winner.

## Can this run in GitHub's native browser experience?

Short answer:

- **`github.dev` (repo editor only): No** — it cannot run long-lived Node servers or Socket.IO game sessions.
- **GitHub Codespaces (browser IDE + container): Yes** — this project is now configured for that flow.

This app needs a Node backend for realtime rooms; that backend cannot run on GitHub Pages and cannot run inside plain `github.dev`.

## Run locally

```bash
npm install
npm start
```

Then open <http://localhost:3000> in multiple browser tabs/windows.

## Run in GitHub Codespaces (browser)

1. Open the repo in **Code → Codespaces → Create codespace**.
2. Wait for setup (`npm install` runs automatically via `.devcontainer/devcontainer.json`).
3. Run:
   ```bash
   npm start
   ```
4. Open forwarded port **3000** in the browser when prompted.

## Tech

- Node.js
- Express
- Socket.IO
- Plain HTML/CSS/JS frontend

## Notes

This is a functional prototype focused on rules and realtime behavior over polished UX.
The UI intentionally exposes direct action buttons and prompt dialogs to accelerate testing all rules paths.
