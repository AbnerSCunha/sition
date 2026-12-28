// Testes dos modos de operação (chuva/férias/pausa geral).
import assert from 'node:assert';
import {
  freshMode, parseModeRequest, effectiveMode, modeBlocks, modeSummary, modeAgendaReason,
} from './lib/modos.mjs';

const NOW = Date.parse('2026-12-27T23:30:00-03:00');

// Normal não bloqueia nada e não tem motivo de agenda.
assert.equal(modeBlocks(freshMode(), 'irrigation', NOW), null);
assert.equal(modeBlocks(freshMode(), 'well', NOW), null);
assert.equal(modeAgendaReason(freshMode(), NOW), null);

// Chuva e férias suspendem só a irrigação; o poço segue enchendo.
for (const mode of ['chuva', 'ferias']) {
  const { modeState, error } = parseModeRequest({ mode, source: 'teste' }, NOW);
  assert.equal(error, undefined);
  assert.ok(modeBlocks(modeState, 'irrigation', NOW), `${mode} bloqueia irrigação`);
  assert.equal(modeBlocks(modeState, 'well', NOW), null, `${mode} não bloqueia o poço`);
  assert.match(modeAgendaReason(modeState, NOW), /irrigação suspensa/);
}

// Pausa geral bloqueia as duas bombas.
const pausa = parseModeRequest({ mode: 'pausa' }, NOW).modeState;
assert.ok(modeBlocks(pausa, 'well', NOW));
assert.ok(modeBlocks(pausa, 'irrigation', NOW));
assert.deepEqual(modeSummary(pausa, NOW).blocks, ['well', 'irrigation']);

// Prazo por durationHours e por until; vencido volta ao normal.
const chuva24 = parseModeRequest({ mode: 'chuva', durationHours: 24 }, NOW).modeState;
assert.equal(chuva24.until, new Date(NOW + 24 * 3600_000).toISOString());
assert.equal(effectiveMode(chuva24, NOW + 23 * 3600_000).mode, 'chuva');
const vencido = effectiveMode(chuva24, NOW + 25 * 3600_000);
assert.equal(vencido.mode, 'normal');
assert.equal(vencido.expired, true);
assert.equal(vencido.expiredFrom, 'chuva');
assert.equal(modeBlocks(chuva24, 'irrigation', NOW + 25 * 3600_000), null, 'vencido não bloqueia');

const ferias = parseModeRequest({ mode: 'ferias', until: '2027-01-15T08:00:00-03:00' }, NOW).modeState;
assert.equal(ferias.until, '2027-01-15T11:00:00.000Z');

// Normal ignora prazo (não expira).
assert.equal(parseModeRequest({ mode: 'normal', durationHours: 5 }, NOW).modeState.until, null);

// Pedidos inválidos são recusados com erro (viram 400 na API).
assert.ok(parseModeRequest({ mode: 'turbo' }, NOW).error);
assert.ok(parseModeRequest({}, NOW).error);
assert.ok(parseModeRequest({ mode: 'chuva', until: 'ontem' }, NOW).error);
assert.ok(parseModeRequest({ mode: 'chuva', until: '2026-12-27T20:00:00-03:00' }, NOW).error, 'until no passado');
assert.ok(parseModeRequest({ mode: 'chuva', durationHours: -1 }, NOW).error);
assert.ok(parseModeRequest({ mode: 'chuva', durationHours: 99999 }, NOW).error);

// Estado corrompido/ausente cai para normal (nunca trava o sítio por bug de estado).
assert.equal(effectiveMode(null, NOW).mode, 'normal');
assert.equal(effectiveMode({ mode: '???' }, NOW).mode, 'normal');

console.log('✅ Modos: todos os testes passaram');
