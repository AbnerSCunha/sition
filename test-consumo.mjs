// Testes do consumo estimado por bomba — rode com `node test-consumo.mjs`
import assert from 'node:assert';
import { seedEnergy, recordEnergy, estimateEnergy } from './lib/consumo.mjs';

// 1. Semente simulada: poço 74 min (42 dentro + 32 fora), irrigação 20 min fora
const est = estimateEnergy(seedEnergy());
assert.equal(est.pumps.well.runtimeMinToday, 74);
assert.equal(est.pumps.well.insideMin, 42);
assert.equal(est.pumps.well.outsideMin, 32);

// 2. Conta reconciliada com a pesquisa 04: 1,1 kW × 100 h = 110 kWh;
//    R$ 0,90/kWh ⇒ R$ 99 sem desconto, ≈R$ 27 com desconto de 73%
assert.equal(est.pumps.well.costPer100hBrl.outsideWindow, 99);
assert.equal(est.pumps.well.costPer100hBrl.insideWindow, 26.73);
assert.equal(est.pumps.well.costPerHourBrl.outsideWindow, 0.99);

// 3. kWh do dia do poço: 1,1 kW × 74/60 h = 1,357 kWh; custo é faixa
//    [com desconto na janela, sem desconto] e min < max
assert.equal(est.pumps.well.kwhToday, 1.357);
assert.ok(est.pumps.well.costTodayBrl.min < est.pumps.well.costTodayBrl.max);
assert.equal(est.pumps.well.costTodayBrl.max, 1.22); // 1,357 × 0,90

// 4. Irrigação sem bomba comprada: tempo registrado, kWh/custo NÃO inventados
assert.equal(est.pumps.irrigation.runtimeMinToday, 20);
assert.equal(est.pumps.irrigation.powerKw, null);
assert.equal(est.pumps.irrigation.kwhToday, null);
assert.equal(est.pumps.irrigation.costTodayBrl, null);
assert.deepEqual(est.totals.pumpsWithoutPower, ['irrigation']);
assert.equal(est.totals.kwhToday, est.pumps.well.kwhToday, 'total só soma bomba com potência conhecida');

// 5. Premissas provisórias sempre declaradas
assert.equal(est.provisional, true);
assert.equal(est.priceProvisional, true);
assert.ok(est.assumptions.length >= 3);

// 6. Registro de minutos: só bomba ligada conta, na coluna da janela vigente
const energy = seedEnergy();
recordEnergy(energy, { well: { on: true }, irrigation: { on: false } }, 10, true);
recordEnergy(energy, { well: { on: true }, irrigation: { on: true } }, 5, false);
assert.equal(energy.pumps.well.insideMin, 52);
assert.equal(energy.pumps.well.outsideMin, 37);
assert.equal(energy.pumps.irrigation.outsideMin, 25);
recordEnergy(energy, { well: { on: true } }, 0, true);
assert.equal(energy.pumps.well.insideMin, 52, 'zero minutos não altera');

// 7. Com potência informada, a irrigação passa a estimar (placa futura)
const withPower = estimateEnergy(seedEnergy(), {
  pricePerKwhBrl: 0.9, priceProvisional: true, irrigantDiscountPercent: 73,
  powerKw: { well: 1.1, irrigation: 0.75 }, powerProvisional: { well: true, irrigation: false },
});
assert.equal(withPower.pumps.irrigation.kwhToday, 0.25); // 0,75 kW × 20 min
assert.deepEqual(withPower.totals.pumpsWithoutPower, []);

console.log('✅ Testes de consumo passaram');
