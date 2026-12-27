# Krikbuzz Live — Architecture & Walkthrough Guide

## 1. System Architecture

```mermaid
flowchart LR
  subgraph Client["React + Vite + Tailwind Client"]
    UI["Broadcast Match Centre UI\nScoreboard · Feed · Predictions · Chat · Ask AI"]
    WSClient["useMatchSocket\n(backoff + seq dedup)"]
  end

  subgraph Server["Node.js + Express + ws Server"]
    API["REST API\n/api/health · /auth · /matches"]
    Hub["MatchWsHub\n/ws/match?id=&since="]
    Sim["MatchSimulator\n(always-live demo, 2.5s)"]
    Engine["Pure Cricket Engine\n(no Express/DB)"]
    Pred["PredictionService\n(lock + idempotent score)"]
    AI["AiService + Provider\n(timeout + guardrails)"]
    RL["SlidingWindowRateLimiter\n(5 msgs / 10s)"]
  end

  subgraph Data["Persistence & External"]
    DB[("MongoDB (Mongoose)\nusers · matches · balls\npredictions · chatmessages")]
    LLM["External LLM API\n(Gemini / OpenAI-compat)"]
  end

  UI -->|HTTPS / Bearer JWT| API
  WSClient <-->|Native WS| Hub
  API --> Pred
  API --> RL
  API --> AI
  Sim --> Engine
  Sim -->|saveBall + updateMatch| DB
  Sim -->|onBall sync| Hub
  Sim -->|onBall async| Pred
  Sim -.->|fire-and-forget| AI
  API --> DB
  Hub -->|replay since seq| DB
  Pred --> DB
  AI -.->|AbortController timeout| LLM
  AI -.->|persist commentary + broadcast| DB
  AI -.->|type: commentary| Hub
```

---

## 2. Data Model (MongoDB Collections & Indexes)

| Collection | Key Fields | Critical Indexes |
| --- | --- | --- |
| `users` | `email`, `name`, `passwordHash` (`select: false`), `role` (`fan` \| `admin`) | Unique `{ email: 1 }` |
| `matches` | `id` (`"demo"`), `cycle`, `innings`, `oversPerInnings`, `runs`, `wickets`, `extras`, `extrasBreakdown`, `legalBalls`, `overs`, `runRate`, `target`, `firstInnings`, `lastSeq`, `lastResult`, `pendingTransition`, `battingStats`, `bowlingStats` | Unique `{ id: 1 }` |
| `balls` | `matchId`, `seq`, `cycle`, `innings`, `over`, `ballInOver`, `overs`, `batter`, `bowler`, `batRuns`, `extraRuns`, `totalRuns`, `extraType`, `isLegal`, `isWicket`, `wicketType`, `event`, `overCompleted`, `inningsCompleted`, `matchCompleted`, `scoreSnapshot`, `commentary` | Unique `{ matchId: 1, seq: 1 }` |
| `predictions` | `matchId`, `cycle`, `innings`, `over`, `userId`, `userName`, `bucket` (`0-5` \| `6-10` \| `11+`), `scored`, `status`, `actualRuns`, `actualBucket`, `pointsAwarded`, `scoredAt` | Unique `{ matchId: 1, cycle: 1, innings: 1, over: 1, userId: 1 }` |
| `chatmessages` | `matchId`, `userId`, `userName`, `text`, `createdAt` | `{ matchId: 1, createdAt: -1 }` |

### Sequence Continuity Across Indefinite Loops
When a `demo` match ends (target chased, all out, or overs finished), the engine records `lastResult` and sets `pendingTransition: "newCycle"` so the winning delivery retains its final `scoreSnapshot`. On the next tick, `cycle` increments (`1 → 2 → ...`), teams swap, innings stats reset to `0/0`, and **`seq` continues monotonically (`N → N + 1`)** — never resetting. On restart, `MatchSimulator.init()` reconciles `lastSeq = max(match.lastSeq, latestBall.seq)`.

---

## 3. Core Subsystem Design

### Ball Simulator & Cricket Engine (`simulator.js`, `cricketEngine.js`)
- `cricketEngine.js` is a pure, Express-free and DB-free state machine that computes runs, wickets (capped at 10), extras (`wide`, `noball`, `bye`, `legbye`), legal-ball overs (`formatOvers`), run rate (`(runs * 6) / legalBalls`), batter/bowler stats, over completion, innings `1 -> 2` target chasing, and indefinite cycle rollover.
- Wides and no-balls never increment `legalBalls` and enforce a minimum 1-run penalty; byes and leg-byes count as legal balls without charging bowler runs.
- `MatchSimulator` drives match `demo` on a self-scheduling `setTimeout` (`2500ms` default), serializes concurrent `tick()` calls via a promise queue, and reconciles `lastSeq = max(match.lastSeq, latestBall.seq)` on startup.

### Predictions & Scoring (`predictionService.js`, `predictionEngine.js`)
- Valid buckets: `"0-5"`, `"6-10"`, `"11+"`. Scoring: `10` pts exact, `3` pts adjacent, `0` pts miss.
- **Server-Side Locking**: Rejects predictions (`409 OVER_LOCKED`) for completed innings, completed overs, or any over where at least one delivery exists — including wides/no-balls before `legalBalls` increments.
- **No Double Predictions / Double Scoring**: Enforced via unique compound index `{ matchId, cycle, innings, over, userId }`, in-flight over deduplication, and atomic `markScored({ _id, scored: false })`.

### Authentication & Role-Based Access (`auth.controller.js`, `auth.js`, `password.js`, `jwt.js`)
- Passwords hashed with `node:crypto` `scrypt` + 16-byte per-user random salt and verified with `timingSafeEqual`.
- Stateless RFC 7519 `HS256` JWTs (`signJwt` / `verifyJwt`); production startup fails fast if `JWT_SECRET` is missing.
- Public `POST /api/auth/signup` strictly forces `role: "fan"`. Admin accounts are seeded via `ADMIN_EMAIL` / `ADMIN_PASSWORD` env vars only, and `POST /api/matches/:id/simulate` enforces `authenticate` (`401`) + `requireRole('admin')` (`403`).

---

## 4. Key Walkthrough Answers

### A. How a Reconnecting Fan Gets Missed Balls (Zero Gaps, Zero Duplicates)
Implemented in `server/src/websocket/matchWsHub.js` and `client/src/hooks/useMatchSocket.js`:
1. Client tracks `lastSeqRef.current` for every `"type": "ball"` frame it processes.
2. On disconnect, client reconnects with exponential backoff + jitter (`500ms` base, `10s` cap) to `/ws/match?id=<id>&since=<lastSeq>`.
3. On the server, **before any `await`**, the session is registered inside `clientsByMatch` with `isReplaying: true`, `buffer: []`, and `lastSentSeq: sinceSeq`.
4. Any live ball emitted while the DB query `getBallsSince(matchId, sinceSeq)` is in flight is pushed into `session.buffer` instead of being sent out of order.
5. Once the DB snapshot returns:
   - Persisted balls are sorted ascending and sent via `sendBallToSession`, which strictly enforces `ball.seq > session.lastSentSeq` and updates `lastSentSeq`.
   - `session.buffer` is then sorted and drained in the same JS event-loop turn while enforcing the same `ball.seq > session.lastSentSeq` check.
   - Even if a ball appeared in **both** the DB snapshot and `session.buffer`, it is sent **exactly once**.
   - `session.isReplaying` is then flipped to `false`, switching smoothly to live fan-out.
6. Client also deduplicates `msg.seq <= lastSeqRef.current` defensively.

### B. How We Stop the AI From Inventing Stats
Implemented in `server/src/services/matchStats.js` and `server/src/services/aiService.js`:
1. **Authoritative DB Snapshot**: `ask.controller.js` fetches only persisted balls for the current match cycle (`getBallsForCycle`) and computes all batting, bowling, extras, boundary, over, and leader stats deterministically.
2. **Pre-LLM Refusal Gate**: Questions asking for attributes we do not persist (weather, ball speed/kmph, pitch report, DRS, crowd, umpire, toss, venue, personal info, career/historical stats, future win prediction) are immediately refused without calling the LLM.
3. **Strict Grounding Prompt**: When calling the LLM, the exact JSON facts snapshot is passed with `temperature: 0` and an instruction to answer exclusively from the JSON or reply `REFUSED`.
4. **Post-LLM Numeric Whitelist (`areNumbersGrounded`)**: Every numeric token in the LLM's response is extracted and checked against the set of numbers actually present in the facts snapshot. If the model invents even one ungrounded number (e.g., `999 runs` or `148 kmph`), the output is discarded and replaced with our deterministic DB-grounded answer (or refusal).
5. **Non-Blocking Commentary**: Ball commentary is triggered fire-and-forget *after* persistence and WebSocket ball broadcast, uses the same numeric-grounding check, and falls back to a factual 1-line template on timeout/failure.

### C. What Breaks First at 100,000 Fans (and How to Scale)
1. **First bottleneck — Single Node.js Event Loop / Socket Memory & Fan-out**: Holding 100,000 concurrent TLS + WebSocket connections on a single Express/`ws` process consumes gigabytes of memory and stalls CPU during broadcast serialization loops.
   - *Fix*: Run multiple stateless WS gateway nodes behind a Layer-4/7 load balancer using Redis pub/sub (or Kafka/NATS) as the backplane (`G1`), and serialize ball payloads once per shard/channel.
2. **Second bottleneck — In-Memory State (Rate Limiter & Replay DB Reads)**:
   - On reconnect storm (e.g., right after a wicket or brief ISP blip), 20,000 clients hitting MongoDB `getBallsSince` simultaneously saturates connection pools.
   - *Fix*: Cache the most recent `N` balls per match in a Redis sorted set (`ZRANGEBYSCORE` by `seq`) with MongoDB as cold source of truth; move the per-user sliding-window rate limiter to Redis (`INCR`/`ZSET`) so limits hold across all instances.
3. **Third bottleneck — Unbounded `balls` Collection & Chat Writes**:
   - The always-live `demo` match accumulates ~34k balls/day; `ask` already queries by `cycle` only (`getBallsForCycle`) instead of `since=0`. At massive scale, add TTL/archival for old cycles and queue fan chat writes asynchronously after moderation.

---

## 4. Key Trade-offs

| Decision | Trade-off | Rationale |
| --- | --- | --- |
| Built-in `node:crypto` `scrypt` + HS256 JWT | Slightly more code than external libs | Zero extra dependency surface, timing-safe comparison, native RFC 7519 JWT |
| Native `ws` over Socket.IO | Manual reconnect/backoff hook | Matches `/ws/match?id=&since=` contract verbatim with lower wire overhead |
| Repository abstraction (Mongo + Dev Memory fallback) | Extra adapter layer | Keeps production strictly MongoDB-backed while enabling instant offline unit/API tests |
| `cycle` scoping on `demo` match predictions & `/ask` | Extra field on balls/predictions | Prevents collisions and unbounded queries when `demo` loops indefinitely |
| Fire-and-forget commentary | Commentary arrives slightly after ball chip | Guarantees AI latency/outages never delay sub-second score updates |
| Synchronous rate-limit before AI moderation | `429` returned before checking abuse | Prevents spammers from burning LLM quota/cost |
