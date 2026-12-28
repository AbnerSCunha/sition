import assert from 'node:assert';
import { exportBackup, eventsCsv, parseBackup, applyBackup } from './lib/backup.mjs';

const state = () => ({
  tank: { levelPercent: 62, capacityLiters: 5000 },
  soil: { limitPercent: 55 },
  pumps: { well: { on: true }, irrigation: { on: true } },
  zones: [
    { id: 'zona-1', label: 'Zona 1 — Horta', crop: 'Horta', flowLpm: 8, soilTargetPercent: 55, valveOn: true },
    { id: 'zona-2', label: 'Zona 2 — Frutíferas', crop: 'Frutíferas', flowLpm: 10, soilTargetPercent: 60, valveOn: false },
  ],
  schedules: [
    { id: 'sch-1', target: 'irrigation', zoneId: 'zona-1', time: '06:00', durationMin: 20, days: ['seg', 'qua'], enabled: true, skipIfSoilAbovePercent: 55 },
  ],
  events: [{ id: 'evt-1', at: '2026-12-28T00:00:00.000Z', type: 'ligou', message: 'Bomba "x"; ligada', source: 'site' }],
});

// Exportação: só configuração + eventos, sem estado de bomba/modo.
const b = exportBackup(state(), Date.parse('2026-12-28T12:00:00Z'));
assert.equal(b.app, 'sition');
assert.equal(b.version, 1);
assert.deepEqual(b.config.zones, [
  { id: 'zona-1', label: 'Zona 1 — Horta', crop: 'Horta', flowLpm: 8, soilTargetPercent: 55 },
  { id: 'zona-2', label: 'Zona 2 — Frutíferas', crop: 'Frutíferas', flowLpm: 10, soilTargetPercent: 60 },
]);
assert.equal(b.config.schedules[0].durationMin, 20);
assert.ok(!JSON.stringify(b).includes('valveOn'), 'backup não carrega válvula aberta');
assert.ok(!JSON.stringify(b).includes('"on"'), 'backup não carrega bomba ligada');

// CSV de eventos com escape.
const csv = eventsCsv(state().events);
assert.ok(csv.startsWith('id;at;type;message;source\n'));
assert.ok(csv.includes('"Bomba ""x""; ligada"'));

// Ida e volta válida.
const ok = parseBackup({ backup: b });
assert.ok(ok.config, ok.error);
assert.equal(ok.config.soil.limitPercent, 55);
const legado = JSON.parse(JSON.stringify(b));
legado.config.zones = legado.config.zones.map(({ id, label }) => ({ id, label }));
const okLegado = parseBackup(legado);
assert.equal(okLegado.config.zones[0].flowLpm, 9, 'backup antigo ganha vazão padrão');
const vazaoRuim = JSON.parse(JSON.stringify(b));
vazaoRuim.config.zones[0].flowLpm = 999;
assert.ok(parseBackup(vazaoRuim).error.includes('vazão'));

// Rejeições: arquivo errado, versão, zona fantasma, duração acima do teto,
// horário/dia inválidos, limites fora da faixa.
assert.ok(parseBackup({ app: 'outro' }).error);
assert.ok(parseBackup({ ...b, version: 99 }).error);
const clone = () => JSON.parse(JSON.stringify(b));
let bad = clone(); bad.config.schedules[0].zoneId = 'zona-9';
assert.ok(parseBackup(bad).error.includes('zona inexistente'));
bad = clone(); bad.config.schedules[0].durationMin = 600;
assert.ok(parseBackup(bad).error.includes('60'));
bad = clone(); bad.config.schedules[0].time = '25:00';
assert.ok(parseBackup(bad).error);
bad = clone(); bad.config.schedules[0].days = ['seg', 'xyz'];
assert.ok(parseBackup(bad).error);
bad = clone(); bad.config.zones.push({ id: 'zona-1', label: 'dup' });
assert.ok(parseBackup(bad).error.includes('duplicada'));
bad = clone(); bad.config.soil.limitPercent = 5;
assert.ok(parseBackup(bad).error);
bad = clone(); bad.config.tank.capacityLiters = 10;
assert.ok(parseBackup(bad).error);

// Aplicação: mantém válvula de zona que continua, zona nova nasce fechada,
// bombas/modo intocados; sem válvula aberta + irrigação ligada = sinalizar.
const s1 = state();
const r1 = applyBackup(s1, ok.config);
assert.equal(s1.zones[0].valveOn, true);
assert.equal(r1.irrigationWithoutValve, false);
assert.equal(s1.pumps.well.on, true);

const semZona1 = clone();
semZona1.config.zones = [{ id: 'zona-2', label: 'Zona 2 — Frutíferas' }];
semZona1.config.schedules = [];
const s2 = state();
const r2 = applyBackup(s2, parseBackup(semZona1).config);
assert.equal(s2.zones[0].valveOn, false);
assert.equal(r2.irrigationWithoutValve, true, 'chamador deve desligar a irrigação');

console.log('backup: todos os testes passaram');
