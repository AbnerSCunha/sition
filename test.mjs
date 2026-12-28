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
  // 0. Irrigação sem válvula aberta é bloqueada (correção do Codex)
  let r = await post('/api/pumps/irrigation', { on: true, source: 'teste' });
  assert.equal(r.status, 409, 'sem válvula aberta deveria bloquear');
  await post('/api/zones/zona-1', { on: true, source: 'teste' });

  // 1. Liga irrigação por 2 min (simulação acelerada: ~2s) e desliga sozinha
  r = await post('/api/pumps/irrigation', { on: true, durationMin: 2, source: 'teste' });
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

  // 4. Fechar a última válvula desliga a irrigação
  await post('/api/pumps/irrigation', { on: true, source: 'teste' });
  await post('/api/zones/zona-1', { on: false, source: 'teste' });
  assert.equal((await status()).pumps.irrigation.on, false, 'fechar válvula deveria desligar a bomba');

  // 5. Desligamento manual não é anulado pelo automático
  await post('/api/pumps/well', { on: true, source: 'teste' });
  await post('/api/pumps/well', { on: false, source: 'teste' });
  assert.equal((await status()).pumps.well.manualHold, true, 'manualHold deveria travar o automático');

  // 6. Fusão rodada 4: veto de solo em 2 profundidades + tarifa em blocos
  const ag = (await status()).agenda;
  assert.equal(ag.soil.layers.length, 2, 'duas profundidades de solo');
  assert.equal(ag.soil.veto, false, 'solo seco não veta');
  assert.equal(typeof ag.tariff.inside, 'boolean', 'tarifa em blocos avaliada');
  assert.ok(Array.isArray(ag.alerts), 'alertas de solo expostos');

  // 7. Alertas derivados do estado (nível/offline/tempo/fluxo/travas)
  const st = await status();
  assert.ok(Array.isArray(st.alerts), 'alertas do estado expostos');
  assert.ok(st.alerts.some((a) => a.id === 'manual-hold-well'), 'manualHold vira alerta info');

  // 8. Consumo estimado por bomba (tempo × potência, premissas provisórias)
  assert.ok(st.energy?.pumps?.well, 'energia do poço exposta');
  assert.equal(st.energy.pumps.well.powerKw, 1.1, 'poço 1,1 kW presumido (1 HP)');
  assert.equal(st.energy.pumps.irrigation.powerKw, null, 'irrigação sem potência inventada');
  assert.equal(st.energy.pumps.irrigation.kwhToday, null);
  assert.ok(st.energy.pumps.well.costTodayBrl.min <= st.energy.pumps.well.costTodayBrl.max, 'custo como faixa');
  assert.equal(st.energy.provisional, true, 'premissas declaradas provisórias');

  // 9. Modos: chuva suspende irrigação (poço livre), pausa bloqueia as duas
  await post('/api/zones/zona-1', { on: true, source: 'teste' });
  r = await post('/api/mode', { mode: 'chuva', durationHours: 24, source: 'teste' });
  assert.equal(r.status, 200);
  assert.equal((await status()).mode.mode, 'chuva');
  assert.equal((await status()).agenda.wouldIrrigate, false, 'agenda segura no modo chuva');
  assert.ok((await status()).alerts.some((a) => a.id === 'modo-chuva'), 'modo vira alerta info');
  r = await post('/api/pumps/irrigation', { on: true, source: 'teste' });
  assert.equal(r.status, 409, 'chuva bloqueia irrigação mesmo com válvula aberta');
  r = await post('/api/pumps/well', { on: true, source: 'teste' });
  assert.equal(r.status, 200, 'chuva não bloqueia o poço');
  r = await post('/api/mode', { mode: 'pausa', source: 'teste' });
  assert.equal(r.status, 200);
  assert.equal((await status()).pumps.well.on, false, 'pausa geral desliga o poço ligado');
  r = await post('/api/pumps/well', { on: true, source: 'teste' });
  assert.equal(r.status, 409, 'pausa geral bloqueia o poço');
  r = await post('/api/mode', { mode: 'turbo', source: 'teste' });
  assert.equal(r.status, 400, 'modo inválido é 400');
  r = await post('/api/mode', { mode: 'normal', source: 'teste' });
  assert.equal(r.status, 200);
  r = await post('/api/pumps/irrigation', { on: true, durationMin: 1, source: 'teste' });
  assert.equal(r.status, 200, 'voltando ao normal, irrigação liga de novo');
  await post('/api/pumps/irrigation', { on: false, source: 'teste' });

  console.log('✅ Todos os testes passaram');
} finally {
  server.kill();
}
