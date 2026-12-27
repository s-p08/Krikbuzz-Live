// Post-deployment smoke verifier for live HTTPS + WSS endpoints.
// Usage: node server/scripts/verify-deployed.mjs <BACKEND_HTTPS_URL> [FRONTEND_HTTPS_URL]

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { WebSocket } = require('ws');

const backendUrl = (process.argv[2] ?? '').replace(/\/+$/, '');
const frontendUrl = (process.argv[3] ?? '').replace(/\/+$/, '');

if (!backendUrl) {
  console.error(
    'Usage: node server/scripts/verify-deployed.mjs <BACKEND_HTTPS_URL> [FRONTEND_HTTPS_URL]'
  );
  process.exit(1);
}

console.log(`1. Checking health: ${backendUrl}/api/health`);
const healthRes = await fetch(`${backendUrl}/api/health`);
assert.equal(healthRes.status, 200);
assert.deepEqual(await healthRes.json(), { status: 'ok' });

console.log('2. Checking matches & demo simulator state...');
const matchesRes = await fetch(`${backendUrl}/api/matches`);
assert.equal(matchesRes.status, 200);
const matchesData = await matchesRes.json();
const demo = matchesData.matches.find((m) => m.id === 'demo');
assert.ok(demo, 'demo match must exist on deployed backend');
console.log(`   Demo match live: ${demo.battingTeam} ${demo.runs}/${demo.wickets} (${demo.overs}), lastSeq=${demo.lastSeq}`);

const wsUrl = `${backendUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:')}/ws/match?id=demo&since=${demo.lastSeq}`;
console.log(`3. Checking WSS live stream (waiting up to 10s for new live balls > #${demo.lastSeq}): ${wsUrl}`);
const balls = [];
await new Promise((resolve, reject) => {
  const ws = new WebSocket(wsUrl);
  const timer = setTimeout(() => {
    ws.close();
    reject(new Error(`Timed out waiting for new live balls after #${demo.lastSeq} (received ${balls.length})`));
  }, 10000);

  ws.on('error', (err) => {
    clearTimeout(timer);
    reject(err);
  });

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.type === 'ball') {
      balls.push(msg);
      if (balls.length >= 2) {
        clearTimeout(timer);
        ws.close();
        resolve();
      }
    }
  });
});
console.log(`   Received ${balls.length} balls over WSS (latest seq: #${balls[balls.length - 1].seq})`);

console.log('4. Checking Ask the Match...');
const askRes = await fetch(`${backendUrl}/api/matches/demo/ask`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ question: 'who is the top scorer?' }),
});
assert.equal(askRes.status, 200);
const askData = await askRes.json();
assert.ok(typeof askData.answer === 'string' && askData.answer.length > 0);
console.log(`   Answer: ${askData.answer}`);

if (frontendUrl) {
  console.log(`5. Checking deployed frontend: ${frontendUrl}`);
  const feRes = await fetch(frontendUrl);
  assert.equal(feRes.status, 200);
  const html = await feRes.text();
  assert.ok(html.includes('Krikbuzz Live'));

  const corsCheck = await fetch(`${backendUrl}/api/health`, {
    headers: { Origin: frontendUrl },
  });
  const allowedOrigin = corsCheck.headers.get('access-control-allow-origin');
  assert.equal(
    allowedOrigin,
    frontendUrl,
    `Expected Access-Control-Allow-Origin=${frontendUrl}, got ${allowedOrigin}`
  );
  console.log(`   CORS verified for ${frontendUrl}`);
}

console.log('DEPLOYED_VERIFICATION_PASSED');
