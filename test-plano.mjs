import assert from 'node:assert/strict';
import { plan48h } from './lib/plano.mjs';
import { freshTariff } from './lib/tarifa.mjs';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
// Terça 2026-12-29 10h29 em America/Bahia (13h29 UTC).
const now = Date.parse('2026-12-29T13:29:00Z');
const zones = [
  { id: 'zona-1', label: 'Zona 1 — Horta', flowLpm: 8 },
  { id: 'zona-2', label: 'Zona 2 — Frutíferas', flowLpm: 10 },
];
const schedules = [
  { id: 'sch-1', zoneId: 'zona-1', time: '06:00', durationMin: 20, days: ['seg', 'qua', 'sex'], enabled: true },
  { id: 'sch-2', zoneId: 'zona-2', time: '17:30', durationMin: 30, days: ['ter', 'qui', 'sab'], enabled: true },
  { id: 'sch-3', zoneId: 'zona-1', time: '22:00', durationMin: 10, days: ['ter'], enabled: false },
];

// Sem vetos: terça 17h30 (fora da janela provisória) e quarta 06h00.
let plan = plan48h({ schedules, zones, tariff: freshTariff(), now });
ok(plan.items.length === 2, 'duas regas em 48h, desabilitada fora');
ok(plan.items[0].zoneId === 'zona-2' && plan.items[0].at === '2026-12-29T20:30:00.000Z', 'terça 17h30 Bahia = 20h30 UTC');
ok(plan.items[0].status === 'fora-da-janela' && plan.items[0].estimatedLiters === 300, '17h30 fora da janela, 30min×10L');
ok(plan.items[1].zoneId === 'zona-1' && plan.items[1].estimatedLiters === 160, 'quarta 06h horta 20min×8L');
ok(plan.summary.total === 2 && plan.summary.estimatedLiters === 460, 'resumo soma litros previstos');

// Veto de solo segura as duas; litros previstos zeram.
plan = plan48h({ schedules, zones, tariff: freshTariff(), blockers: { soilVeto: true }, now });
ok(plan.items.every((i) => i.status === 'segurada'), 'solo úmido segura tudo');
ok(plan.summary.seguradas === 2 && plan.summary.estimatedLiters === 0, 'segurada não conta litro');

// Chuva só veta dentro das 24h da previsão (quarta 06h ainda está dentro;
// quarta 17h30, a 31h, já está fora do alcance da previsão).
const comTarde = [...schedules, { id: 'sch-4', zoneId: 'zona-1', time: '17:30', durationMin: 15, days: ['qua'], enabled: true }];
plan = plan48h({ schedules: comTarde, zones, tariff: freshTariff(), blockers: { weatherVeto: true, weatherReason: 'chuva 12 mm' }, now });
ok(plan.items[0].status === 'segurada' && plan.items[0].reasons.includes('chuva 12 mm'), 'chuva segura a de hoje');
ok(plan.items[1].status === 'segurada', 'quarta 06h ainda dentro das 24h da previsão');
ok(plan.items[2].status !== 'segurada', 'quarta 17h30 fora do alcance da previsão');

// Modo com prazo vencendo antes da rega não segura a seguinte.
plan = plan48h({
  schedules, zones, tariff: freshTariff(), now,
  blockers: { modeReason: 'modo chuva ativo', modeUntil: '2026-12-29T23:00:00.000Z' },
});
ok(plan.items[0].status === 'segurada', 'modo ativo segura terça 17h30');
ok(plan.items[1].status !== 'segurada', 'modo vencido não segura quarta 06h');

// Reservatório baixo e cenário aparecem como motivo, sem inventar litro sem vazão.
plan = plan48h({
  schedules, zones: [{ id: 'zona-1', label: 'Z1' }, { id: 'zona-2', label: 'Z2' }],
  tariff: freshTariff(), blockers: { tankLow: true, scenarioBlock: 'sensor travado' }, now,
});
ok(plan.items[0].reasons.length === 2 && plan.items[0].estimatedLiters === null, 'motivos juntos, litro nulo sem vazão');

// Sem programação: plano vazio honesto.
plan = plan48h({ schedules: [], zones, tariff: freshTariff(), now });
ok(plan.items.length === 0 && plan.summary.total === 0, 'sem programação, sem rega inventada');

console.log(`test-plano: ${n} verificações passando`);
