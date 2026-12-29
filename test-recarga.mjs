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

console.log(`test-recarga: ${n} verificações passando`);
