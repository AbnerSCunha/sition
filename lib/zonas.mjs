// Cadastro de zonas do Sition: nome, cultura, vazão estimada e umidade alvo.
// Editar cadastro nunca abre válvula nem liga bomba; zona nova nasce fechada.
// Excluir é bloqueado se houver programação apontando para a zona ou se for
// a última zona — e sinaliza ao chamador se a irrigação ficou sem válvula
// aberta (desligar via setPump, lado seguro).

export const MAX_ZONES = 8;
export const ZONE_DEFAULTS = { crop: '', flowLpm: 9, soilTargetPercent: 55 };
const ID_RE = /^[\w-]{1,40}$/;

const text = (v, max) => (typeof v === 'string' && v.trim().length <= max ? v.trim() : null);

// Valida a configuração de uma zona. Com `existing`, campos ausentes mantêm
// o valor atual (PATCH parcial); sem ele, ausentes usam os padrões.
// Devolve { config } limpo ou { error }.
export function cleanZoneConfig(input, existing = null) {
  if (!input || typeof input !== 'object') return { error: 'envie os dados da zona' };
  const base = existing ?? { label: '', ...ZONE_DEFAULTS };
  const pick = (key) => (input[key] === undefined ? base[key] : input[key]);

  const label = text(pick('label'), 80);
  if (!label) return { error: 'nome da zona inválido: entre 1 e 80 caracteres' };
  const crop = text(pick('crop') ?? '', 60);
  if (crop === null) return { error: 'cultura inválida: até 60 caracteres' };
  const flowLpm = Number(pick('flowLpm'));
  if (!Number.isFinite(flowLpm) || flowLpm <= 0 || flowLpm > 200) {
    return { error: 'vazão inválida: entre 0,1 e 200 L/min' };
  }
  const soilTargetPercent = Number(pick('soilTargetPercent'));
  if (!Number.isFinite(soilTargetPercent) || soilTargetPercent < 10 || soilTargetPercent > 90) {
    return { error: 'umidade alvo inválida: entre 10% e 90%' };
  }
  return {
    config: {
      label,
      crop,
      flowLpm: Math.round(flowLpm * 10) / 10,
      soilTargetPercent: Math.round(soilTargetPercent),
    },
  };
}

export function nextZoneId(zones) {
  let n = zones.length + 1;
  while (zones.some((z) => z.id === `zona-${n}`)) n++;
  return `zona-${n}`;
}

export function createZone(state, input) {
  if (state.zones.length >= MAX_ZONES) {
    return { error: `limite de ${MAX_ZONES} zonas atingido`, status: 409 };
  }
  const { config, error } = cleanZoneConfig(input);
  if (error) return { error, status: 400 };
  let id = input.id;
  if (id !== undefined) {
    if (!ID_RE.test(id ?? '')) return { error: `id de zona inválido: ${id}`, status: 400 };
    if (state.zones.some((z) => z.id === id)) return { error: `zona duplicada: ${id}`, status: 409 };
  } else {
    id = nextZoneId(state.zones);
  }
  const zone = { id, ...config, valveOn: false };
  state.zones.push(zone);
  return { zone };
}

export function updateZone(state, id, input) {
  const zone = state.zones.find((z) => z.id === id);
  if (!zone) return { error: 'zona não encontrada', status: 404 };
  const { config, error } = cleanZoneConfig(input, zone);
  if (error) return { error, status: 400 };
  Object.assign(zone, config); // valveOn intocado: editar não mexe na válvula
  return { zone };
}

export function deleteZone(state, id) {
  const zone = state.zones.find((z) => z.id === id);
  if (!zone) return { error: 'zona não encontrada', status: 404 };
  if (state.zones.length <= 1) {
    return { error: 'não dá para excluir a última zona', status: 409 };
  }
  if (state.schedules.some((s) => s.zoneId === id)) {
    return { error: 'zona tem programação: apague ou mova a programação antes', status: 409 };
  }
  state.zones = state.zones.filter((z) => z.id !== id);
  return {
    zone,
    irrigationWithoutValve: state.pumps.irrigation.on && !state.zones.some((z) => z.valveOn),
  };
}

// Vazão simulada = soma das zonas abertas (cadastro alimenta a simulação).
export const openZonesFlowLpm = (zones) =>
  Math.round(zones.filter((z) => z.valveOn).reduce((sum, z) => sum + (Number(z.flowLpm) || 0), 0) * 10) / 10;
