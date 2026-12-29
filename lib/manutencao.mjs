// Manutenção preventiva do Sition (docs/instalacao-eletricista.md, seção 6).
// Catálogo fixo das verificações que mantêm as proteções vivas: DPS, DR,
// boias, eletrodos, terra, bornes. Registrar "feito" é só registro — nunca
// liga bomba, nunca rearma proteção nem substitui o eletricista. Sem
// registro, o item fica "sem-registro" (não inventamos uma data de
// vencimento); com registro, o próximo vencimento é feito + cadência.
// Cadências são as do guia (mensal / antes da seca ≈ semestral / anual ou
// após raio próximo) e podem ser ajustadas com o eletricista em campo.
import { dateKeyBahia, shiftDateKey } from './relatorio.mjs';

export const MAINTENANCE_ITEMS = [
  { id: 'dps-indicador', cadenceDays: 30, cadenceLabel: 'mensal',
    label: 'Indicador do DPS (verde = proteção viva)',
    why: 'DPS com indicador vermelho não protege mais contra surto/raio' },
  { id: 'teste-dr', cadenceDays: 30, cadenceLabel: 'mensal',
    label: 'Teste do DR pelo botão do aparelho',
    why: 'DR que não desarma no teste não protege pessoa nem bomba' },
  { id: 'boias-livres', cadenceDays: 30, cadenceLabel: 'mensal',
    label: 'Boias livres de lodo/alga (sobem e descem)',
    why: 'boia travada = transbordo ou bomba seca sem a central saber' },
  { id: 'eletrodos-nivel', cadenceDays: 180, cadenceLabel: 'antes da seca',
    label: 'Eletrodos do relé de nível limpos',
    why: 'eletrodo sujo lê nível errado e a proteção anti-seco falha' },
  { id: 'nivel-dinamico-poco', cadenceDays: 180, cadenceLabel: 'antes da seca',
    label: 'Nível dinâmico do poço conferido',
    why: 'poço baixando na seca muda o tempo seguro de bombeamento' },
  { id: 'hastes-terra', cadenceDays: 180, cadenceLabel: 'antes da seca',
    label: 'Hastes e conexões de terra (estado/corrosão)',
    why: 'terra corroído anula DPS e DR sem avisar' },
  { id: 'isolacao-bornes', cadenceDays: 365, cadenceLabel: 'anual ou após raio próximo',
    label: 'Isolação e aperto de bornes (contator e térmico)',
    why: 'borne frouxo esquenta, queima contato e pode colar o contator' },
  { id: 'resistencia-terra', cadenceDays: 365, cadenceLabel: 'anual ou após raio próximo',
    label: 'Resistência de terra medida',
    why: 'confirma que o aterramento equipotencializado segue válido' },
  { id: 'supressor-bobina', cadenceDays: 365, cadenceLabel: 'anual ou após raio próximo',
    label: 'Supressor da bobina do contator (snubber RC)',
    why: 'sem supressor, o desligamento da bobina gera surto no ESP32' },
];

const SENSITIVE_RE = /(\d[\s.-]?){9,}|senha|password|cpf/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function freshMaintenance() {
  return MAINTENANCE_ITEMS.map((item) => ({ id: item.id, lastDoneAt: null, note: '', updatedAt: null }));
}

const isRealDate = (key) => DATE_RE.test(key) && shiftDateKey(key, 0) === key;
const daysBetween = (fromKey, toKey) =>
  Math.round((Date.parse(`${toKey}T12:00:00Z`) - Date.parse(`${fromKey}T12:00:00Z`)) / 86400000);

// Valida { done:true } | { doneAt:'AAAA-MM-DD' } | { clear:true }, nota
// curta opcional. Data futura é recusada: registro não prevê manutenção.
export function cleanMaintenanceEntry(input, now = Date.now()) {
  if (!input || typeof input !== 'object') return { error: 'envie { done: true } ou { doneAt: "AAAA-MM-DD" }' };
  const note = input.note === undefined ? '' : input.note;
  if (typeof note !== 'string' || note.trim().length > 120) {
    return { error: 'nota inválida: texto curto de até 120 caracteres' };
  }
  if (SENSITIVE_RE.test(note)) {
    return { error: 'não guarde documento, número de conta nem senha aqui — só a observação' };
  }
  if (input.clear === true) return { entry: { lastDoneAt: null, note: '' } };
  const today = dateKeyBahia(now);
  const doneAt = input.doneAt === undefined ? (input.done === true ? today : null) : input.doneAt;
  if (!doneAt || !isRealDate(doneAt)) {
    return { error: 'data inválida: use { done: true } ou { doneAt: "AAAA-MM-DD" }' };
  }
  if (doneAt > today) return { error: 'data no futuro não vale: registre depois de fazer a manutenção' };
  if (doneAt < '2020-01-01') return { error: 'data antiga demais: confira o ano' };
  return { entry: { lastDoneAt: doneAt, note: note.trim() } };
}

export function updateMaintenance(state, id, input, now = Date.now()) {
  const item = MAINTENANCE_ITEMS.find((i) => i.id === id);
  if (!item) return { error: 'item de manutenção não encontrado', status: 404 };
  if (!Array.isArray(state.maintenance)) state.maintenance = freshMaintenance();
  let entry = state.maintenance.find((e) => e.id === id);
  if (!entry) { entry = { id, lastDoneAt: null, note: '', updatedAt: null }; state.maintenance.push(entry); }
  const { entry: cleaned, error } = cleanMaintenanceEntry(input, now);
  if (error) return { error, status: 400 };
  entry.lastDoneAt = cleaned.lastDoneAt;
  entry.note = cleaned.note;
  entry.updatedAt = new Date(now).toISOString();
  return { item: maintenanceView(state.maintenance, now).find((i) => i.id === id) };
}

// Catálogo + estado, com vencimento derivado só de registro real.
export function maintenanceView(maintenance = [], now = Date.now()) {
  const today = dateKeyBahia(now);
  const byId = new Map((maintenance ?? []).map((e) => [e.id, e]));
  return MAINTENANCE_ITEMS.map((item) => {
    const e = byId.get(item.id) ?? { lastDoneAt: null, note: '', updatedAt: null };
    const lastDoneAt = e.lastDoneAt && isRealDate(e.lastDoneAt) ? e.lastDoneAt : null;
    const nextDueAt = lastDoneAt ? shiftDateKey(lastDoneAt, item.cadenceDays) : null;
    const daysLeft = nextDueAt ? daysBetween(today, nextDueAt) : null;
    const status = !lastDoneAt ? 'sem-registro'
      : daysLeft < 0 ? 'vencida' : daysLeft <= 7 ? 'vence-em-breve' : 'ok';
    return { ...item, lastDoneAt, note: typeof e.note === 'string' ? e.note : '',
      updatedAt: e.updatedAt ?? null, nextDueAt, daysLeft, status };
  });
}

export function maintenanceSummary(maintenance = [], now = Date.now()) {
  const view = maintenanceView(maintenance, now);
  const overdue = view.filter((i) => i.status === 'vencida');
  const dueSoon = view.filter((i) => i.status === 'vence-em-breve');
  const unregistered = view.filter((i) => i.status === 'sem-registro');
  const next = view.filter((i) => i.nextDueAt)
    .sort((a, b) => a.nextDueAt.localeCompare(b.nextDueAt))[0] ?? null;
  return {
    total: view.length,
    registered: view.length - unregistered.length,
    overdue: overdue.map((i) => i.label),
    dueSoon: dueSoon.map((i) => i.label),
    unregistered: unregistered.length,
    nextDue: next ? { label: next.label, at: next.nextDueAt, daysLeft: next.daysLeft } : null,
    status: overdue.length ? 'vencida' : dueSoon.length ? 'vence-em-breve'
      : unregistered.length ? 'sem-registro' : 'ok',
    note: 'registrar manutenção não liga bomba nem rearma proteção; item sem registro não tem vencimento inventado',
  };
}

// Backup: guarda só id/data/nota (catálogo é do código). Legado sem o
// campo mantém o registro atual (tratado no backup.mjs).
export function parseMaintenance(raw, now = Date.now()) {
  if (!Array.isArray(raw) || raw.length > MAINTENANCE_ITEMS.length) {
    return { error: 'manutenção inválida no backup' };
  }
  const seen = new Set();
  const entries = [];
  for (const e of raw) {
    if (!MAINTENANCE_ITEMS.some((i) => i.id === e?.id)) return { error: `item de manutenção desconhecido: ${e?.id}` };
    if (seen.has(e.id)) return { error: `item de manutenção duplicado: ${e.id}` };
    seen.add(e.id);
    if (e.lastDoneAt === null || e.lastDoneAt === undefined) {
      entries.push({ id: e.id, lastDoneAt: null, note: '', updatedAt: null });
      continue;
    }
    const { entry, error } = cleanMaintenanceEntry({ doneAt: e.lastDoneAt, note: e.note ?? '' }, now);
    if (error) return { error: `manutenção ${e.id}: ${error}` };
    entries.push({ id: e.id, ...entry, updatedAt: typeof e.updatedAt === 'string' ? e.updatedAt : null });
  }
  for (const item of MAINTENANCE_ITEMS) {
    if (!seen.has(item.id)) entries.push({ id: item.id, lastDoneAt: null, note: '', updatedAt: null });
  }
  return { entries };
}
