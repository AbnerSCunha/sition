// Cadastro de pontos de câmera do Sition (placeholder até o hardware).
// Base: pesquisa 10 (câmeras rurais) — perto da casa, Wi-Fi com energia
// cabeada e gravação local (microSD, RTSP/ONVIF); ponto longe, 4G solar
// com PIR gravando por evento. Nenhuma imagem é exibida aqui e nenhuma
// credencial/URL de stream é guardada: senha de câmera nunca vai para o
// cadastro nem para o backup. Status "instalada" só registra o ponto —
// o vídeo ao vivo entra quando houver hardware e autenticação.

export const MAX_CAMERAS = 8;
export const CAMERA_KINDS = {
  wifi: 'Wi-Fi · energia cabeada',
  '4g': '4G · solar com PIR',
};
export const CAMERA_STATUSES = ['planejada', 'comprada', 'instalada'];
// Referência da pesquisa 10: câmera 4G assistida ~10 min/dia consome
// ~2 GB/mês de dados móveis (plano M2M de 100 MB não serve para câmera).
export const MOBILE_GB_PER_4G_CAMERA_MONTH = 2;

const ID_RE = /^[\w-]{1,40}$/;
const text = (v, max) => (typeof v === 'string' && v.trim().length <= max ? v.trim() : null);

// Sugestões iniciais da pesquisa 10 — editar/excluir livremente.
export function freshCameras() {
  return [
    { id: 'cam-casa', label: 'Casa e entrada', location: 'perto da casa (sugestão)', kind: 'wifi', status: 'planejada', notes: 'Wi-Fi cabeada, microSD, RTSP/ONVIF p/ o Sition local' },
    { id: 'cam-pomar', label: 'Pomar e reservatório', location: 'ponto longe da casa (sugestão)', kind: '4g', status: 'planejada', notes: '4G solar PIR, grava por evento; estimar ~2 GB/mês de dados' },
  ];
}

// Valida um ponto de câmera. Com `existing`, campos ausentes mantêm o
// valor atual (PATCH parcial). Devolve { config } limpo ou { error }.
export function cleanCameraConfig(input, existing = null) {
  if (!input || typeof input !== 'object') return { error: 'envie os dados da câmera' };
  if (input.password !== undefined || input.streamUrl !== undefined || input.url !== undefined) {
    return { error: 'não guarde senha nem URL de stream no cadastro de câmeras' };
  }
  const base = existing ?? { label: '', location: '', kind: 'wifi', status: 'planejada', notes: '' };
  const pick = (key) => (input[key] === undefined ? base[key] : input[key]);

  const label = text(pick('label'), 80);
  if (!label) return { error: 'nome da câmera inválido: entre 1 e 80 caracteres' };
  const location = text(pick('location') ?? '', 80);
  if (location === null) return { error: 'local inválido: até 80 caracteres' };
  const kind = pick('kind');
  if (!CAMERA_KINDS[kind]) return { error: 'tipo inválido: wifi ou 4g' };
  const status = pick('status');
  if (!CAMERA_STATUSES.includes(status)) return { error: 'status inválido: planejada, comprada ou instalada' };
  const notes = text(pick('notes') ?? '', 160);
  if (notes === null) return { error: 'observação inválida: até 160 caracteres' };
  return { config: { label, location, kind, status, notes } };
}

export function nextCameraId(cameras) {
  let n = cameras.length + 1;
  while (cameras.some((c) => c.id === `cam-${n}`)) n++;
  return `cam-${n}`;
}

export function createCamera(state, input) {
  if (state.cameras.length >= MAX_CAMERAS) {
    return { error: `limite de ${MAX_CAMERAS} câmeras atingido`, status: 409 };
  }
  const { config, error } = cleanCameraConfig(input);
  if (error) return { error, status: 400 };
  let id = input.id;
  if (id !== undefined) {
    if (!ID_RE.test(id ?? '')) return { error: `id de câmera inválido: ${id}`, status: 400 };
    if (state.cameras.some((c) => c.id === id)) return { error: `câmera duplicada: ${id}`, status: 409 };
  } else {
    id = nextCameraId(state.cameras);
  }
  const camera = { id, ...config };
  state.cameras.push(camera);
  return { camera };
}

export function updateCamera(state, id, input) {
  const camera = state.cameras.find((c) => c.id === id);
  if (!camera) return { error: 'câmera não encontrada', status: 404 };
  const { config, error } = cleanCameraConfig(input, camera);
  if (error) return { error, status: 400 };
  Object.assign(camera, config);
  return { camera };
}

export function deleteCamera(state, id) {
  const camera = state.cameras.find((c) => c.id === id);
  if (!camera) return { error: 'câmera não encontrada', status: 404 };
  state.cameras = state.cameras.filter((c) => c.id !== id);
  return { camera };
}

// Resumo p/ API/painel. live é sempre false no protótipo: sem hardware
// não há imagem, e o painel mostra o placeholder em vez de fingir vídeo.
export function cameraSummary(cameras = []) {
  const byStatus = { planejada: 0, comprada: 0, instalada: 0 };
  let mobileGb = 0;
  for (const c of cameras) {
    if (byStatus[c.status] !== undefined) byStatus[c.status]++;
    if (c.kind === '4g') mobileGb += MOBILE_GB_PER_4G_CAMERA_MONTH;
  }
  return {
    total: cameras.length,
    byStatus,
    live: false,
    estimatedMobileGbPerMonth: mobileGb,
    note: 'Sem hardware instalado: cadastro de pontos planejados, sem imagem ao vivo.',
  };
}
