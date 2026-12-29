import assert from 'node:assert/strict';
import { tankRecharge } from './lib/recarga.mjs';

const tank = { levelPercent: 62, capacityLiters: 5000, sensorStatus: 'ok' };
const well = { on: false, autoStartBelowPercent: 35, autoStopAtPercent: 95, manualHold: false, lockout: false };
const now = Date.UTC(2026, 11, 29, 14, 0, 0);
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// Sem vazão: só litros que faltam (95% de 5000 = 4750; 62% = 3100).
let r = tankRecharge({ tank, wellPump: well, nowMs: now });
ok(r.status === 'sem-vazao' && r.litersToTarget === 1650, 'litros sem vazão');
ok(r.minutesToTarget === null && r.etaAt === null, 'sem tempo inventado');

// Com vazão 0,5 L/s = 30 L/min, poço desligado: 55 min de bomba, sem ETA.
r = tankRecharge({ tank, wellPump: well, flowLitersPerSecond: 0.5, nowMs: now });
ok(r.minutesToTarget === 55 && r.etaAt === null, 'minutos de bomba sem ETA');

// Enchendo: ETA = agora + minutos.
r = tankRecharge({ tank, wellPump: { ...well, on: true }, flowLitersPerSecond: 0.5, nowMs: now });
ok(r.status === 'enchendo' && r.etaAt === new Date(now + 55 * 60000).toISOString(), 'ETA enchendo');

// Irrigação tirando 10 L/min: líquido 20 => 83 min (teto).
r = tankRecharge({ tank, wellPump: { ...well, on: true }, flowLitersPerSecond: 0.5,
  irrigationOn: true, irrigationFlowLpm: 10, nowMs: now });
ok(r.netFlowLitersPerMinute === 20 && r.minutesToTarget === 83, 'fluxo líquido');

// Irrigação tirando tudo: não enche, sem tempo.
r = tankRecharge({ tank, wellPump: { ...well, on: true }, flowLitersPerSecond: 0.5,
  irrigationOn: true, irrigationFlowLpm: 30, nowMs: now });
ok(r.status === 'nao-enchendo' && r.minutesToTarget === null, 'líquido zero');

// Cheio no alvo.
r = tankRecharge({ tank: { ...tank, levelPercent: 96 }, wellPump: well, flowLitersPerSecond: 0.5 });
ok(r.status === 'cheio' && r.litersToTarget === 0, 'cheio');

// Sensor inválido: nenhuma estimativa mesmo com vazão.
r = tankRecharge({ tank: { ...tank, sensorStatus: 'travado' }, wellPump: { ...well, on: true },
  flowLitersPerSecond: 0.5 });
ok(r.status === 'sensor-invalido' && r.minutesToTarget === null, 'sensor inválido');

// Abaixo do gatilho automático com poço desligado = anomalia p/ conferir.
r = tankRecharge({ tank: { ...tank, levelPercent: 30 }, wellPump: well, flowLitersPerSecond: 0.5 });
ok(r.status === 'deveria-encher', 'deveria encher');

// Manual desligado e lockout têm status próprios.
r = tankRecharge({ tank, wellPump: { ...well, manualHold: true }, flowLitersPerSecond: 0.5 });
ok(r.status === 'manual-desligado' && r.minutesToTarget === 55, 'manualHold');
r = tankRecharge({ tank, wellPump: { ...well, lockout: true }, flowLitersPerSecond: 0.5 });
ok(r.status === 'bloqueado', 'lockout');

// Nível fora da faixa é limitado; alvo padrão 95% sem configuração.
r = tankRecharge({ tank: { levelPercent: 140, capacityLiters: 5000 }, wellPump: {} });
ok(r.targetPercent === 95 && r.status === 'cheio', 'clamp + alvo padrão');

// Custo da recarga: janela provisória 21h30–06h, poço 1,1 kW, R$ 0,90/kWh,
// desconto 73%. `now` = 11h na Bahia (fora da janela): 55 min = 1,008 kWh,
// custo cheio R$ 0,91 agora; esperando a janela, piso R$ 0,25 e economia
// ~R$ 0,66 no cenário com desconto.
const tariff = { blocks: [{ start: '21:30', end: '06:00' }], provisional: true };
const energy = { powerKw: 1.1, pricePerKwhBrl: 0.9, irrigantDiscountPercent: 73 };
r = tankRecharge({ tank, wellPump: well, flowLitersPerSecond: 0.5, nowMs: now, tariff, energy });
ok(r.energy && r.energy.kwh === 1.008 && r.energy.outsideMin === 55 && r.energy.insideMin === 0, 'kWh fora da janela');
ok(r.energy.costBrl.min === 0.91 && r.energy.costBrl.max === 0.91, 'custo agora sem desconto');
ok(r.energy.waitUntil && r.energy.waitingCostBrl.min < r.energy.costBrl.min
  && r.energy.savingBrl > 0.6, 'esperar a janela economiza');

// Dentro da janela (23h na Bahia = 02h UTC): faixa com/sem desconto, sem espera.
r = tankRecharge({ tank, wellPump: well, flowLitersPerSecond: 0.5,
  nowMs: Date.UTC(2026, 11, 29, 2, 0, 0), tariff, energy });
ok(r.energy.insideMin === 55 && r.energy.costBrl.min < r.energy.costBrl.max
  && r.energy.waitUntil === null && r.energy.savingBrl === null, 'dentro da janela');

// Começando 05h30 na Bahia (08h30 UTC), 55 min vazam p/ fora: 30 dentro, 25 fora.
r = tankRecharge({ tank, wellPump: well, flowLitersPerSecond: 0.5,
  nowMs: Date.UTC(2026, 11, 29, 8, 30, 0), tariff, energy });
ok(r.energy.insideMin === 30 && r.energy.outsideMin === 25, 'recarga atravessa o fim da janela');

// Sem vazão, sem janela ou sem potência: nenhum custo inventado.
r = tankRecharge({ tank, wellPump: well, nowMs: now, tariff, energy });
ok(r.energy === null, 'sem vazão, sem custo');
r = tankRecharge({ tank, wellPump: well, flowLitersPerSecond: 0.5, nowMs: now, energy });
ok(r.energy === null, 'sem janela, sem custo');
r = tankRecharge({ tank, wellPump: well, flowLitersPerSecond: 0.5, nowMs: now, tariff,
  energy: { ...energy, powerKw: null } });
ok(r.energy === null, 'sem potência, sem custo');

console.log(`test-recarga: ${n} verificações passando`);
