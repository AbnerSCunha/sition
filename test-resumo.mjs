// Resumo do dia (lib/resumo.mjs): veredito + fila de até 3 ações.
import assert from 'node:assert/strict';
import { dailyBrief } from './lib/resumo.mjs';

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

// Dia tranquilo: sem alertas, rega prevista, autonomia confortável.
const calm = dailyBrief({
  alerts: [],
  agenda: {
    plan48h: { items: [{ zoneLabel: 'Pomar A', at: '2026-12-30T09:00:00.000Z', time: '06:00', durationMin: 40, estimatedLiters: 400, status: 'prevista', reasons: [] }] },
    autonomy: { usableLiters: 2350, autonomyDays: 11.9, covers48h: true, next48Liters: 460 },
    recharge: { status: 'aguardando-nivel', note: 'x' },
    tariff: { inside: false, label: '21h30–06h' },
    scheduleHealth: { status: 'ok', issues: [] },
  },
  mode: { mode: 'normal', label: 'Normal', blocks: [] },
  maintenance: { overdue: [], dueSoon: [] },
  field: { done: 0, total: 10, pending: 10, nextPending: 'Foto da placa do motor do poço' },
});
ok(calm.status === 'ok', 'dia tranquilo = ok');
ok(calm.actions.length === 1 && calm.actions[0].text.includes('checklist de campo 0/10'),
  'só o campo pendente entra, como info');
ok(calm.facts.some((f) => f.includes('próxima rega: Pomar A')), 'fato da próxima rega');
ok(calm.facts.some((f) => f.includes('2.350 L')), 'fato da autonomia formatado');
ok(calm.facts.includes('nenhum alerta agora'), 'fato sem alertas');

// Crítico passa na frente de tudo; fila corta em 3.
const bad = dailyBrief({
  alerts: [
    { severity: 'critico', message: 'contato colado', action: 'abrir o disjuntor' },
    { severity: 'critico', message: 'vazamento confirmado', action: 'fechar o registro' },
    { severity: 'atencao', message: 'sinal fraco', action: 'medir RSSI' },
  ],
  agenda: {
    plan48h: { items: [{ zoneLabel: 'Pomar B', at: '2026-12-30T09:00:00.000Z', time: '06:00', durationMin: 30, estimatedLiters: 300, status: 'segurada', reasons: ['solo úmido'] }] },
    autonomy: { usableLiters: 200, autonomyDays: 1.2, covers48h: false, next48Liters: 800 },
    recharge: { status: 'deveria-encher', note: 'nível baixo e poço desligado' },
    tariff: { inside: true, label: '21h30–06h' },
    scheduleHealth: { status: 'problema', issues: [{ message: 'duração acima do limite' }] },
  },
  mode: { mode: 'chuva', label: 'Chuva', blocks: ['irrigation'], until: '2026-12-30T12:00:00.000Z' },
  maintenance: { overdue: ['Testar DR'], dueSoon: [] },
  field: { done: 3, total: 10, pending: 7, nextPending: 'Aterramento' },
});
ok(bad.status === 'critico', 'crítico domina o veredito');
ok(bad.actions.length === 3, 'fila corta em 3');
ok(bad.nextAction.text.includes('2 alertas críticos') && bad.nextAction.action === 'abrir o disjuntor',
  'primeira ação = críticos com ação sugerida');
ok(bad.actions[1].text.includes('nível baixo'), 'poço que deveria encher é a segunda');
ok(bad.actions[2].text.includes('não cobre as próximas 48h'), 'autonomia insuficiente é a terceira');
ok(!bad.actions.some((a) => a.text.includes('checklist')), 'campo nunca passa na frente de segurança');

// Sem dados: nada inventado, veredito ok e fila vazia.
const empty = dailyBrief();
ok(empty.status === 'ok' && empty.actions.length === 0 && empty.nextAction === null,
  'sem entrada, sem ação inventada');
ok(empty.facts.length === 1, 'só o fato verificável (sem alertas)');

// Rega fora da janela e manutenção vencida viram atenção/info, não crítico.
const soft = dailyBrief({
  alerts: [],
  agenda: {
    plan48h: { items: [{ zoneLabel: 'Horta', at: '2026-12-29T20:30:00.000Z', time: '17:30', durationMin: 20, estimatedLiters: 200, status: 'fora-da-janela', reasons: [] }] },
    autonomy: { usableLiters: 1000, autonomyDays: 5, covers48h: true, next48Liters: 200 },
    recharge: { status: 'sem-vazao', note: 'sem vazão' },
    scheduleHealth: { status: 'ok', issues: [] },
  },
  mode: { mode: 'normal', label: 'Normal', blocks: [] },
  maintenance: { overdue: ['Limpar eletrodos'], dueSoon: [] },
  field: { done: 10, total: 10, pending: 0, nextPending: null },
});
ok(soft.status === 'atencao', 'manutenção vencida = atenção');
ok(soft.actions[0].text.includes('manutenção vencida'), 'manutenção antes da janela tarifária');
ok(soft.actions.some((a) => a.text.includes('fora da janela')), 'rega fora da janela aparece');

console.log(`test-resumo: ok (${n} verificações)`);
