// Testes unitários dos alertas derivados — rode com `node test-alertas.mjs`
import assert from 'node:assert';
import { deriveAlerts } from './lib/alertas.mjs';

const base = () => ({
  device: { online: true, rssiDbm: -58 },
  tank: { levelPercent: 62, highFloat: false, lowFloat: false },
  flow: { litersPerMinute: 0 },
  pumps: {
    well: { label: 'Bomba do poço', on: false, runtimeSec: 0, maxRuntimeMin: 120, manualHold: false, lockout: false },
    irrigation: { label: 'Bomba de irrigação', on: false, runtimeSec: 0, maxRuntimeMin: 60, manualHold: false, lockout: false },
  },
});
const ids = (s) => deriveAlerts(s).map(a => a.id);

assert.deepEqual(ids(base()), [], 'estado saudável sem alertas');

let s = base(); s.device.online = false;
assert.deepEqual(ids(s), ['esp32-offline']);
s = base(); s.device.rssiDbm = -82;
assert.deepEqual(ids(s), ['sinal-fraco']);

s = base(); s.tank.levelPercent = 10;
assert.ok(ids(s).includes('nivel-critico'));
s = base(); s.tank.levelPercent = 30;
assert.deepEqual(ids(s), ['nivel-baixo']);
s = base(); s.tank.levelPercent = 30; s.pumps.well.manualHold = true;
assert.ok(deriveAlerts(s).find(a => a.id === 'nivel-baixo').action.includes('travado'));
s = base(); s.tank.levelPercent = NaN;
assert.ok(ids(s).includes('nivel-invalido'));

s = base(); s.tank.levelPercent = 97; s.tank.highFloat = true; s.pumps.well.on = true;
assert.equal(ids(s)[0], 'boia-alta-com-poco-ligado', 'crítico vem primeiro');
s = base(); s.tank.lowFloat = true; s.pumps.irrigation.on = true;
assert.ok(ids(s).includes('boia-baixa-com-irrigacao'));

s = base(); s.pumps.well.on = true; s.pumps.well.runtimeSec = 100 * 60;
assert.ok(ids(s).includes('tempo-longo-well'));
s = base(); s.pumps.well.on = true; s.pumps.well.runtimeSec = 121 * 60;
assert.ok(ids(s).includes('tempo-maximo-well'));
s = base(); s.pumps.irrigation.lockout = true;
assert.deepEqual(ids(s), ['lockout-irrigation']);

s = base(); s.flow.litersPerMinute = 12;
assert.deepEqual(ids(s), ['fluxo-sem-bomba']);
s = base(); s.pumps.irrigation.on = true; s.pumps.irrigation.runtimeSec = 180;
assert.ok(ids(s).includes('irrigacao-sem-fluxo'));
s = base(); s.pumps.irrigation.on = true; s.pumps.irrigation.runtimeSec = 30;
assert.ok(!ids(s).includes('irrigacao-sem-fluxo'), 'sem falso alarme na partida');

console.log('✅ Alertas: todos os testes passaram');
