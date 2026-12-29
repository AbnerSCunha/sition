import assert from 'node:assert/strict';
import {
  FIELD_ITEMS, freshFieldChecklist, updateFieldItem,
  fieldChecklistView, fieldSummary, parseFieldChecklist,
} from './lib/campo.mjs';
import { exportBackup, parseBackup, applyBackup } from './lib/backup.mjs';

const state = { fieldChecklist: freshFieldChecklist() };
let sum = fieldSummary(state.fieldChecklist);
assert.equal(sum.total, FIELD_ITEMS.length);
assert.equal(sum.done, 0);
assert.equal(sum.percent, 0);
assert.ok(sum.nextPending.includes('placa do motor do poço'));
assert.equal(sum.readyFor.dimensionamentoEletrico, false);

// Coletar exige valor; valor sensível é recusado.
assert.equal(updateFieldItem(state, 'placa-poco', { status: 'coletado' }).status, 400);
assert.equal(updateFieldItem(state, 'conta-luz', { status: 'coletado', value: 'conta 1234567890' }).status, 400);
assert.equal(updateFieldItem(state, 'inexistente', { status: 'coletado', value: 'x' }).status, 404);
assert.equal(updateFieldItem(state, 'placa-poco', { status: 'feito', value: 'x' }).status, 400);

const r = updateFieldItem(state, 'placa-poco', { status: 'coletado', value: 'In 7,5 A · FS 1,15 · 220 V' }, Date.parse('2026-12-29T02:00:00Z'));
assert.equal(r.item.status, 'coletado');
assert.equal(r.item.updatedAt, '2026-12-29T02:00:00.000Z');
assert.ok(r.item.unlocks.includes('contator'));

// Grupo elétrico completo destrava o dimensionamento.
for (const id of ['placa-irrigacao', 'aterramento', 'tensao', 'distancia-cabo']) {
  updateFieldItem(state, id, id === 'placa-irrigacao'
    ? { status: 'nao-aplica', value: 'ainda não comprada' }
    : { status: 'coletado', value: 'medido' });
}
sum = fieldSummary(state.fieldChecklist);
assert.equal(sum.readyFor.dimensionamentoEletrico, true);
assert.equal(sum.readyFor.sensorNivel, false);
assert.equal(sum.done, 5);

// Backup guarda e restaura; legado mantém; parcial volta a pendente.
const full = {
  zones: [{ id: 'zona-1', label: 'Z1', crop: '', flowLpm: 9, soilTargetPercent: 55, valveOn: false }],
  schedules: [], soil: { limitPercent: 55 }, tank: { capacityLiters: 5000 },
  tariff: null, cameras: [], fieldChecklist: state.fieldChecklist, events: [],
  pumps: { irrigation: { on: false } },
};
const exported = exportBackup(full);
assert.equal(exported.config.fieldChecklist.length, FIELD_ITEMS.length);
const parsed = parseBackup(exported);
assert.equal(parsed.error, undefined);
assert.equal(parsed.config.fieldChecklist.find((e) => e.id === 'placa-poco').value, 'In 7,5 A · FS 1,15 · 220 V');

const legacy = structuredClone(exported);
delete legacy.config.fieldChecklist;
const parsedLegacy = parseBackup(legacy);
assert.equal(parsedLegacy.config.fieldChecklist, undefined);
const target = { ...structuredClone(full), fieldChecklist: freshFieldChecklist() };
applyBackup(target, parsedLegacy.config);
assert.equal(fieldSummary(target.fieldChecklist).done, 0); // legado não apaga nem inventa

const partial = parseFieldChecklist([{ id: 'wifi-rssi', status: 'coletado', value: 'quadro -58 dBm' }]);
assert.equal(partial.entries.length, FIELD_ITEMS.length);
assert.equal(fieldSummary(partial.entries).readyFor.escolhaRede, true);
assert.ok(parseFieldChecklist([{ id: 'wifi-rssi', status: 'coletado', value: 'x' },
  { id: 'wifi-rssi', status: 'pendente', value: '' }]).error);
assert.ok(parseFieldChecklist([{ id: 'desconhecido', status: 'pendente', value: '' }]).error);

// View tolera estado vazio/ausente (instância antiga).
assert.equal(fieldChecklistView(undefined).every((i) => i.status === 'pendente'), true);

console.log('test-campo: ok');
