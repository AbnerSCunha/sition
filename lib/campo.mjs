// Checklist de campo do Sition: as medições que destravam o dimensionamento
// real (pesquisas 02/03/04/05/08 e guia do eletricista). Catálogo fixo —
// cada item diz o que medir e o que ele destrava. O valor é texto curto
// (ex.: "In 7,5 A · FS 1,15"); documento, CPF, número de conta e senha são
// recusados: o painel ainda é público e isto não é cofre de dados.

export const FIELD_STATUSES = ['pendente', 'coletado', 'nao-aplica'];

export const FIELD_ITEMS = [
  { id: 'placa-poco', group: 'eletrica', label: 'Foto da placa do motor do poço (In, FS, tensão)',
    unlocks: 'contator AC-3 e relé térmico/disjuntor-motor' },
  { id: 'placa-irrigacao', group: 'eletrica', label: 'Placa da bomba de irrigação (ou "ainda não comprada")',
    unlocks: 'contator/térmico da irrigação' },
  { id: 'aterramento', group: 'eletrica', label: 'Esquema de aterramento da entrada + medição',
    unlocks: 'DPS e equipotencialização (nunca terra isolado)' },
  { id: 'tensao', group: 'eletrica', label: 'Tensão no horário de pico e na partida da bomba',
    unlocks: 'decidir relé de subtensão e queda no cabo' },
  { id: 'distancia-cabo', group: 'eletrica', label: 'Distância quadro→poço e seção do cabo atual',
    unlocks: 'seção do cabo e queda de tensão admissível' },
  { id: 'reservatorio', group: 'agua', label: 'Reservatório: altura, material, tampa→nível máximo, capacidade',
    unlocks: 'sensor de nível JSN-SR04T × TL-136 e posição das boias' },
  { id: 'vazao-poco', group: 'agua', label: 'Vazão real do poço (L/s, balde cronometrado)',
    unlocks: 'dispensa/outorga e tempo de enchimento' },
  { id: 'conta-luz', group: 'tarifa', label: 'Conta de luz: classe e tarifa (sem número da conta)',
    unlocks: 'desconto de irrigante e blocos da janela tarifária' },
  { id: 'outorga', group: 'tarifa', label: 'Situação da outorga/dispensa do poço (sem documento)',
    unlocks: 'limite de volume captado registrado no Sition' },
  { id: 'wifi-rssi', group: 'rede', label: 'Sinal Wi-Fi (RSSI) no quadro, reservatório e pomar',
    unlocks: 'Wi-Fi existente × ESP-NOW × LoRa (pesquisa 05)' },
];

const SENSITIVE_RE = /(\d[\s.-]?){9,}|senha|password|cpf/i;

export function freshFieldChecklist() {
  return FIELD_ITEMS.map((item) => ({ id: item.id, status: 'pendente', value: '', updatedAt: null }));
}

// Valida status/valor de um item. Devolve { entry } ou { error }.
export function cleanFieldEntry(input, existing) {
  if (!input || typeof input !== 'object') return { error: 'envie { status, value }' };
  const status = input.status === undefined ? existing.status : input.status;
  if (!FIELD_STATUSES.includes(status)) {
    return { error: 'status inválido: pendente, coletado ou nao-aplica' };
  }
  const raw = input.value === undefined ? existing.value : input.value;
  if (typeof raw !== 'string' || raw.trim().length > 120) {
    return { error: 'valor inválido: texto curto de até 120 caracteres' };
  }
  const value = raw.trim();
  if (SENSITIVE_RE.test(value)) {
    return { error: 'não guarde documento, número de conta nem senha aqui — só a medição' };
  }
  if (status === 'coletado' && !value) {
    return { error: 'marcar como coletado pede o valor medido (texto curto)' };
  }
  return { entry: { status, value: status === 'pendente' ? value : value } };
}

export function updateFieldItem(state, id, input, now = Date.now()) {
  const item = FIELD_ITEMS.find((i) => i.id === id);
  if (!item) return { error: 'item de campo não encontrado', status: 404 };
  if (!Array.isArray(state.fieldChecklist)) state.fieldChecklist = freshFieldChecklist();
  let entry = state.fieldChecklist.find((e) => e.id === id);
  if (!entry) { entry = { id, status: 'pendente', value: '', updatedAt: null }; state.fieldChecklist.push(entry); }
  const { entry: cleaned, error } = cleanFieldEntry(input, entry);
  if (error) return { error, status: 400 };
  entry.status = cleaned.status;
  entry.value = cleaned.value;
  entry.updatedAt = new Date(now).toISOString();
  return { item: { ...item, ...entry } };
}

// Lista completa (catálogo + estado) p/ API/painel, na ordem do catálogo.
export function fieldChecklistView(checklist = []) {
  const byId = new Map((checklist ?? []).map((e) => [e.id, e]));
  return FIELD_ITEMS.map((item) => {
    const e = byId.get(item.id) ?? { status: 'pendente', value: '', updatedAt: null };
    const status = FIELD_STATUSES.includes(e.status) ? e.status : 'pendente';
    return { ...item, status, value: typeof e.value === 'string' ? e.value : '', updatedAt: e.updatedAt ?? null };
  });
}

export function fieldSummary(checklist = []) {
  const view = fieldChecklistView(checklist);
  const resolved = (id) => view.find((i) => i.id === id)?.status !== 'pendente';
  const done = view.filter((i) => i.status !== 'pendente').length;
  return {
    total: view.length,
    done,
    pending: view.length - done,
    percent: Math.round((done / view.length) * 100),
    nextPending: view.find((i) => i.status === 'pendente')?.label ?? null,
    // O que já dá para fechar com o que foi coletado:
    readyFor: {
      dimensionamentoEletrico: ['placa-poco', 'placa-irrigacao', 'aterramento', 'tensao', 'distancia-cabo'].every(resolved),
      sensorNivel: resolved('reservatorio'),
      janelaTarifaria: resolved('conta-luz'),
      limiteOutorga: resolved('outorga') && resolved('vazao-poco'),
      escolhaRede: resolved('wifi-rssi'),
    },
  };
}

// Backup: guarda só id/status/valor (catálogo é do código). Legado sem o
// campo mantém o checklist atual (tratado no backup.mjs).
export function parseFieldChecklist(raw) {
  if (!Array.isArray(raw) || raw.length > FIELD_ITEMS.length) {
    return { error: 'checklist de campo inválido no backup' };
  }
  const seen = new Set();
  const entries = [];
  for (const e of raw) {
    if (!FIELD_ITEMS.some((i) => i.id === e?.id)) return { error: `item de campo desconhecido: ${e?.id}` };
    if (seen.has(e.id)) return { error: `item de campo duplicado: ${e.id}` };
    seen.add(e.id);
    const { entry, error } = cleanFieldEntry(e, { status: 'pendente', value: '' });
    if (error) return { error: `campo ${e.id}: ${error}` };
    entries.push({ id: e.id, ...entry, updatedAt: typeof e.updatedAt === 'string' ? e.updatedAt : null });
  }
  // Itens ausentes voltam a pendente: backup parcial não finge coleta.
  for (const item of FIELD_ITEMS) {
    if (!seen.has(item.id)) entries.push({ id: item.id, status: 'pendente', value: '', updatedAt: null });
  }
  return { entries };
}
