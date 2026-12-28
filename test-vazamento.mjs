// Testes do detector de vazamento — rode com `node test-vazamento.mjs`
import assert from 'node:assert';
import { freshLeakDetector, evaluateLeak, leakSummary, parseFlowSimRequest } from './lib/vazamento.mjs';

const off = { irrigationOn: false, wellOn: false, expectedFlowLpm: 0 };
const on = { irrigationOn: true, wellOn: false, expectedFlowLpm: 10 };

// Saudável: sem fluxo desligado, fluxo esperado ligado.
let d = freshLeakDetector();
assert.equal(evaluateLeak(d, { ...off, flowLpm: 0 }).status, 'ok');
assert.equal(evaluateLeak(d, { ...on, flowLpm: 10 }).status, 'ok');
assert.equal(leakSummary(d).status, 'ok');

// Pico isolado não confirma: 1 min de fluxo sem bomba e some.
d = freshLeakDetector();
assert.equal(evaluateLeak(d, { ...off, flowLpm: 3 }).status, 'suspeita');
assert.equal(evaluateLeak(d, { ...off, flowLpm: 0 }).status, 'ok');
assert.equal(leakSummary(d).lastIncident, null, 'suspeita que some não vira incidente');

// Vazamento confirmado após 2 min, com volume perdido estimado.
d = freshLeakDetector();
evaluateLeak(d, { ...off, flowLpm: 3 });
const r = evaluateLeak(d, { ...off, flowLpm: 3 });
assert.equal(r.status, 'vazamento');
assert.equal(r.newlyConfirmed, true);
assert.equal(r.action, null, 'sem bomba ligada não há o que desligar');
evaluateLeak(d, { ...off, flowLpm: 3 });
assert.equal(leakSummary(d).lostLitersEstimate, 9, '3 L/min × 3 min');
evaluateLeak(d, { ...off, flowLpm: 0 });
assert.equal(leakSummary(d).status, 'ok');
assert.equal(leakSummary(d).lastIncident.condition, 'vazamento');
assert.equal(leakSummary(d).lastIncident.lostLitersEstimate, 9);

// Poço ligado explica o fluxo: não é vazamento.
d = freshLeakDetector();
assert.equal(evaluateLeak(d, { flowLpm: 12, irrigationOn: false, wellOn: true, expectedFlowLpm: 0 }).status, 'ok');

// Sem fluxo com irrigação ligada: confirma e manda desligar (uma vez).
d = freshLeakDetector();
assert.equal(evaluateLeak(d, { ...on, flowLpm: 0 }).status, 'suspeita');
const dry = evaluateLeak(d, { ...on, flowLpm: 0 });
assert.equal(dry.status, 'sem-fluxo');
assert.equal(dry.action, 'desligar-irrigacao');
assert.equal(evaluateLeak(d, { ...on, flowLpm: 0 }).action, null, 'ação só na confirmação');

// Fluxo excessivo (rompimento): >150% e >+5 L/min do esperado.
d = freshLeakDetector();
evaluateLeak(d, { ...on, flowLpm: 30 });
const burst = evaluateLeak(d, { ...on, flowLpm: 30 });
assert.equal(burst.status, 'fluxo-excessivo');
assert.equal(burst.action, 'desligar-irrigacao');
assert.equal(leakSummary(d).lostLitersEstimate, 40, 'excesso de 20 L/min × 2 min');
// Um pouco acima do esperado não é rompimento (margem de medição).
d = freshLeakDetector();
assert.equal(evaluateLeak(d, { ...on, flowLpm: 14 }).status, 'ok');

// Fluxo baixo: só alerta, confirma em 5 min, nunca desliga.
d = freshLeakDetector();
for (let i = 0; i < 4; i++) assert.equal(evaluateLeak(d, { ...on, flowLpm: 4 }).status, 'suspeita');
const low = evaluateLeak(d, { ...on, flowLpm: 4 });
assert.equal(low.status, 'fluxo-baixo');
assert.equal(low.action, null);

// Troca de condição zera a contagem de persistência.
d = freshLeakDetector();
evaluateLeak(d, { ...off, flowLpm: 3 });
assert.equal(evaluateLeak(d, { ...on, flowLpm: 0 }).status, 'suspeita');
assert.equal(leakSummary(d).sinceMin, 1);

// Simulador de fluxo: valida faixa e clear.
assert.deepEqual(parseFlowSimRequest({ clear: true }), { flowOverrideLpm: null });
assert.deepEqual(parseFlowSimRequest({ litersPerMinute: 3.26 }), { flowOverrideLpm: 3.3 });
assert.ok(parseFlowSimRequest({ litersPerMinute: -1 }).error);
assert.ok(parseFlowSimRequest({ litersPerMinute: 500 }).error);
assert.ok(parseFlowSimRequest({}).error);

console.log('✅ Vazamento: todos os testes passaram');
