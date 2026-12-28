// Testes do detector comando × feedback do contator (lib/contator.mjs).
import assert from 'node:assert/strict';
import {
  freshContactors, contactorFeedback, contactorCondition,
  contactorStartBlock, evaluateContactors, contactorSummary,
  parseContactorSimRequest,
} from './lib/contator.mjs';
import { deriveAlerts } from './lib/alertas.mjs';

const pumps = (wellOn = false, irrOn = false) => ({
  well: { label: 'Bomba do poço artesiano', on: wellOn },
  irrigation: { label: 'Bomba de irrigação', on: irrOn },
});

// Sem falha, feedback segue o comando e nada dispara.
{
  const c = freshContactors();
  assert.equal(contactorFeedback(null, true), true);
  assert.equal(contactorFeedback(null, false), false);
  assert.deepEqual(evaluateContactors(c, pumps(true, false)), []);
  assert.equal(contactorSummary(c, pumps(true)).well.status, 'ok');
  assert.equal(contactorStartBlock(c, 'well'), null);
}

// Contato colado: só aparece quando o comando desliga; lockout + alerta.
{
  const c = freshContactors();
  c.well.fault = 'colado';
  assert.equal(contactorCondition('colado', true), null); // ligado, indistinguível
  assert.deepEqual(evaluateContactors(c, pumps(true)), []);
  const actions = evaluateContactors(c, pumps(false));
  assert.equal(actions.length, 1);
  assert.equal(actions[0].condition, 'ligado-sem-comando');
  assert.equal(actions[0].action, 'lockout');
  // Não repete a ação nos ticks seguintes, mas conta o tempo.
  assert.deepEqual(evaluateContactors(c, pumps(false)), []);
  assert.equal(contactorSummary(c, pumps(false)).well.sinceMin, 2);
  assert.match(contactorStartBlock(c, 'well'), /colado/);
  // Limpar a falha (manutenção) encerra e guarda o incidente.
  c.well.fault = null;
  evaluateContactors(c, pumps(false));
  assert.equal(c.well.lastIncident.condition, 'ligado-sem-comando');
}

// Contator não fecha: comando ligado sem feedback corta e trava.
{
  const c = freshContactors();
  c.irrigation.fault = 'nao-fecha';
  assert.deepEqual(evaluateContactors(c, pumps(false, false)), []); // desligado, invisível
  const actions = evaluateContactors(c, pumps(false, true));
  assert.equal(actions[0].condition, 'comandado-sem-feedback');
  assert.equal(actions[0].action, 'desligar-e-lockout');
  assert.match(contactorStartBlock(c, 'irrigation'), /não fechou/);
}

// Térmico/DR desarmados: visíveis mesmo desligados e bloqueiam ligar.
for (const [fault, condition] of [['termico', 'termico-desarmado'], ['dr', 'dr-desarmado']]) {
  const c = freshContactors();
  c.well.fault = fault;
  const actions = evaluateContactors(c, pumps(false));
  assert.equal(actions[0].condition, condition);
  assert.equal(actions[0].action, 'lockout');
  assert.ok(contactorStartBlock(c, 'well'));
  // Se estava ligada quando desarmou, corta o comando.
  const c2 = freshContactors();
  c2.well.fault = fault;
  assert.equal(evaluateContactors(c2, pumps(true))[0].action, 'desligar-e-lockout');
}

// Pedido de simulação validado.
assert.deepEqual(parseContactorSimRequest({ pump: 'well', fault: 'colado' }), { pump: 'well', fault: 'colado' });
assert.deepEqual(parseContactorSimRequest({ pump: 'well', clear: true }), { pump: 'well', fault: null });
assert.deepEqual(parseContactorSimRequest({ clear: true }), { clearAll: true });
assert.ok(parseContactorSimRequest({ pump: 'x', fault: 'colado' }).error);
assert.ok(parseContactorSimRequest({ pump: 'well', fault: 'x' }).error);

// Alertas derivam do estado: colado e térmico são críticos.
{
  const c = freshContactors();
  c.well.fault = 'colado';
  c.irrigation.fault = 'termico';
  const state = {
    device: { online: true, rssiDbm: -58 },
    tank: { levelPercent: 62, highFloat: false, lowFloat: false, sensorStatus: 'ok' },
    pumps: {
      well: { label: 'Bomba do poço artesiano', on: false, runtimeSec: 0, maxRuntimeMin: 120, manualHold: false, lockout: true },
      irrigation: { label: 'Bomba de irrigação', on: false, runtimeSec: 0, maxRuntimeMin: 60, manualHold: false, lockout: true },
    },
    flow: { litersPerMinute: 0 },
    contactors: c,
  };
  const alerts = deriveAlerts(state);
  const colado = alerts.find((a) => a.id === 'contator-well-ligado-sem-comando');
  const termico = alerts.find((a) => a.id === 'contator-irrigation-termico-desarmado');
  assert.equal(colado?.severity, 'critico');
  assert.match(colado.action, /disjuntor/);
  assert.equal(termico?.severity, 'critico');
}

console.log('test-contator: ok');
