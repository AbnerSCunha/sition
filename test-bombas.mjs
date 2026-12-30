import assert from 'node:assert/strict';
import { parsePumpCommand, parseValveCommand, PUMP_MODES, COMMAND_SOURCES } from './lib/bombas.mjs';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const well = { maxRuntimeMin: 120 };
const irrigation = { maxRuntimeMin: 60 };

// Comando válido simples e com duração/modo/source conhecidos.
let r = parsePumpCommand({ on: true }, well);
ok(!r.error && r.command.on === true && r.command.durationMin === null
  && r.command.mode === null && r.command.source === 'api', 'liga simples com padrões');
r = parsePumpCommand({ on: true, durationMin: 30, mode: 'manual', source: 'site' }, irrigation);
ok(!r.error && r.command.durationMin === 30 && r.command.mode === 'manual'
  && r.command.source === 'site', 'liga com duração, modo e fonte do painel');
r = parsePumpCommand({ on: false, durationMin: 30, source: 'muse' }, well);
ok(!r.error && r.command.durationMin === null, 'desligar ignora duração válida');

// on precisa ser booleano de verdade.
for (const body of [{}, { on: 'true' }, { on: 1 }, { on: null }]) {
  ok(parsePumpCommand(body, well).status === 400, `on inválido recusado: ${JSON.stringify(body)}`);
}

// O furo do NaN: duração não numérica/fracionada/fora do limite é 400,
// nunca vira remainingMin NaN com temporizador morto.
for (const durationMin of ['abc', '30', 20.5, 0, -5, NaN, Infinity, true, {}]) {
  ok(parsePumpCommand({ on: true, durationMin }, well).status === 400,
    `durationMin inválido recusado: ${String(durationMin)}`);
}
ok(parsePumpCommand({ on: true, durationMin: 61 }, irrigation).status === 400,
  'duração acima do limite da irrigação (60) recusada');
ok(!parsePumpCommand({ on: true, durationMin: 120 }, well).error,
  'duração no limite do poço (120) aceita');
ok(parsePumpCommand({ on: true, durationMin: 121 }, well).status === 400,
  'duração acima do limite do poço recusada');

// O furo da fonte falsificada: fontes internas não entram pela API,
// senão desligar como "boia" furaria o manualHold do desligamento manual.
for (const source of ['boia', 'automático', 'segurança', 'temporizador', 'modo', 'sistema', 'qualquer']) {
  ok(parsePumpCommand({ on: false, source }, well).status === 400,
    `source interna/forjada recusada: ${source}`);
}
for (const source of COMMAND_SOURCES) {
  ok(!parsePumpCommand({ on: true, source }, well).error, `source externa aceita: ${source}`);
}

// mode só auto/manual.
for (const mode of PUMP_MODES) ok(!parsePumpCommand({ on: true, mode }, well).error, `mode aceito: ${mode}`);
for (const mode of ['automatico', 'AUTO', true, 1]) {
  ok(parsePumpCommand({ on: true, mode }, well).status === 400, `mode inválido recusado: ${String(mode)}`);
}

// Válvula: on booleano obrigatório — "false" em texto não abre,
// corpo vazio não fecha.
r = parseValveCommand({ on: true, source: 'site' });
ok(!r.error && r.command.on === true && r.command.source === 'site', 'abre válvula válido');
r = parseValveCommand({ on: false });
ok(!r.error && r.command.on === false && r.command.source === 'api', 'fecha válvula válido');
for (const body of [{}, { on: 'false' }, { on: 'true' }, { on: 0 }, { on: true, source: 'boia' }]) {
  ok(parseValveCommand(body).status === 400, `válvula inválida recusada: ${JSON.stringify(body)}`);
}

console.log(`test-bombas: ${n} verificações passando`);
