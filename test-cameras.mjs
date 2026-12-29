import assert from 'node:assert';
import {
  freshCameras, cleanCameraConfig, createCamera, updateCamera,
  deleteCamera, cameraSummary, MAX_CAMERAS,
} from './lib/cameras.mjs';
import { exportBackup, parseBackup, applyBackup } from './lib/backup.mjs';

// Semente: sugestões da pesquisa 10, tudo planejado, nada ao vivo.
const seed = freshCameras();
assert.equal(seed.length, 2);
assert.ok(seed.every((c) => c.status === 'planejada'));
let sum = cameraSummary(seed);
assert.equal(sum.live, false);
assert.equal(sum.estimatedMobileGbPerMonth, 2); // 1 câmera 4G

// Validação: tipo/status fechados, senha e URL de stream recusadas.
assert.ok(cleanCameraConfig({ label: 'X', kind: 'cabeada' }).error);
assert.ok(cleanCameraConfig({ label: 'X', status: 'online' }).error);
assert.ok(cleanCameraConfig({ label: 'X', password: 'segredo' }).error);
assert.ok(cleanCameraConfig({ label: 'X', streamUrl: 'rtsp://x' }).error);
assert.ok(cleanCameraConfig({ label: '' }).error);
assert.deepEqual(
  cleanCameraConfig({ label: '  Porteira ' }).config,
  { label: 'Porteira', location: '', kind: 'wifi', status: 'planejada', notes: '' },
);

// CRUD com limite e duplicidade.
const state = { cameras: freshCameras() };
const created = createCamera(state, { label: 'Curral', kind: '4g' });
assert.equal(created.camera.id, 'cam-3');
assert.equal(cameraSummary(state.cameras).estimatedMobileGbPerMonth, 4);
assert.equal(createCamera(state, { id: 'cam-casa', label: 'Dup' }).status, 409);
assert.equal(updateCamera(state, 'cam-casa', { status: 'comprada' }).camera.label, 'Casa e entrada');
assert.equal(updateCamera(state, 'nada', { status: 'comprada' }).status, 404);
assert.equal(deleteCamera(state, 'cam-3').camera.label, 'Curral');
assert.equal(deleteCamera(state, 'cam-3').status, 404);
while (state.cameras.length < MAX_CAMERAS) createCamera(state, { label: 'Extra' });
assert.equal(createCamera(state, { label: 'Uma a mais' }).status, 409);

// Backup: câmeras vão e voltam; backup antigo sem o campo não apaga o cadastro.
const full = {
  zones: [{ id: 'zona-1', label: 'Z1', crop: '', flowLpm: 9, soilTargetPercent: 55, valveOn: false }],
  schedules: [], soil: { limitPercent: 55 }, tank: { capacityLiters: 5000 },
  tariff: null, cameras: freshCameras(), events: [],
  pumps: { irrigation: { on: false } },
};
const exported = exportBackup(full);
assert.equal(exported.config.cameras.length, 2);
const parsed = parseBackup(exported);
assert.ok(!parsed.error, parsed.error);
assert.equal(parsed.config.cameras[1].kind, '4g');

const legacy = structuredClone(exported);
delete legacy.config.cameras;
const parsedLegacy = parseBackup(legacy);
assert.ok(!parsedLegacy.error, parsedLegacy.error);
assert.equal(parsedLegacy.config.cameras, undefined);
const target = { ...structuredClone(full), cameras: freshCameras() };
applyBackup(target, parsedLegacy.config);
assert.equal(target.cameras.length, 2); // legado não apaga

const bad = structuredClone(exported);
bad.config.cameras.push({ id: 'cam-casa', label: 'Dup' });
assert.ok(parseBackup(bad).error);

console.log('test-cameras: ok');
