// Testes das regras de segurança — rode com `node test.mjs`
import { spawn } from 'node:child_process';
import assert from 'node:assert';

const PORT = 3399;
const base = `http://localhost:${PORT}`;
const server = spawn('node', ['server.mjs'], { env: { ...process.env, PORT }, stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (path, body) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
};
const status = async () => (await fetch(base + '/api/status')).json();

try {
  await sleep(600);
  // 1. Liga irrigação por 2 min (simulação acelerada: ~2s) e desliga sozinha
  let r = await post('/api/pumps/irrigation', { on: true, durationMin: 2, source: 'teste' });
  assert.equal(r.status, 200);
  assert.equal((await status()).pumps.irrigation.on, true);
  await sleep(2600);
  assert.equal((await status()).pumps.irrigation.on, false, 'temporizador deveria desligar');

  // 2. Programação pode ser criada
  r = await post('/api/schedules', { zoneId: 'zona-1', time: '05:00', durationMin: 10 });
  assert.equal(r.status, 201);

  // 3. Histórico registra origem
  const events = (await (await fetch(base + '/api/events')).json()).events;
  assert.ok(events.some((e) => e.source === 'teste'), 'evento com origem teste');
  assert.ok(events.some((e) => e.source === 'temporizador'), 'evento do temporizador');

  console.log('✅ Todos os testes passaram');
} finally {
  server.kill();
}
