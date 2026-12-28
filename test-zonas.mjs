import assert from 'node:assert';
import { cleanZoneConfig, createZone, updateZone, deleteZone, openZonesFlowLpm, MAX_ZONES } from './lib/zonas.mjs';

const state = () => ({
  pumps: { irrigation: { on: true } },
  zones: [
    { id: 'zona-1', label: 'Zona 1 — Horta', crop: 'Horta', flowLpm: 8, soilTargetPercent: 55, valveOn: true },
    { id: 'zona-2', label: 'Zona 2 — Frutíferas', crop: 'Frutíferas', flowLpm: 10, soilTargetPercent: 55, valveOn: false },
  ],
  schedules: [{ id: 'sch-1', zoneId: 'zona-1' }],
});

// Validação: nome obrigatório, faixas de vazão/umidade, padrões.
assert.ok(cleanZoneConfig({}).error);
assert.ok(cleanZoneConfig({ label: 'x', flowLpm: 0 }).error);
assert.ok(cleanZoneConfig({ label: 'x', flowLpm: 500 }).error);
assert.ok(cleanZoneConfig({ label: 'x', soilTargetPercent: 5 }).error);
assert.ok(cleanZoneConfig({ label: 'x', crop: 'a'.repeat(61) }).error);
const padrao = cleanZoneConfig({ label: '  Pomar novo  ' }).config;
assert.deepEqual(padrao, { label: 'Pomar novo', crop: '', flowLpm: 9, soilTargetPercent: 55 });

// Criar: id automático sem colidir, nasce fechada; duplicado/limite bloqueiam.
const s1 = state();
const nova = createZone(s1, { label: 'Zona 3 — Citros', crop: 'Laranja', flowLpm: 12.25, soilTargetPercent: 50 });
assert.equal(nova.zone.id, 'zona-3');
assert.equal(nova.zone.valveOn, false, 'zona nova nasce fechada');
assert.equal(nova.zone.flowLpm, 12.3);
assert.equal(createZone(s1, { id: 'zona-1', label: 'dup' }).status, 409);
assert.equal(createZone(s1, { id: 'id inválido!', label: 'x' }).status, 400);
const cheio = state();
while (cheio.zones.length < MAX_ZONES) createZone(cheio, { label: `Z${cheio.zones.length}` });
assert.equal(createZone(cheio, { label: 'extra' }).status, 409);

// Editar: PATCH parcial mantém o resto e nunca mexe na válvula.
const s2 = state();
const editada = updateZone(s2, 'zona-1', { crop: 'Tomate', flowLpm: 7.5 });
assert.equal(editada.zone.label, 'Zona 1 — Horta');
assert.equal(editada.zone.crop, 'Tomate');
assert.equal(editada.zone.valveOn, true, 'editar não fecha válvula aberta');
assert.equal(updateZone(s2, 'zona-9', { label: 'x' }).status, 404);
assert.equal(updateZone(s2, 'zona-1', { soilTargetPercent: 99 }).status, 400);
assert.equal(s2.zones[0].soilTargetPercent, 55, 'edição inválida não aplica nada');

// Excluir: programação e última zona bloqueiam; sem válvula aberta sinaliza.
const s3 = state();
assert.equal(deleteZone(s3, 'zona-1').status, 409, 'tem programação');
const removida = deleteZone(s3, 'zona-2');
assert.equal(removida.zone.id, 'zona-2');
assert.equal(removida.irrigationWithoutValve, false, 'zona-1 segue aberta');
assert.equal(deleteZone(s3, 'zona-1').status, 409, 'última zona (e tem programação)');
const s4 = state();
s4.schedules = [];
s4.zones[1].valveOn = true;
s4.zones[0].valveOn = false;
assert.equal(deleteZone(s4, 'zona-2').irrigationWithoutValve, true, 'chamador desliga a irrigação');
assert.equal(deleteZone(s4, 'zona-9').status, 404);

// Vazão simulada soma só zonas abertas.
assert.equal(openZonesFlowLpm(state().zones), 8);
assert.equal(openZonesFlowLpm([{ valveOn: true, flowLpm: 8 }, { valveOn: true, flowLpm: 10 }]), 18);

console.log('zonas: todos os testes passaram');
