import assert from 'node:assert/strict';
import { parseCommandSource, validateWriteBody, COMMAND_SOURCES, INTERNAL_SOURCES } from './lib/fontes.mjs';
import { parsePumpCommand } from './lib/bombas.mjs';
import { eventsCsv } from './lib/backup.mjs';
import { weeklyCsv } from './lib/relatorio.mjs';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// Fontes que o painel/clientes reais usam passam.
for (const source of COMMAND_SOURCES) {
  ok(parseCommandSource({ source }).source === source, `fonte externa aceita: ${source}`);
}
ok(parseCommandSource({}).source === 'api', 'sem source vira api');
ok(parseCommandSource({ source: '' }).source === 'api', 'source vazia vira api');
ok(parseCommandSource({ source: null }).source === 'api', 'source null vira api');

// O furo: forjar decisão interna na trilha de eventos.
for (const source of INTERNAL_SOURCES) {
  ok(parseCommandSource({ source }).status === 400, `fonte interna recusada pela API: ${source}`);
}
for (const source of ['admin', 'SITE', ' site', 'x'.repeat(500), 42, true, {}, ['site']]) {
  ok(parseCommandSource({ source }).status === 400, `source inválida recusada: ${JSON.stringify(source)?.slice(0, 30)}`);
}

// Portão de escrita: corpo precisa ser objeto JSON.
ok(validateWriteBody(undefined).source === 'api', 'DELETE sem corpo válido');
ok(validateWriteBody({ mode: 'chuva', source: 'site' }).source === 'site', 'objeto com source do painel');
for (const body of [[], [{ source: 'site' }], 'site', 42, true]) {
  ok(validateWriteBody(body).status === 400, `corpo não-objeto recusado: ${JSON.stringify(body)}`);
}

// Bomba usa a mesma allowlist (sem divergir entre endpoints).
ok(parsePumpCommand({ on: false, source: 'segurança' }, { maxRuntimeMin: 60 }).status === 400,
  'bomba segue recusando source interna');
ok(!parsePumpCommand({ on: false, source: 'site' }, { maxRuntimeMin: 60 }).error,
  'bomba aceita source do painel');

// CSV não vira fórmula no Excel (nome de zona/evento começando com = + - @).
const csv = eventsCsv([{ id: 'evt-1', at: '2026-12-30T00:00:00Z', type: 'zona', message: '=2+2', source: 'site' }]);
ok(csv.includes("'=2+2"), 'events.csv neutraliza fórmula');
const week = weeklyCsv({ zones: [{ id: 'z1', label: '@SUM(A1:A9)' }],
  days: [{ date: '2026-12-30', zones: { z1: { minutes: 10, liters: 80 } } }] });
ok(week.includes("'@SUM(A1:A9)"), 'weekly.csv neutraliza fórmula');
ok(!week.includes("'-"), 'número negativo não é prefixado à toa');

console.log(`test-fontes: ${n} verificações passando`);
