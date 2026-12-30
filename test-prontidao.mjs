// Prontidão para sair do simulado (lib/prontidao.mjs): portões de dados.
import assert from 'node:assert/strict';
import { readiness } from './lib/prontidao.mjs';

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

// Estado inicial real: nada coletado, tarifa provisória, sem vazão/registro.
const start = readiness({
  field: { done: 0, total: 10, pending: 10, readyFor: {
    dimensionamentoEletrico: false, sensorNivel: false, janelaTarifaria: false,
    limiteOutorga: false, escolhaRede: false } },
  tariff: { provisional: true },
  wellCapture: { flowLitersPerSecond: null },
  maintenance: { total: 9, registered: 0, overdue: [] },
});
ok(start.status === 'aguardando-medicoes' && start.ready === 0 && start.percent === 0,
  'início = aguardando medições, 0/5');
ok(start.nextGate.id === 'eletrica', 'primeiro portão = elétrica');
ok(start.gates.find((g) => g.id === 'agua').detail.includes('balde cronometrado'),
  'água nomeia a vazão que falta');
ok(start.note.includes('não autoriza ligar hardware'), 'ressalva de segurança presente');

// Parcial: elétrica pronta, resto pendente; conta conferida mas janela
// ainda provisória não fecha o portão de tarifa.
const partial = readiness({
  field: { done: 6, total: 10, pending: 4, readyFor: {
    dimensionamentoEletrico: true, sensorNivel: true, janelaTarifaria: true,
    limiteOutorga: false, escolhaRede: false } },
  tariff: { provisional: true },
  wellCapture: { flowLitersPerSecond: 0.8 },
  maintenance: { total: 9, registered: 3, overdue: [] },
});
ok(partial.status === 'parcial' && partial.ready === 2, 'elétrica + água prontos = parcial 2/5');
ok(partial.gates.find((g) => g.id === 'tarifa-outorga').next
  .includes('blocos reais'), 'tarifa provisória pede salvar blocos reais');
ok(partial.gates.find((g) => g.id === 'agua').detail.includes('0,8 L/s'),
  'vazão informada aparece formatada');

// Manutenção vencida vira atenção mesmo com tudo registrado.
const overdue = readiness({
  field: { done: 10, total: 10, pending: 0, readyFor: {
    dimensionamentoEletrico: true, sensorNivel: true, janelaTarifaria: true,
    limiteOutorga: true, escolhaRede: true } },
  tariff: { provisional: false },
  wellCapture: { flowLitersPerSecond: 1.2 },
  maintenance: { total: 9, registered: 9, overdue: ['Testar DR'] },
});
ok(overdue.ready === 4 && overdue.gates.at(-1).status === 'atencao',
  'vencida segura o portão de manutenção');
ok(overdue.nextGate.id === 'manutencao', 'próximo portão = manutenção vencida');

// Tudo pronto: dados completos, sem próximo portão, compra segue decisão.
const full = readiness({
  field: { done: 10, total: 10, pending: 0, readyFor: {
    dimensionamentoEletrico: true, sensorNivel: true, janelaTarifaria: true,
    limiteOutorga: true, escolhaRede: true } },
  tariff: { provisional: false },
  wellCapture: { flowLitersPerSecond: 1.2 },
  maintenance: { total: 9, registered: 9, overdue: [] },
});
ok(full.status === 'dados-completos' && full.percent === 100 && full.nextGate === null,
  'tudo pronto = dados completos');
ok(full.headline.includes('decisão sua'), 'compra/instalação seguem decisão do dono');

// Sem entrada: pendências nomeadas, nada inventado.
const empty = readiness();
ok(empty.ready === 0 && empty.gates.length === 5 && empty.field === null,
  'sem entrada, 5 portões pendentes');

console.log(`test-prontidao: ok (${n} verificações)`);
