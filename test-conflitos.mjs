import assert from 'node:assert/strict';
import { scheduleHealth } from './lib/conflitos.mjs';

const zones = [
  { id: 'zona-1', label: 'Horta', flowLpm: 8 },
  { id: 'zona-2', label: 'Frutíferas', flowLpm: 10 },
];
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// Programações padrão do Sition: sem conflito, pico = maior zona sozinha.
let h = scheduleHealth({ zones, maxRuntimeMin: 60, schedules: [
  { id: 'a', zoneId: 'zona-1', time: '06:00', durationMin: 20, days: ['seg', 'qua', 'sex'], enabled: true },
  { id: 'b', zoneId: 'zona-2', time: '17:30', durationMin: 30, days: ['ter', 'qui', 'sab'], enabled: true },
]});
ok(h.status === 'ok' && h.issues.length === 0, 'padrão sem conflito');
ok(h.peakSimultaneous.flowLpm === 10 && h.peakSimultaneous.simultaneousZones === 1, 'pico zona única');

// Sobreposição de zonas diferentes: vazão soma no pico.
h = scheduleHealth({ zones, maxRuntimeMin: 60, schedules: [
  { id: 'a', zoneId: 'zona-1', time: '06:00', durationMin: 30, days: ['seg'], enabled: true },
  { id: 'b', zoneId: 'zona-2', time: '06:15', durationMin: 30, days: ['seg', 'qua'], enabled: true },
]});
ok(h.status === 'atencao' && h.issues[0].type === 'sobreposicao-zonas', 'sobreposição zonas');
ok(h.issues[0].overlapMin === 15 && h.issues[0].days.join() === 'seg', 'minutos/dia da sobreposição');
ok(h.peakSimultaneous.flowLpm === 18 && h.peakSimultaneous.simultaneousZones === 2
  && h.peakSimultaneous.day === 'seg' && h.peakSimultaneous.time === '06:15', 'pico simultâneo 18 L/min');

// Encostar fim com início não é sobreposição.
h = scheduleHealth({ zones, schedules: [
  { id: 'a', zoneId: 'zona-1', time: '06:00', durationMin: 30, days: ['seg'], enabled: true },
  { id: 'b', zoneId: 'zona-2', time: '06:30', durationMin: 30, days: ['seg'], enabled: true },
]});
ok(h.status === 'ok', 'fim = início não conflita');

// Mesma zona sobreposta: rega duplicada, pico não dobra a vazão.
h = scheduleHealth({ zones, schedules: [
  { id: 'a', zoneId: 'zona-1', time: '06:00', durationMin: 30, days: ['seg'], enabled: true },
  { id: 'b', zoneId: 'zona-1', time: '06:10', durationMin: 30, days: ['seg'], enabled: true },
]});
ok(h.issues[0].type === 'sobreposicao-mesma-zona' && h.peakSimultaneous.flowLpm === 8, 'mesma zona');

// Duração acima do limite da bomba e zona inexistente: problema (alta).
h = scheduleHealth({ zones, maxRuntimeMin: 60, schedules: [
  { id: 'a', zoneId: 'zona-1', time: '06:00', durationMin: 90, days: ['seg'], enabled: true },
  { id: 'b', zoneId: 'zona-x', time: '07:00', durationMin: 20, days: ['seg'], enabled: true },
]});
ok(h.status === 'problema' && h.issues.length === 2, 'duração/zona inexistente');
ok(h.issues.some((i) => i.type === 'duracao-acima-do-limite')
  && h.issues.some((i) => i.type === 'zona-inexistente'), 'tipos altos');

// Desabilitada não conta; inválida (sem dias) nunca rega.
h = scheduleHealth({ zones, schedules: [
  { id: 'a', zoneId: 'zona-1', time: '06:00', durationMin: 30, days: ['seg'], enabled: false },
  { id: 'b', zoneId: 'zona-2', time: '06:00', durationMin: 30, days: [], enabled: true },
]});
ok(h.enabledCount === 1 && h.issues[0].type === 'programacao-invalida'
  && h.peakSimultaneous === null, 'desabilitada/inválida');

// Virada de semana: sábado 23:50 + 30 min sobrepõe domingo 00:05.
h = scheduleHealth({ zones, schedules: [
  { id: 'a', zoneId: 'zona-1', time: '23:50', durationMin: 30, days: ['sab'], enabled: true },
  { id: 'b', zoneId: 'zona-2', time: '00:05', durationMin: 20, days: ['dom'], enabled: true },
]});
ok(h.issues[0]?.type === 'sobreposicao-zonas' && h.issues[0].overlapMin === 15
  && h.peakSimultaneous.flowLpm === 18, 'virada de semana');

// Sem vazão cadastrada: pico marcado incompleto, nenhum número inventado.
h = scheduleHealth({ zones: [{ id: 'z', label: 'Sem vazão', flowLpm: 0 }], schedules: [
  { id: 'a', zoneId: 'z', time: '06:00', durationMin: 20, days: ['seg'], enabled: true },
]});
ok(h.peakSimultaneous.complete === false, 'pico incompleto sem vazão');

console.log(`test-conflitos: ${n} verificações passando`);
