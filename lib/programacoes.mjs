// Validação das programações de irrigação (criar/editar/excluir).
// Antes, POST aceitava qualquer zona/horário/duração e PATCH fazia
// Object.assign direto no objeto: dava para salvar duração acima do tempo
// máximo da bomba, zona inexistente, dias inválidos ou até trocar o id —
// furando a mesma validação que o backup já fazia. Aqui a regra é uma só:
// zona existente, horário HH:MM, duração inteira de 1 min até o limite da
// bomba, dias válidos, limite de solo 0–100% e teto de programações.
// Editar nunca troca id/target; excluir programação inexistente é 404
// (repetir com o mesmo commandId devolve o resultado em cache, via
// lib/comandos.mjs). Nada aqui liga bomba nem válvula.

export const MAX_SCHEDULES = 50;
export const SCHEDULE_DAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
const TIME_RE = /^(\d{1,2}):([0-5]\d)$/;

const normalizeTime = (time) => {
  const m = TIME_RE.exec(String(time ?? ''));
  if (!m || Number(m[1]) > 23) return null;
  return `${String(Number(m[1])).padStart(2, '0')}:${m[2]}`;
};

// Limpa/valida os campos de uma programação. `base` traz os valores atuais
// (edição) ou os padrões de criação; só campos conhecidos são aceitos.
export function cleanScheduleConfig(input = {}, { zones = [], maxRuntimeMin = 60, base = {} } = {}) {
  const pick = (key, fallback) => (input[key] !== undefined ? input[key] : (base[key] !== undefined ? base[key] : fallback));

  const zoneId = pick('zoneId', 'zona-1');
  if (!zones.some((z) => z.id === zoneId)) {
    return { error: `zona inexistente: ${zoneId}` };
  }
  const time = normalizeTime(pick('time', '06:00'));
  if (!time) return { error: `horário inválido: ${pick('time', '06:00')} (use HH:MM)` };

  const durationMin = Number(pick('durationMin', 20));
  const cap = Number(maxRuntimeMin) > 0 ? Number(maxRuntimeMin) : 60;
  if (!Number.isInteger(durationMin) || durationMin < 1 || durationMin > cap) {
    return { error: `duração inválida: entre 1 e ${cap} min (limite da bomba de irrigação)` };
  }

  const rawDays = pick('days', ['seg', 'qua', 'sex']);
  if (!Array.isArray(rawDays) || rawDays.length < 1 || rawDays.some((d) => !SCHEDULE_DAYS.includes(d))) {
    return { error: `dias inválidos: use ${SCHEDULE_DAYS.join(', ')}` };
  }
  const days = SCHEDULE_DAYS.filter((d) => rawDays.includes(d));

  const enabled = pick('enabled', true);
  if (typeof enabled !== 'boolean') return { error: 'enabled deve ser true ou false' };

  const skipIfSoilAbovePercent = Number(pick('skipIfSoilAbovePercent', 55));
  if (!Number.isFinite(skipIfSoilAbovePercent) || skipIfSoilAbovePercent < 0 || skipIfSoilAbovePercent > 100) {
    return { error: 'limite de solo inválido: entre 0% e 100%' };
  }

  return { config: { target: 'irrigation', zoneId, time, durationMin, days, enabled, skipIfSoilAbovePercent } };
}

export function createSchedule(state, body, id) {
  if (state.schedules.length >= MAX_SCHEDULES) {
    return { error: `limite de ${MAX_SCHEDULES} programações atingido`, status: 409 };
  }
  const { config, error } = cleanScheduleConfig(body ?? {}, {
    zones: state.zones,
    maxRuntimeMin: state.pumps?.irrigation?.maxRuntimeMin,
  });
  if (error) return { error, status: 400 };
  const schedule = { id, ...config };
  state.schedules.push(schedule);
  return { schedule };
}

export function updateSchedule(state, id, body = {}) {
  const schedule = state.schedules.find((s) => s.id === id);
  if (!schedule) return { error: 'programação não encontrada', status: 404 };
  if (body.id !== undefined && body.id !== id) {
    return { error: 'não é possível trocar o id da programação', status: 400 };
  }
  if (body.target !== undefined && body.target !== 'irrigation') {
    return { error: 'programação é sempre da irrigação', status: 400 };
  }
  const { config, error } = cleanScheduleConfig(body, {
    zones: state.zones,
    maxRuntimeMin: state.pumps?.irrigation?.maxRuntimeMin,
    base: schedule,
  });
  if (error) return { error, status: 400 };
  Object.assign(schedule, config);
  return { schedule };
}

export function deleteSchedule(state, id) {
  const index = state.schedules.findIndex((s) => s.id === id);
  if (index < 0) return { error: 'programação não encontrada', status: 404 };
  const [schedule] = state.schedules.splice(index, 1);
  return { schedule };
}
