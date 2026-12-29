import assert from 'node:assert/strict';
import { freshWellCapture, recordWellCapture, cleanWellCaptureConfig, wellCaptureSummary } from './lib/captacao.mjs';
import { exportBackup, parseBackup, applyBackup } from './lib/backup.mjs';
import { deriveAlerts } from './lib/alertas.mjs';

const now = Date.parse('2026-12-29T15:00:00Z'); // 12h em America/Bahia
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// Sem vazão: só tempo, nenhum litro inventado.
const cap = freshWellCapture(now);
let s = wellCaptureSummary(cap, now);
ok(s.status === 'sem-vazao' && s.today.litersEstimate === null && s.today.runtimeMin === 74, 'sem vazão não inventa volume');
ok(s.aboveDispensaReference === null, 'sem vazão, sem juízo de dispensa');

// Registrar: ligado soma, desligado não.
recordWellCapture(cap, true, 26, now);
recordWellCapture(cap, false, 60, now);
s = wellCaptureSummary(cap, now);
ok(s.today.runtimeMin === 100 && s.month.runtimeMin === 100, 'só conta com a bomba ligada');

// Com vazão 1 L/s: 100 min = 6.000 L; acima da referência de dispensa.
cap.config = cleanWellCaptureConfig({ flowLitersPerSecond: 1 }, cap.config).config;
s = wellCaptureSummary(cap, now);
ok(s.today.litersEstimate === 6000 && s.flowLitersPerMinute === 60, 'volume = minutos × vazão');
ok(s.aboveDispensaReference === true && s.status === 'ok', 'referência 0,5 L/s só sinaliza');

// Limites: 80% atenção, 100% excedido, restante nunca negativo.
cap.days.push({ date: '2026-12-28', runtimeMin: 100 }); // mês = 200 min = 12.000 L
cap.config = cleanWellCaptureConfig({ dailyLimitLiters: 7000, monthlyLimitLiters: 10000 }, cap.config).config;
s = wellCaptureSummary(cap, now);
ok(s.today.status === 'atencao' && s.month.status === 'excedido' && s.status === 'excedido', 'atenção/excedido por período');
ok(s.month.remainingLiters === 0 && s.today.remainingLiters === 1000, 'restante calculado');

// Validação: fora da faixa, mensal < diário, texto; limpar com null.
ok(cleanWellCaptureConfig({ flowLitersPerSecond: 0 }, {}).error, 'vazão zero recusada');
ok(cleanWellCaptureConfig({ flowLitersPerSecond: 'abc' }, {}).error, 'vazão texto recusada');
ok(cleanWellCaptureConfig({ dailyLimitLiters: 5000, monthlyLimitLiters: 4000 }, {}).error, 'mensal < diário recusado');
ok(cleanWellCaptureConfig({ dailyLimitLiters: 50 }, {}).error, 'limite minúsculo recusado');
const cleared = cleanWellCaptureConfig({ flowLitersPerSecond: null }, cap.config).config;
ok(cleared.flowLitersPerSecond === null && cleared.dailyLimitLiters === 7000, 'limpar um campo mantém os outros');

// Poda: dia antigo sai, mês anterior não entra no mês atual.
cap.days.push({ date: '2026-09-01', runtimeMin: 999 }, { date: '2026-11-30', runtimeMin: 500 });
recordWellCapture(cap, false, 1, now);
s = wellCaptureSummary(cap, now);
ok(!cap.days.some((d) => d.date === '2026-09-01') && s.month.runtimeMin === 200, 'poda 62 dias e mês isolado');

// Backup guarda só a configuração; importar não apaga o registro de dias.
const state = { zones: [{ id: 'zona-1', label: 'Z1', crop: 'Horta', flowLpm: 8, soilTargetPercent: 55, valveOn: false }],
  schedules: [], soil: { limitPercent: 55 }, tank: { capacityLiters: 5000 }, events: [],
  pumps: { irrigation: { on: false } }, wellCapture: cap };
const backup = exportBackup(state, now);
ok(backup.config.wellCapture.flowLitersPerSecond === 1 && !('days' in backup.config.wellCapture), 'backup só configuração');
const parsed = parseBackup(backup);
ok(!parsed.error && parsed.config.wellCapture.dailyLimitLiters === 7000, 'backup válido importa');
const daysBefore = cap.days.length;
applyBackup(state, parsed.config);
ok(state.wellCapture.days.length === daysBefore, 'importar não apaga dias registrados');
const legacy = structuredClone(backup); delete legacy.config.wellCapture;
ok(parseBackup(legacy).config.wellCapture === undefined, 'backup antigo mantém configuração atual');
const bad = structuredClone(backup); bad.config.wellCapture.flowLitersPerSecond = 999;
ok(parseBackup(bad).error, 'backup com vazão absurda recusado');

// Alerta derivado quando excede; silêncio sem vazão/limite.
const base = { device: { online: true, rssiDbm: -58 }, tank: { levelPercent: 62, sensorStatus: 'ok' },
  pumps: { well: { label: 'Poço', on: false, runtimeSec: 0, maxRuntimeMin: 120 },
           irrigation: { label: 'Irrigação', on: false, runtimeSec: 0, maxRuntimeMin: 60 } },
  flow: { litersPerMinute: 0 }, wellCapture: cap };
ok(deriveAlerts(base, now).some((a) => a.id === 'captacao-poco' && a.severity === 'critico'), 'excedido vira alerta crítico');
base.wellCapture = freshWellCapture(now);
ok(!deriveAlerts(base, now).some((a) => a.id === 'captacao-poco'), 'sem vazão/limite não alerta');

console.log(`test-captacao: ${n} verificações passando`);
