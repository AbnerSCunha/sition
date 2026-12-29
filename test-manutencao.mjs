import assert from 'node:assert/strict';
import { freshMaintenance, updateMaintenance, maintenanceView, maintenanceSummary, cleanMaintenanceEntry } from './lib/manutencao.mjs';
import { exportBackup, parseBackup, applyBackup } from './lib/backup.mjs';
import { deriveAlerts } from './lib/alertas.mjs';

const now = Date.parse('2026-12-29T15:00:00Z'); // 12h em America/Bahia
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// Sem registro: nenhum vencimento inventado.
const state = { maintenance: freshMaintenance() };
let view = maintenanceView(state.maintenance, now);
let sum = maintenanceSummary(state.maintenance, now);
ok(view.length === 9 && view.every((i) => i.status === 'sem-registro' && i.nextDueAt === null), 'sem registro, sem vencimento');
ok(sum.status === 'sem-registro' && sum.registered === 0 && sum.nextDue === null, 'resumo sem registro');

// Registrar hoje: mensal vence em 30 dias, status ok.
let r = updateMaintenance(state, 'dps-indicador', { done: true, note: 'indicador verde' }, now);
ok(r.item.lastDoneAt === '2026-12-29' && r.item.nextDueAt === '2027-01-28' && r.item.status === 'ok', 'feito hoje + 30d');
ok(r.item.note === 'indicador verde', 'nota guardada');

// Data antiga: vencida com dias negativos; perto de vencer: vence-em-breve.
updateMaintenance(state, 'teste-dr', { doneAt: '2026-11-01' }, now);
updateMaintenance(state, 'boias-livres', { doneAt: '2026-12-05' }, now); // vence 2027-01-04 (6d)
view = maintenanceView(state.maintenance, now);
ok(view.find((i) => i.id === 'teste-dr').status === 'vencida', 'mensal de 58 dias atrás está vencida');
ok(view.find((i) => i.id === 'teste-dr').daysLeft === -28, 'dias de atraso calculados');
ok(view.find((i) => i.id === 'boias-livres').status === 'vence-em-breve', 'vence em 6 dias avisa');
sum = maintenanceSummary(state.maintenance, now);
ok(sum.status === 'vencida' && sum.overdue.length === 1 && sum.dueSoon.length === 1, 'resumo prioriza vencida');
ok(sum.nextDue.label.includes('DR'), 'próximo vencimento é o mais antigo');

// Validação: futuro, data inexistente, nota sensível, id desconhecido.
ok(cleanMaintenanceEntry({ doneAt: '2027-01-01' }, now).error, 'data futura recusada');
ok(cleanMaintenanceEntry({ doneAt: '2026-02-30' }, now).error, 'data inexistente recusada');
ok(cleanMaintenanceEntry({ done: true, note: 'senha 123456789' }, now).error, 'nota sensível recusada');
ok(updateMaintenance(state, 'nada', { done: true }, now).status === 404, 'id desconhecido 404');

// Limpar volta a sem-registro (não finge manutenção feita).
r = updateMaintenance(state, 'teste-dr', { clear: true }, now);
ok(r.item.status === 'sem-registro' && r.item.lastDoneAt === null, 'limpar apaga o registro');

// Alerta derivado: vencida vira atenção no painel; sem registro não alarma.
updateMaintenance(state, 'teste-dr', { doneAt: '2026-11-01' }, now);
const base = {
  device: { online: true, rssiDbm: -58 },
  tank: { levelPercent: 62, highFloat: false, lowFloat: false, sensorStatus: 'ok' },
  pumps: {
    well: { label: 'Poço', on: false, runtimeSec: 0, maxRuntimeMin: 120, manualHold: false, lockout: false },
    irrigation: { label: 'Irrigação', on: false, runtimeSec: 0, maxRuntimeMin: 60, manualHold: false, lockout: false },
  },
  flow: { litersPerMinute: 0 }, zones: [], maintenance: state.maintenance,
};
const alerts = deriveAlerts(base, now);
ok(alerts.some((a) => a.id === 'manutencao-vencida' && a.severity === 'atencao'), 'vencida gera alerta de atenção');
const semRegistro = deriveAlerts({ ...base, maintenance: freshMaintenance() }, now);
ok(!semRegistro.some((a) => a.id.startsWith('manutencao')), 'sem registro não gera alerta');

// Backup: guarda registros, legado mantém o atual, inválido é recusado.
const full = {
  zones: [{ id: 'zona-1', label: 'Zona 1', crop: 'Horta', flowLpm: 8, soilTargetPercent: 55, valveOn: false }],
  schedules: [], soil: { limitPercent: 55 }, tank: { capacityLiters: 5000 },
  events: [], pumps: base.pumps, maintenance: state.maintenance,
};
const backup = exportBackup(full, now);
ok(backup.config.maintenance.find((e) => e.id === 'dps-indicador').lastDoneAt === '2026-12-29', 'backup guarda a manutenção');
const parsed = parseBackup(backup);
ok(!parsed.error && parsed.config.maintenance.length === 9, 'backup com manutenção valida');
const target = { ...full, zones: full.zones.map((z) => ({ ...z })), maintenance: freshMaintenance() };
applyBackup(target, parsed.config);
ok(target.maintenance.find((e) => e.id === 'teste-dr').lastDoneAt === '2026-11-01', 'importar restaura os registros');
const legacy = exportBackup(full, now); delete legacy.config.maintenance;
const parsedLegacy = parseBackup(legacy);
ok(!parsedLegacy.error && parsedLegacy.config.maintenance === undefined, 'backup legado sem manutenção valida');
const bad = exportBackup(full, now);
bad.config.maintenance = [{ id: 'dps-indicador', lastDoneAt: '2027-06-01' }];
ok(parseBackup(bad).error, 'backup com data futura recusado');

console.log(`test-manutencao: ${n} verificações passando`);
