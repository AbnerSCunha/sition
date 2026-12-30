import assert from 'node:assert/strict';
import { cleanScheduleConfig, createSchedule, updateSchedule, deleteSchedule, MAX_SCHEDULES } from './lib/programacoes.mjs';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const zones = [{ id: 'zona-1', label: 'Horta' }, { id: 'zona-2', label: 'Frutíferas' }];
const fresh = () => ({
  zones,
  pumps: { irrigation: { maxRuntimeMin: 60 } },
  schedules: [
    { id: 'sch-1', target: 'irrigation', zoneId: 'zona-1', time: '06:00', durationMin: 20, days: ['seg', 'qua', 'sex'], enabled: true, skipIfSoilAbovePercent: 55 },
  ],
});

// Criação válida normaliza horário e dias (ordem da semana, sem repetir).
let state = fresh();
let r = createSchedule(state, { zoneId: 'zona-2', time: '6:05', durationMin: 30, days: ['sex', 'seg', 'seg'] }, 'sch-2');
ok(!r.error && r.schedule.time === '06:05' && r.schedule.days.join() === 'seg,sex', 'cria e normaliza');
ok(r.schedule.enabled === true && r.schedule.skipIfSoilAbovePercent === 55, 'padrões de criação');

// Os furos antigos: duração acima do limite, zona inexistente, horário/dias ruins.
for (const [body, label] of [
  [{ zoneId: 'zona-1', durationMin: 61 }, 'duração acima do limite da bomba'],
  [{ zoneId: 'zona-1', durationMin: 0 }, 'duração zero'],
  [{ zoneId: 'zona-1', durationMin: 20.5 }, 'duração fracionada'],
  [{ zoneId: 'nao-existe' }, 'zona inexistente'],
  [{ zoneId: 'zona-1', time: '25:00' }, 'horário inválido'],
  [{ zoneId: 'zona-1', days: [] }, 'sem dias'],
  [{ zoneId: 'zona-1', days: ['seg', 'funday'] }, 'dia inválido'],
  [{ zoneId: 'zona-1', enabled: 'sim' }, 'enabled não booleano'],
  [{ zoneId: 'zona-1', skipIfSoilAbovePercent: 101 }, 'limite de solo acima de 100'],
]) {
  const before = state.schedules.length;
  const bad = createSchedule(state, body, 'sch-x');
  ok(bad.error && bad.status === 400 && state.schedules.length === before, `recusa: ${label}`);
}

// Teto de programações (mesmo do backup).
state = fresh();
state.schedules = Array.from({ length: MAX_SCHEDULES }, (_, i) => ({ id: `sch-${i}` }));
r = createSchedule(state, { zoneId: 'zona-1' }, 'sch-extra');
ok(r.status === 409 && state.schedules.length === MAX_SCHEDULES, 'teto de programações');

// Edição parcial mantém o resto e valida o resultado inteiro.
state = fresh();
r = updateSchedule(state, 'sch-1', { durationMin: 45, commandId: 'abc', source: 'teste' });
ok(!r.error && r.schedule.durationMin === 45 && r.schedule.time === '06:00' && !('commandId' in r.schedule), 'edição parcial limpa');
r = updateSchedule(state, 'sch-1', { durationMin: 9999 });
ok(r.status === 400 && state.schedules[0].durationMin === 45, 'edição não alonga além do limite');
r = updateSchedule(state, 'sch-1', { id: 'sch-outro' });
ok(r.status === 400 && state.schedules[0].id === 'sch-1', 'edição não troca o id');
r = updateSchedule(state, 'sch-1', { target: 'well' });
ok(r.status === 400 && state.schedules[0].target === 'irrigation', 'edição não troca o alvo');
r = updateSchedule(state, 'sch-1', { zoneId: 'sumiu' });
ok(r.status === 400 && state.schedules[0].zoneId === 'zona-1', 'edição não aponta p/ zona inexistente');
r = updateSchedule(state, 'sch-404', { durationMin: 10 });
ok(r.status === 404, 'editar inexistente é 404');
r = updateSchedule(state, 'sch-1', { enabled: false });
ok(!r.error && r.schedule.enabled === false, 'pausar programação');

// Excluir devolve a removida; repetir sem commandId é 404 honesto.
r = deleteSchedule(state, 'sch-1');
ok(!r.error && r.schedule.id === 'sch-1' && state.schedules.length === 0, 'exclui');
r = deleteSchedule(state, 'sch-1');
ok(r.status === 404, 'excluir de novo é 404');

// cleanScheduleConfig respeita limite menor da bomba quando informado.
const cleaned = cleanScheduleConfig({ zoneId: 'zona-1', durationMin: 45 }, { zones, maxRuntimeMin: 30 });
ok(cleaned.error, 'limite informado manda');

console.log(`test-programacoes: ${n} verificações ok`);
