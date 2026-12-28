import assert from 'node:assert';
import { seedWeeklyWater, recordWater, weeklyReport, weeklyCsv, dateKeyBahia, shiftDateKey } from './lib/relatorio.mjs';

const zones = [
  { id: 'zona-1', label: 'Zona 1 — Horta', crop: 'Horta', flowLpm: 8, valveOn: true },
  { id: 'zona-2', label: 'Zona 2, Frutíferas', crop: 'Frutíferas', flowLpm: 10, valveOn: false },
];
const schedules = [
  { id: 'sch-1', zoneId: 'zona-1', durationMin: 20, days: ['seg', 'qua', 'sex'], enabled: true },
  { id: 'sch-2', zoneId: 'zona-2', durationMin: 30, days: ['ter', 'qui', 'sab'], enabled: true },
  { id: 'sch-3', zoneId: 'zona-1', durationMin: 99, days: ['seg'], enabled: false },
];
// Segunda 2026-12-28 11:30 na Bahia (14:30 UTC).
const now = Date.parse('2026-12-28T14:30:00Z');
assert.equal(dateKeyBahia(now), '2026-12-28');
assert.equal(shiftDateKey('2026-12-28', -6), '2026-12-22');

// Semente: 6 dias anteriores pelas programações; hoje zerado; desabilitada fora.
// zona-1 regou qua 23 e sex 25 (40 min × 8 = 320 L); zona-2 ter 22, qui 24,
// sáb 26 (90 min × 10 = 900 L).
const week = seedWeeklyWater(zones, schedules, now);
let report = weeklyReport(week, zones, schedules, now);
assert.equal(report.from, '2026-12-22');
assert.equal(report.to, '2026-12-28');
assert.equal(report.days.length, 7);
assert.equal(report.days.at(-1).liters, 0);
const z1 = report.zones.find((z) => z.id === 'zona-1');
const z2 = report.zones.find((z) => z.id === 'zona-2');
assert.deepEqual([z1.minutes, z1.liters], [40, 320]);
assert.deepEqual([z2.minutes, z2.liters], [90, 900]);
assert.equal(report.totals.liters, 1220);
assert.equal(z1.sharePercent + z2.sharePercent, 100);
// Planejado próximos 7 dias (29/12–04/01): zona-1 qua/sex/seg 60 min=480 L;
// zona-2 ter/qui/sáb 90 min=900 L.
assert.deepEqual([z1.plannedNext7Min, z1.plannedNext7Liters], [60, 480]);
assert.deepEqual([z2.plannedNext7Min, z2.plannedNext7Liters], [90, 900]);
assert.equal(report.totals.plannedNext7Liters, 1380);

// Registro ao vivo: só zona aberta com bomba ligada conta.
recordWater(week, zones, true, 10, now);
recordWater(week, zones, false, 10, now);
report = weeklyReport(week, zones, schedules, now);
assert.equal(report.zones.find((z) => z.id === 'zona-1').liters, 400);
assert.equal(report.zones.find((z) => z.id === 'zona-2').liters, 900);

// Janela desliza: 8 dias depois, a semana antiga sai; zona excluída que
// regou continua no relatório marcada como removida.
const later = now + 8 * 24 * 3600 * 1000;
recordWater(week, zones, true, 5, later);
report = weeklyReport(week, [zones[0]], schedules, later);
assert.equal(report.from, '2026-12-30');
assert.equal(report.zones.find((z) => z.id === 'zona-1').liters, 40);
assert.equal(report.zones.some((z) => z.id === 'zona-2'), false);

// Zona excluída com rega na janela aparece com removed:true.
const week2 = seedWeeklyWater(zones, schedules, now);
report = weeklyReport(week2, [zones[0]], schedules, now);
const removed = report.zones.find((z) => z.id === 'zona-2');
assert.equal(removed.removed, true);
assert.equal(removed.liters, 900);

// CSV: cabeçalho, uma linha por dia×zona, vírgula no nome entre aspas.
const csv = weeklyCsv(weeklyReport(seedWeeklyWater(zones, schedules, now), zones, schedules, now));
const lines = csv.trim().split('\n');
assert.equal(lines[0], 'data,zona_id,zona,minutos,litros_estimados');
assert.equal(lines.length, 1 + 5);
assert.ok(lines.some((l) => l.includes('"Zona 2, Frutíferas"')));
assert.ok(lines.some((l) => l.startsWith('2026-12-23,zona-1,')));

console.log('test-relatorio: OK');
