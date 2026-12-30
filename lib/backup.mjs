// Backup/exportação do Sition (simulado hoje; mesma forma na versão real).
// Exporta só configuração + eventos: nunca estado de bomba ligada, modo de
// operação ou travas (manualHold/lockout) — restaurar backup não pode ligar
// bomba nem enfraquecer proteção. A importação valida tudo antes de aplicar
// qualquer coisa (tudo ou nada) e limita durações ao tempo máximo da
// irrigação. Quem desliga a irrigação se o backup fechar a última válvula
// aberta é o chamador, via setPump (lado seguro).

import { cleanZoneConfig, MAX_ZONES } from './zonas.mjs';
import { cleanTariffBlocks, freshTariff } from './tarifa.mjs';
import { cleanCameraConfig, MAX_CAMERAS } from './cameras.mjs';
import { parseFieldChecklist } from './campo.mjs';
import { cleanWellCaptureConfig } from './captacao.mjs';
import { parseMaintenance } from './manutencao.mjs';

export const BACKUP_VERSION = 1;
const DAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
const ID_RE = /^[\w-]{1,40}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const cleanSchedule = (s) => ({
  id: s.id,
  target: 'irrigation',
  zoneId: s.zoneId,
  time: s.time,
  durationMin: s.durationMin,
  days: [...s.days],
  enabled: Boolean(s.enabled),
  skipIfSoilAbovePercent: s.skipIfSoilAbovePercent ?? 55,
});

export function exportBackup(state, now = Date.now()) {
  return {
    app: 'sition',
    kind: 'backup',
    version: BACKUP_VERSION,
    exportedAt: new Date(now).toISOString(),
    simulated: true,
    config: {
      zones: state.zones.map((z) => ({ id: z.id, ...cleanZoneConfig(z, z).config })),
      schedules: state.schedules.map(cleanSchedule),
      soil: { limitPercent: state.soil.limitPercent },
      tariff: state.tariff ? { blocks: state.tariff.blocks.map((b) => ({ ...b })), provisional: Boolean(state.tariff.provisional) } : undefined,
      cameras: (state.cameras ?? []).map((c) => ({ id: c.id, ...cleanCameraConfig(c, c).config })),
      fieldChecklist: (state.fieldChecklist ?? []).map((e) => ({ id: e.id, status: e.status, value: e.value ?? '', updatedAt: e.updatedAt ?? null })),
      // Captação do poço: só a configuração (vazão/limites); os dias
      // registrados nunca vão no backup nem são apagados ao importar.
      wellCapture: state.wellCapture ? { ...state.wellCapture.config } : undefined,
      maintenance: (state.maintenance ?? []).map((e) => ({ id: e.id, lastDoneAt: e.lastDoneAt ?? null, note: e.note ?? '', updatedAt: e.updatedAt ?? null })),
      tank: { capacityLiters: state.tank.capacityLiters },
    },
    events: state.events.map((e) => ({ ...e })),
  };
}

const csvCell = (v) => {
  // Texto começando com = + - @ é fórmula ao abrir no Excel: prefixa '.
  const s = (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" : '') + String(v ?? '');
  return /[",\n;]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

export function eventsCsv(events) {
  const rows = [['id', 'at', 'type', 'message', 'source']];
  for (const e of events) rows.push([e.id, e.at, e.type, e.message, e.source]);
  return rows.map((r) => r.map(csvCell).join(';')).join('\n') + '\n';
}

// Valida um backup recebido ({ backup } ou o objeto direto).
// Devolve { config } limpo ou { error } — nada é aplicado aqui.
export function parseBackup(body) {
  const b = body?.backup ?? body;
  if (!b || typeof b !== 'object') return { error: 'backup inválido: envie o JSON exportado' };
  if (b.app !== 'sition' || b.kind !== 'backup') return { error: 'arquivo não é um backup do Sition' };
  if (b.version !== BACKUP_VERSION) return { error: `versão de backup não suportada: ${b.version}` };
  const c = b.config;
  if (!c || typeof c !== 'object') return { error: 'backup sem configuração' };

  if (!Array.isArray(c.zones) || c.zones.length < 1 || c.zones.length > MAX_ZONES) {
    return { error: `zonas inválidas: entre 1 e ${MAX_ZONES} zonas` };
  }
  const zoneIds = new Set();
  const zones = [];
  for (const z of c.zones) {
    if (!ID_RE.test(z?.id ?? '')) return { error: `id de zona inválido: ${z?.id}` };
    if (zoneIds.has(z.id)) return { error: `zona duplicada: ${z.id}` };
    // Backup antigo (só id+label) ganha cultura/vazão/umidade padrão.
    const { config, error } = cleanZoneConfig(z);
    if (error) return { error: `zona ${z.id}: ${error}` };
    zoneIds.add(z.id);
    zones.push({ id: z.id, ...config });
  }

  if (!Array.isArray(c.schedules) || c.schedules.length > 50) {
    return { error: 'programações inválidas: no máximo 50' };
  }
  const scheduleIds = new Set();
  const schedules = [];
  for (const s of c.schedules) {
    if (!ID_RE.test(s?.id ?? '')) return { error: `id de programação inválido: ${s?.id}` };
    if (scheduleIds.has(s.id)) return { error: `programação duplicada: ${s.id}` };
    if (!zoneIds.has(s.zoneId)) return { error: `programação ${s.id} aponta para zona inexistente: ${s.zoneId}` };
    if (!TIME_RE.test(s.time ?? '')) return { error: `horário inválido na programação ${s.id}: ${s.time}` };
    const durationMin = Number(s.durationMin);
    // Teto = tempo máximo da bomba de irrigação: backup não alonga rega.
    if (!Number.isFinite(durationMin) || durationMin < 1 || durationMin > 60) {
      return { error: `duração inválida na programação ${s.id}: entre 1 e 60 min` };
    }
    if (!Array.isArray(s.days) || s.days.length < 1 || s.days.some((d) => !DAYS.includes(d))) {
      return { error: `dias inválidos na programação ${s.id}` };
    }
    const skip = s.skipIfSoilAbovePercent ?? 55;
    if (!Number.isFinite(Number(skip)) || skip < 0 || skip > 100) {
      return { error: `limite de solo inválido na programação ${s.id}` };
    }
    scheduleIds.add(s.id);
    schedules.push(cleanSchedule({ ...s, durationMin, days: [...new Set(s.days)], skipIfSoilAbovePercent: Number(skip) }));
  }

  const limitPercent = Number(c.soil?.limitPercent);
  if (!Number.isFinite(limitPercent) || limitPercent < 10 || limitPercent > 90) {
    return { error: 'limite de umidade do solo inválido: entre 10% e 90%' };
  }
  const capacityLiters = Number(c.tank?.capacityLiters);
  if (!Number.isFinite(capacityLiters) || capacityLiters < 100 || capacityLiters > 100000) {
    return { error: 'capacidade do reservatório inválida: entre 100 e 100.000 L' };
  }

  // Janela tarifária: backup antigo sem o campo volta à provisória padrão.
  let tariff = freshTariff();
  if (c.tariff !== undefined) {
    const cleaned = cleanTariffBlocks(c.tariff?.blocks);
    if (cleaned.error) return { error: cleaned.error };
    tariff = { blocks: cleaned.blocks, provisional: Boolean(c.tariff.provisional) };
  }

  // Pontos de câmera: backup antigo sem o campo mantém o cadastro atual.
  let cameras;
  if (c.cameras !== undefined) {
    if (!Array.isArray(c.cameras) || c.cameras.length > MAX_CAMERAS) {
      return { error: `câmeras inválidas: no máximo ${MAX_CAMERAS}` };
    }
    const cameraIds = new Set();
    cameras = [];
    for (const cam of c.cameras) {
      if (!ID_RE.test(cam?.id ?? '')) return { error: `id de câmera inválido: ${cam?.id}` };
      if (cameraIds.has(cam.id)) return { error: `câmera duplicada: ${cam.id}` };
      const { config, error } = cleanCameraConfig(cam);
      if (error) return { error: `câmera ${cam.id}: ${error}` };
      cameraIds.add(cam.id);
      cameras.push({ id: cam.id, ...config });
    }
  }

  // Captação do poço: backup antigo sem o campo mantém a configuração atual.
  let wellCapture;
  if (c.wellCapture !== undefined) {
    const cleaned = cleanWellCaptureConfig(c.wellCapture, {});
    if (cleaned.error) return { error: cleaned.error };
    wellCapture = cleaned.config;
  }

  // Manutenção preventiva: backup antigo sem o campo mantém o registro.
  let maintenance;
  if (c.maintenance !== undefined) {
    const parsedMaint = parseMaintenance(c.maintenance);
    if (parsedMaint.error) return { error: parsedMaint.error };
    maintenance = parsedMaint.entries;
  }

  // Checklist de campo: backup antigo sem o campo mantém o atual.
  let fieldChecklist;
  if (c.fieldChecklist !== undefined) {
    const parsedField = parseFieldChecklist(c.fieldChecklist);
    if (parsedField.error) return { error: parsedField.error };
    fieldChecklist = parsedField.entries;
  }

  return { config: { zones, schedules, soil: { limitPercent }, tank: { capacityLiters }, tariff, cameras, fieldChecklist, wellCapture, maintenance } };
}

// Aplica a configuração validada. Válvula aberta só se mantém se a zona
// continuar existindo; zona nova nasce fechada. Devolve se a irrigação
// ficou sem válvula aberta (chamador desliga via setPump).
export function applyBackup(state, config) {
  const openBefore = new Set(state.zones.filter((z) => z.valveOn).map((z) => z.id));
  state.zones = config.zones.map((z) => ({ ...z, valveOn: openBefore.has(z.id) }));
  state.schedules = config.schedules.map(cleanSchedule);
  state.soil.limitPercent = config.soil.limitPercent;
  if (config.tariff) state.tariff = { blocks: config.tariff.blocks.map((b) => ({ ...b })), provisional: Boolean(config.tariff.provisional) };
  if (config.cameras) state.cameras = config.cameras.map((c) => ({ ...c }));
  if (config.fieldChecklist) state.fieldChecklist = config.fieldChecklist.map((e) => ({ ...e }));
  if (config.wellCapture && state.wellCapture) state.wellCapture.config = { ...config.wellCapture };
  if (config.maintenance) state.maintenance = config.maintenance.map((e) => ({ ...e }));
  state.tank.capacityLiters = config.tank.capacityLiters;
  return { irrigationWithoutValve: state.pumps.irrigation.on && !state.zones.some((z) => z.valveOn) };
}
