// Testes do simulador de cenários (seca, sensor travado, queda de energia).
import assert from 'node:assert';
import {
  freshScenario, applyScenario, scenarioSummary, scenarioPumpBlock, scenarioTick,
} from './lib/cenarios.mjs';
import { deriveAlerts } from './lib/alertas.mjs';

const NOW = Date.parse('2026-12-28T12:40:00-03:00');
const freshState = () => ({
  device: { id: 'esp32-central-01', online: true, rssiDbm: -58 },
  tank: { levelPercent: 62, capacityLiters: 5000, highFloat: false, lowFloat: false, sensorStatus: 'ok' },
  soil: { moisturePercent: 38, limitPercent: 55, layers: [{ depthCm: 15, percent: 38 }, { depthCm: 40, percent: 44 }] },
  flow: { litersPerMinute: 0, totalLitersToday: 0 },
  pumps: {
    well: { label: 'Bomba do poço artesiano', on: false, mode: 'auto', runtimeSec: 0, maxRuntimeMin: 120, remainingMin: null, manualHold: false, lockout: false },
    irrigation: { label: 'Bomba de irrigação', on: false, mode: 'auto', runtimeSec: 0, maxRuntimeMin: 60, remainingMin: null, manualHold: false, lockout: false },
  },
  zones: [{ id: 'zona-1', label: 'Zona 1 — Horta', valveOn: true }],
  operationMode: { mode: 'normal', until: null, setAt: null, source: null },
  scenarioState: freshScenario(),
});

// Cenário inválido é recusado sem mexer no estado.
{
  const s = freshState();
  const r = applyScenario(s, { scenario: 'enchente' }, NOW);
  assert.equal(r.status, 400);
  assert.equal(s.tank.levelPercent, 62);
  assert.equal(scenarioSummary(s.scenarioState).active, false);
}

// Seca: nível baixo + solo seco, sem bloqueio de bomba (poço automático
// pode encher) e solo secando mais rápido no tick.
{
  const s = freshState();
  s.pumps.irrigation.on = true;
  const r = applyScenario(s, { scenario: 'seca', source: 'teste' }, NOW);
  assert.equal(r.ok, true);
  assert.equal(s.tank.levelPercent, 24);
  assert.deepEqual(s.soil.layers.map((l) => l.percent), [16, 20]);
  assert.equal(s.pumps.irrigation.on, false, 'ativar cenário desliga as saídas');
  assert.equal(scenarioPumpBlock(s), null);
  assert.equal(scenarioTick(s).soilDryFactor, 5);
  assert.ok(deriveAlerts(s).some((a) => a.id === 'cenario-seca'));
  // Encerrar restaura nível/solo, mas não religa bomba nem reabre válvula.
  applyScenario(s, { scenario: 'normal' }, NOW + 1000);
  assert.equal(s.tank.levelPercent, 62);
  assert.deepEqual(s.soil.layers.map((l) => l.percent), [38, 44]);
  assert.equal(s.pumps.well.on, false);
  assert.equal(s.pumps.irrigation.on, false);
}

// Sensor travado: leitura congelada/inválida bloqueia as duas bombas,
// gera alerta crítico e congela o nível no tick.
{
  const s = freshState();
  applyScenario(s, { scenario: 'sensor-travado' }, NOW);
  assert.equal(s.tank.sensorStatus, 'travado');
  assert.match(scenarioPumpBlock(s), /sensor de nível travado/);
  assert.equal(scenarioTick(s).freezeLevel, true);
  const alerts = deriveAlerts(s);
  assert.ok(alerts.some((a) => a.id === 'sensor-nivel-travado' && a.severity === 'critico'));
  applyScenario(s, { scenario: 'normal' }, NOW + 1000);
  assert.equal(s.tank.sensorStatus, 'ok');
  assert.equal(scenarioPumpBlock(s), null);
}

// Queda de energia: central offline, válvulas fecham, bomba bloqueada;
// encerrar volta online sem religar nada.
{
  const s = freshState();
  s.pumps.well.on = true;
  applyScenario(s, { scenario: 'queda-energia' }, NOW);
  assert.equal(s.device.online, false);
  assert.equal(s.pumps.well.on, false);
  assert.equal(s.zones[0].valveOn, false, 'válvula desenergizada fecha');
  assert.match(scenarioPumpBlock(s), /central offline/);
  assert.equal(scenarioTick(s).powerOutage, true);
  assert.ok(deriveAlerts(s).some((a) => a.id === 'esp32-offline'));
  applyScenario(s, { scenario: 'normal' }, NOW + 1000);
  assert.equal(s.device.online, true);
  assert.equal(s.pumps.well.on, false, 'energia de volta não religa bomba sozinha');
  assert.equal(s.zones[0].valveOn, false, 'válvula não reabre sozinha');
}

// Trocar de cenário sem encerrar mantém o snapshot original; travas
// manuais anteriores são restauradas ao encerrar.
{
  const s = freshState();
  s.tank.levelPercent = 70;
  s.pumps.well.manualHold = true;
  applyScenario(s, { scenario: 'seca' }, NOW);
  applyScenario(s, { scenario: 'queda-energia' }, NOW + 1000);
  applyScenario(s, { scenario: 'normal' }, NOW + 2000);
  assert.equal(s.tank.levelPercent, 70, 'snapshot é o de antes do 1º cenário');
  assert.equal(s.pumps.well.manualHold, true);
  assert.equal(scenarioSummary(s.scenarioState).scenario, 'normal');
  assert.equal(scenarioSummary(s.scenarioState).catalog.length, 4);
}

console.log('test-cenarios: ok');
