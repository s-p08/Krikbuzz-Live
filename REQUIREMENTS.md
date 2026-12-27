# Krikbuzz Live — Requirements Specification

> Source: **AccioJob India AI Open · Round 2 — Full Stack Developer (Build)**  
> Problem Statement: **Krikbuzz Live: a live cricket match centre with AI**  
> Submission Deadline: **Sun 27 Dec, 11:59 PM IST** (Solo, 5 days; live link must stay up until **31 Jan**)

---

## 1. Overview & Architecture Expected

Build **Krikbuzz Live**, a real-time cricket match centre that keeps fans engaged through a match with sub-second score updates, lossless catch-up on reconnect, AI commentary, over predictions, leaderboard, fan chat, and grounded match Q&A.

### Expected Architecture
- **Responsive Web Client**: Live scoreboard, ball-by-ball feed, predictions, leaderboard, fan chat, and "Ask the match".
- **HTTP API**: Auth, matches, balls replay, predictions, leaderboard, chat, ask, and admin simulation trigger.
- **WebSocket Hub**: Fans out every ball (and realtime updates such as chat/leaderboard) to every connected fan.
- **Ball Simulator**: Drives an **always-live demo match** with `id: "demo"`, emitting at least **1 ball every 3 seconds**, looping forever.
- **Persistent Storage**: MongoDB collections for users, matches, balls, predictions, and chat messages.
- **LLM Integration**: Grounded commentary, match Q&A, and chat moderation (e.g., Gemini, Groq, OpenRouter, Bedrock).

### Planned Tech Stack
- **Frontend**: React, Vite, Tailwind CSS
- **Backend**: Node.js, Express, MongoDB (Mongoose), native WebSockets (`ws`)
- **AI**: LLM provider (configurable via environment variables)

---

## 2. Mandatory Features (M1–M7)

> Mandatory items score only if they work on the deployed live link.

### M1 — Auth and Roles
- Users can sign up and log in using email/password credentials.
- Bearer token authentication (`Authorization: Bearer <token>`).
- Two server-enforced roles: `fan` (default on signup) and `admin`.
- Passwords must be securely hashed (never stored or returned in plaintext).
- Admin-only routes (e.g., `POST /api/matches/:id/simulate`) must enforce role checks on the server.

### M2 — Live Feed & Data Model
- Every delivery (ball) is persisted with a strictly increasing integer sequence number (`seq`) per match.
- Scoreboard accurately computes and displays:
  - **Runs** (total including extras)
  - **Wickets**
  - **Overs** (counted from **legal balls only** — wides and no-balls do not increment the legal ball count)
  - **Run rate** (runs divided by overs completed)
- All totals must be correct to the ball.
- An always-live demo match with `id: "demo"` runs continuously, producing **at least 1 ball every 3 seconds**, looping forever.

### M3 — Realtime & Reconnect Replay
- WebSocket hub fans out every ball to every connected client subscribed to that match **within 1 second**.
- Must handle **50 concurrent clients** on the live link with every ball delivered to every client within 1 second.
- A reconnecting client supplies its last received sequence number (`since=<seq>`) and receives **every missed ball, in order, before any new live balls**.
- No missed balls and no out-of-order replay.

### M4 — Predictions & Leaderboard
- Before each over begins, fans can predict the **runs bucket** for the next over.
- Valid buckets:
  - `"0-5"`
  - `"6-10"`
  - `"11+"`
- **Locking**: Predictions for an over are locked as soon as that over starts.
- **Uniqueness**: Strictly **one prediction per fan per over** (enforced at both application and database index levels; no double predictions).
- **Scoring**: Computed after the over completes (see [Section 5](#5-prediction-scoring-rules)).
- **Leaderboard**: Live leaderboard ranking fans by cumulative prediction score.

### M5 — Fan Chat
- Realtime chat scoped per match.
- Persistent storage of chat messages.
- **Rate limit**: **5 messages per 10 seconds** per user (or per user/match).
- **AI Moderation**: Checks outgoing messages for abuse and blocks abusive content with **HTTP `422`**.

### M6 — AI Features
- **(a) Ball Commentary**:
  - One line of AI commentary generated for every ball.
  - Strictly grounded in the ball's stored data only (no invented stats/facts).
  - **Non-blocking**: Commentary generation must **never block the live feed** or delay ball broadcast.
- **(b) "Ask the Match"**:
  - Answers natural-language fan questions such as `"who is the top scorer?"`.
  - Grounded strictly in stored match data.
  - **Guardrails**: Never invent a number; explicitly refuse questions that the stored data cannot answer.

### M7 — Product Quality
- Responsive mobile-first UI.
- Clear loading, empty, and error states across views.
- Keyboard navigation and screen-reader accessibility basics (semantic HTML, ARIA labels/live regions, focus states).

---

## 3. Bonus Features (Out of Scope for Current Phase)

> **Do NOT implement these yet.** Listed strictly for specification completeness.

- **G1**: Scale the WebSocket hub across 2 instances with Redis pub/sub.
- **G2**: AI innings summary with 3 highlights generated when an innings ends.

---

## 4. Exact API Contract

All endpoints are prefixed with `/api`. Request and response bodies use `application/json`.
Authenticated routes expect header: `Authorization: Bearer <token>`.

### 4.1 Health Check
- **`GET /api/health`**
  - Auth: Public
  - Response (`200 OK`):
    ```json
    { "status": "ok" }
    ```

### 4.2 Authentication
- **`POST /api/auth/signup`**
  - Auth: Public
  - Request Body:
    ```json
    { "email": "fan@example.com", "password": "secret", "name": "Fan Name" }
    ```
  - Response (`201 Created`):
    ```json
    {
      "token": "<jwt>",
      "user": { "id": "...", "email": "fan@example.com", "name": "Fan Name", "role": "fan" }
    }
    ```
  - Server always assigns role `"fan"` on public signup (ignores any client-supplied role).

- **`POST /api/auth/login`**
  - Auth: Public
  - Request Body:
    ```json
    { "email": "fan@example.com", "password": "secret" }
    ```
  - Response (`200 OK`):
    ```json
    {
      "token": "<jwt>",
      "user": { "id": "...", "email": "fan@example.com", "name": "Fan Name", "role": "fan" }
    }
    ```

### 4.3 Matches & Ball Replay
- **`GET /api/matches`**
  - Auth: Public
  - Returns list of matches (must include the always-live `"demo"` match).

- **`GET /api/matches/:id/balls?since=<seq>`**
  - Auth: Public
  - Query Param: `since` — integer sequence number (defaults to `0` if omitted).
  - Response (`200 OK`):
    ```json
    {
      "balls": [
        { "seq": 1, "...": "..." }
      ]
    }
    ```
  - Returns **every ball strictly after `seq`**, ordered ascending by `seq`.

### 4.4 Predictions & Leaderboard
- **`POST /api/matches/:id/predictions`**
  - Auth: Bearer token required (`fan` or `admin`).
  - Request Body:
    ```json
    { "innings": 1, "over": 5, "bucket": "6-10" }
    ```
  - Allowed `bucket` values: `"0-5"`, `"6-10"`, `"11+"`.
  - Enforces: over has not started (not locked), one prediction per fan per `(matchId, innings, over)`.

- **`GET /api/matches/:id/leaderboard`**
  - Auth: Public
  - Returns ranked leaderboard entries based on scored predictions for match `:id`.

### 4.5 Fan Chat
- **`POST /api/matches/:id/chat`**
  - Auth: Bearer token required (`fan` or `admin`).
  - Request Body:
    ```json
    { "text": "What a shot!" }
    ```
  - Enforces rate limit (**5 messages per 10 seconds**) and AI moderation (**HTTP `422`** if abusive).
  - Broadcasts accepted messages in realtime to match subscribers.

### 4.6 Ask the Match (AI Q&A)
- **`POST /api/matches/:id/ask`**
  - Auth: Public or Bearer (TBD during M6 implementation; verify whether automated tests call with or without Bearer token — safest to support both/allow authenticated and handle gracefully).
  - Request Body:
    ```json
    { "question": "who is the top scorer?" }
    ```
  - Response (`200 OK`):
    ```json
    { "answer": "..." }
    ```
  - Answer must be strictly derived from stored match data; refuse unanswerable questions without fabricating numbers.

### 4.7 Admin Simulation Control
- **`POST /api/matches/:id/simulate`**
  - Auth: Bearer token required — **Admin only** (`role === "admin"`).
  - Non-admin users must receive `403 Forbidden`; unauthenticated requests must receive `401 Unauthorized`.

---

## 5. WebSocket Contract

- **Endpoint**: `/ws/match?id=<id>&since=<seq>`
  - `id`: Match identifier (e.g., `demo`).
  - `since`: Last integer `seq` already seen by the client (optional; defaults to `0` or latest as appropriate on fresh join, and strictly replays all balls with `seq > since` when provided).
- **Ball Message Format** (JSON):
  ```json
  {
    "type": "ball",
    "seq": 42,
    "...": "delivery fields, runs, extras, wicket, updated score snapshot, commentary"
  }
  ```
  - Every ball message **must** include `"type": "ball"` and a strictly increasing integer `"seq"`.
- **Ordering & Replay Guarantee**:
  - On connect with `since=<seq>`, send all persisted balls with `ball.seq > since` in ascending order **before** emitting any new live ball messages.
  - Buffer/deduplicate any live ball emitted while replay is in progress so no ball is lost or duplicated.
- **Latency Target**:
  - Fan out every new live ball to all connected clients for the match within **1 second** (verified at **50 concurrent clients**).
- **Additional Realtime Events** (for chat / commentary updates / leaderboard — distinct `type` values so ball consumers are unaffected):
  - Commentary may arrive asynchronously on a separate message type (e.g., `"type": "commentary"`) so commentary generation never blocks `"type": "ball"`.
  - Chat messages (e.g., `"type": "chat"`).
  - Leaderboard / score updates as needed.

---

## 6. Prediction Scoring Rules

For each over in an innings, total actual runs scored in that over are mapped to one of three ordered buckets:

| Bucket | Actual Runs in Over |
| --- | --- |
| `"0-5"` | 0 to 5 runs |
| `"6-10"` | 6 to 10 runs |
| `"11+"` | 11 or more runs |

### Points Awarded (after over completes)

| Prediction vs. Actual Bucket | Points |
| --- | --- |
| Exact match (right bucket) | **10** |
| Adjacent bucket (the next one, distance = 1) | **3** |
| Non-adjacent bucket (distance = 2, e.g. `"0-5"` vs `"11+"`) | **0** |

Explicit scoring matrix:

| Predicted \ Actual | `"0-5"` | `"6-10"` | `"11+"` |
| --- | --- | --- | --- |
| **`"0-5"`** | 10 | 3 | 0 |
| **`"6-10"`** | 3 | 10 | 3 |
| **`"11+"`** | 0 | 3 | 10 |

- **Locking Rule**: Predictions are accepted only **before** the target over starts. Once the first ball of that over is bowled, submissions are rejected.
- **Uniqueness Rule**: Maximum **1 prediction per fan per `(matchId, innings, over)`**.

---

## 7. Error Status Codes & Centralized Error Shape

### Error Response Format
```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable description"
  }
}
```
*(In `development`, optional debugging metadata may be included in server logs; stack traces and secrets must never be leaked in responses.)*

### HTTP Status Codes

| Status | Meaning | Source | Typical Triggers |
| --- | --- | --- | --- |
| `400` | Bad Request | REST convention | Invalid/malformed JSON, missing required fields, invalid `bucket`, invalid `since` query param, invalid ObjectId |
| `401` | Unauthorized | REST convention (M1) | Missing/invalid/expired Bearer token, invalid login email or password |
| `403` | Forbidden | REST convention (M1) | Authenticated `fan` attempting admin-only `POST /api/matches/:id/simulate` |
| `404` | Not Found | REST convention | Unknown API route or non-existent match `:id` |
| `409` | Conflict | REST convention (M4) | Duplicate email on signup, duplicate prediction for same fan/over, prediction submitted after over started/locked |
| `422` | Unprocessable Entity | **Explicitly mandated (M5)** | AI moderation blocks abusive chat message |
| `429` | Too Many Requests | REST convention (M5) | Fan chat rate limit exceeded (> 5 messages per 10 seconds) |
| `500` | Internal Server Error | REST convention | Unhandled server exception |
| `503` | Service Unavailable | REST convention | Database unavailable (reported cleanly without crashing silently) |

---

## 8. Evaluation Checklist

| Area | What Evaluators Look For | Points |
| --- | --- | --- |
| **Auth and roles** | Secure auth, roles enforced on the server | 10 |
| **Live feed and data model** | Sequenced balls, replay, correct scorecard | 12 |
| **Realtime** | Test: 50 clients on live link, every ball to every client within 1 s; reconnect replay | 20 |
| **Predictions and leaderboard** | Locking, scoring, no double predictions | 15 |
| **Fan chat** | Realtime, rate limit, AI moderation | 10 |
| **AI features** | Grounded commentary, answers, guardrails | 18 |
| **Engineering** | Contract tests, unit tests, docs, commits, UX | 15 |
| **Total (Mandatory)** | | **100** |
| **Bonus** | Any bonus feature (G1/G2), working live | **+30** |

### Scoring & Submission Notes
- Final score weight: **50% project + 50% walkthrough** (20-minute AI walkthrough of your code).
- **Walkthrough topics to be ready for**:
  1. How a reconnecting fan gets missed balls (without losing or duplicating live balls).
  2. How you stop the AI from inventing stats.
  3. What breaks first at 100,000 fans (and how to scale it).
- **Pre-submission checklist** (from portal):
  - Public GitHub repository created after **21 Dec, 12 AM**.
  - No secrets in the repo or its git history.
  - Live link works in an incognito window and stays up until **31 Jan**.
  - `README.md` with setup, env example, test logins, feature status, and AI usage log.
  - `ARCHITECTURE.md` with diagram, data model, and trade-offs.
