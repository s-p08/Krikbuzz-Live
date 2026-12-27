# Krikbuzz Live

Real-time cricket match centre with AI commentary, over predictions, live leaderboard, moderated fan chat, and grounded match Q&A — built for the **AccioJob India AI Open · Round 2 (Full Stack Developer — Build)**.

See [REQUIREMENTS.md](REQUIREMENTS.md) for the full contract and [ARCHITECTURE.md](ARCHITECTURE.md) for the system diagram, data model, trade-offs, and walkthrough guide.

---

## Feature Status

| Requirement | Status | Notes |
|---|---|---|
| **M1** Auth & roles (`fan`, `admin`) | Implemented | `scrypt` salted password hashing, HS256 JWT, server-side RBAC; public signup always forces `role: "fan"` |
| **M2** Live feed & scorecard | Implemented | Always-live `demo` match (2.5s cadence), strictly increasing `seq`, legal-ball overs, extras & run rate, indefinite cycle looping |
| **M3** Realtime WS & reconnect replay | Implemented | Native WebSocket (`ws`) at `/ws/match?id=<id>&since=<seq>`, async replay buffering & dedup, 50-client test < 1s, auto-reconnect backoff |
| **M4** Predictions & leaderboard | Implemented | Exact buckets `0-5`, `6-10`, `11+`; locking on first ball (incl. wide/no-ball); unique index; 10/3/0 idempotent scoring; live WS leaderboard |
| **M5** Fan chat | Implemented | Persistent chat, 5 msgs / 10s per-user sliding-window limit (`429`), AI moderation + fallback (`422`), live WS broadcast |
| **M6** Grounded AI features | Implemented | Non-blocking async 1-line ball commentary + Ask the Match with refusal guardrails & post-LLM numeric whitelist |
| **M7** Product quality | Implemented | Dark-navy responsive broadcast UI, loading/empty/error/reconnecting/offline states, mobile section tabs, keyboard focus & ARIA labels |
| **G1** Redis pub/sub WS scaling | Not started | Bonus — intentionally deferred |
| **G2** AI innings summary | Not started | Bonus — intentionally deferred |

---

## Tech Stack

- **Frontend**: React 18, Vite 6, Tailwind CSS v4
- **Backend**: Node.js (ESM), Express 4, native WebSockets (`ws`), Mongoose 8
- **Database**: MongoDB (with an explicit development-only in-memory fallback when `MONGODB_REQUIRED=false` and local `mongod` is unavailable)
- **AI Provider Abstraction**: Native `fetch` + `AbortController` timeouts supporting `gemini`, OpenAI-compatible (`openai`, `groq`, `openrouter`), or `disabled` (grounded fallback)
- **Tests**: Node built-in `node:test` + `node:assert/strict`

---

## Local Setup

### 1. Install Dependencies

```bash
npm run install:all
```

### 2. Configure Environment Variables

Copy the example files (never commit real secrets or `.env` files):

**Server:** `server/.env.example` → `server/.env`

```env
NODE_ENV=development
PORT=5000

MONGODB_URI=mongodb://127.0.0.1:27017/krikbuzz_live
MONGODB_REQUIRED=true

CORS_ORIGIN=http://localhost:5173

JWT_SECRET=replace-with-a-strong-random-secret
JWT_EXPIRES_IN=7d

# Optional seeded admin account (never granted via public signup)
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=change-me-strong-password
ADMIN_NAME=Match Admin

# AI Provider: gemini | openai | groq | openrouter | disabled
LLM_PROVIDER=gemini
LLM_API_KEY=
LLM_MODEL=
LLM_BASE_URL=
LLM_TIMEOUT_MS=8000

# Always-live demo simulator (must emit >= 1 ball every 3000ms)
SIMULATOR_ENABLED=true
SIMULATOR_INTERVAL_MS=2500
DEMO_OVERS_PER_INNINGS=5
```

**Client:** `client/.env.example` → `client/.env`

```env
# Leave empty in local dev to use Vite proxy (/api and /ws -> localhost:5000)
VITE_API_BASE_URL=
VITE_WS_BASE_URL=
```

> **Production:** Always set `NODE_ENV=production`, `MONGODB_REQUIRED=true`, a strong `JWT_SECRET` (startup fails fast if missing), your deployed frontend URL in `CORS_ORIGIN`, and `VITE_API_BASE_URL` / `VITE_WS_BASE_URL` pointing at your backend host. `client/vercel.json` is included for SPA route rewrites (`/login`, `/signup`, `/admin`).

---

## Deployment Guide

### 1. Database (MongoDB Atlas)

1. Create a free-tier cluster on MongoDB Atlas and copy the connection string.
2. Set `MONGODB_URI` and `MONGODB_REQUIRED=true` on the backend host.

### 2. Backend (Render / Railway / Fly.io)

- **Root Directory**: `server`
- **Build Command**: `npm install`
- **Start Command**: `npm start`

**Required Environment Variables:**

```env
NODE_ENV=production
PORT=5000
MONGODB_URI=<your-mongodb-atlas-uri>
MONGODB_REQUIRED=true
CORS_ORIGIN=https://<your-vercel-app>.vercel.app
JWT_SECRET=<strong-random-32+-char-secret>
ADMIN_EMAIL=<your-admin-email>
ADMIN_PASSWORD=<your-admin-password>
ADMIN_NAME=Match Admin
LLM_PROVIDER=gemini
LLM_API_KEY=<your-llm-api-key>
SIMULATOR_ENABLED=true
SIMULATOR_INTERVAL_MS=2500
```

### 3. Frontend (Vercel)

- **Root Directory**: `client`
- **Framework Preset**: Vite
- **Build Command**: `npm run build`
- **Output Directory**: `dist`

**Environment Variables:**

```env
VITE_API_BASE_URL=https://<your-backend-host>
VITE_WS_BASE_URL=wss://<your-backend-host>
```

`client/vercel.json` is pre-configured to rewrite `/login`, `/signup`, and `/admin` to `index.html`.

---

## Run Locally

**Terminal 1 — Backend API + WebSocket + Demo Simulator**

```bash
npm run dev:server
```

Backend: `http://localhost:5000`

**Terminal 2 — Frontend React Client**

```bash
npm run dev:client
```

Frontend: `http://localhost:5173`

---

## Test & Build

Run all server unit, WebSocket, authentication, prediction, chat, and AI tests:

```bash
npm test
```

Build the frontend production bundle:

```bash
npm run build
```

---

## Test Logins

No default passwords are hardcoded in source code.

- **Fan account**: Sign up directly at `/signup` or via `POST /api/auth/signup`. New accounts always receive `role: "fan"`.
- **Admin account**: Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `server/.env` before starting the backend. The server seeds the admin account once on startup if it does not exist.

---

## Required API & WebSocket Contract

| Method / Protocol | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | Public | Returns `{ "status": "ok" }` |
| `POST` | `/api/auth/signup` | Public | `{ email, password, name }` → `201 { token, user }` (role always `fan`) |
| `POST` | `/api/auth/login` | Public | `{ email, password }` → `200 { token, user }` |
| `GET` | `/api/matches` | Public | Lists matches including always-live `demo` |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls: [...] }` strictly after `seq`, ascending |
| `WS` | `/ws/match?id=<id>&since=<seq>` | Public | Streams `{ type: "ball", seq, ... }` + async `commentary`, `chat`, `leaderboard` |
| `POST` | `/api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`); `409` if locked or duplicate |
| `GET` | `/api/matches/:id/leaderboard` | Public | Ranked fan scores (`10` exact, `3` adjacent, `0` miss) |
| `GET` | `/api/matches/:id/chat` | Public | Recent persisted chat messages |
| `POST` | `/api/matches/:id/chat` | Bearer | `{ text }`; `429` (>5 msgs/10s), `422` (abusive/moderated) |
| `POST` | `/api/matches/:id/ask` | Public | `{ question }` → `{ answer }` (grounded strictly in stored data) |
| `POST` | `/api/matches/:id/simulate` | Admin | Advances `demo` match by `count` (1–30, default 1) |

---

## AI Usage Log

- **Project Scaffolding & Implementation**: Built iteratively with AI coding assistance (requirements extraction from problem statement, modular Node/Express/Mongoose/ws backend, pure testable cricket & prediction engines, anti-hallucination guardrails, React + Vite + Tailwind broadcast UI, automated tests, and strict evaluator audit).
- **Runtime AI Integration**: All live LLM calls are isolated in `server/src/services/aiProvider.js`, `server/src/services/aiService.js`, and `server/src/services/moderationService.js` with timeouts, non-blocking execution, fallback safety filtering, pre-LLM refusal checks, and post-LLM numeric verification.
