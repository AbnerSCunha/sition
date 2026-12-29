// Registro de captação do poço artesiano (pesquisa 08 — outorga na Bahia).
// Volume é ESTIMADO: minutos de bomba do poço ligada × vazão informada
// (balde cronometrado em campo). Sem vazão informada, registra só o tempo
// e não inventa litros. Limites diário/mensal só valem quando Abner
// informar os do ato de outorga/dispensa — nenhum limite legal é presumido
// aqui. Na versão real, um hidrômetro/sensor de fluxo na saída do poço
// substitui a estimativa; a estrutura (dia × minutos) permanece.
// Funções puras com relógio injetado; datas no fuso do sítio (America/Bahia).
import { dateKeyBahia, shiftDateKey } from './relatorio.mjs';

const round1 = (v) => Math.round(v * 10) / 10;
// Referência da pesquisa 08 (IN INEMA 003/2022): dispensa prática até
// 0,5 L/s, com cadastro mesmo dispensado. É só referência p/ conferir no
// INEMA — não é parecer nem garante dispensa do poço do Abner.
export const DISPENSA_REFERENCIA_LPS = 0.5;
const KEEP_DAYS = 62;

export function freshWellCapture(nowMs = Date.now()) {
  return {
    simulated: true,
    config: {
      flowLitersPerSecond: null, // medir em campo (checklist: vazao-poco)
      dailyLimitLiters: null,    // do ato de outorga/dispensa, quando houver
      monthlyLimitLiters: null,
    },
    // Semente alinhada ao consumo simulado de hoje (poço 42+32 min).
    days: [{ date: dateKeyBahia(nowMs), runtimeMin: 74 }],
  };
}

const numOrNull = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

// Valida { flowLitersPerSecond, dailyLimitLiters, monthlyLimitLiters }.
// Campo ausente mantém o atual; null/'' limpa. Devolve { config } ou { error }.
export function cleanWellCaptureConfig(input, existing = {}) {
  if (!input || typeof input !== 'object') return { error: 'envie a configuração de captação' };
  const pick = (key) => (key in input ? numOrNull(input[key]) : (existing[key] ?? null));
  const flow = pick('flowLitersPerSecond');
  const daily = pick('dailyLimitLiters');
  const monthly = pick('monthlyLimitLiters');
  if (Number.isNaN(flow) || (flow !== null && (flow < 0.01 || flow > 20))) {
    return { error: 'vazão do poço inválida: entre 0,01 e 20 L/s (ou vazio p/ limpar)' };
  }
  for (const [v, label] of [[daily, 'limite diário'], [monthly, 'limite mensal']]) {
    if (Number.isNaN(v) || (v !== null && (v < 100 || v > 1000000))) {
      return { error: `${label} inválido: entre 100 e 1.000.000 L (ou vazio p/ limpar)` };
    }
  }
  if (daily !== null && monthly !== null && monthly < daily) {
    return { error: 'limite mensal não pode ser menor que o limite diário' };
  }
  return { config: { flowLitersPerSecond: flow, dailyLimitLiters: daily, monthlyLimitLiters: monthly } };
}

export function parseWellCaptureRequest(body, existing) {
  return cleanWellCaptureConfig(body, existing);
}

// Registra minutos de bomba do poço ligada; mantém os últimos 62 dias.
export function recordWellCapture(capture, wellOn, minutes, nowMs = Date.now()) {
  if (!capture?.days || !(minutes > 0)) return capture;
  const today = dateKeyBahia(nowMs);
  let day = capture.days.find((d) => d.date === today);
  if (!day) { day = { date: today, runtimeMin: 0 }; capture.days.push(day); }
  if (wellOn) day.runtimeMin = round1(day.runtimeMin + minutes);
  const cutoff = shiftDateKey(today, -(KEEP_DAYS - 1));
  capture.days = capture.days.filter((d) => d.date >= cutoff && d.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  return capture;
}

function periodView(runtimeMin, flowLps, limitLiters) {
  const liters = flowLps ? Math.round(runtimeMin * 60 * flowLps) : null;
  const percentOfLimit = liters !== null && limitLiters
    ? Math.round((liters / limitLiters) * 100) : null;
  return {
    runtimeMin: round1(runtimeMin),
    litersEstimate: liters,
    limitLiters: limitLiters ?? null,
    percentOfLimit,
    remainingLiters: liters !== null && limitLiters ? Math.max(0, limitLiters - liters) : null,
    status: percentOfLimit === null ? (flowLps ? 'sem-limite' : 'sem-vazao')
      : percentOfLimit >= 100 ? 'excedido' : percentOfLimit >= 80 ? 'atencao' : 'ok',
  };
}

export function wellCaptureSummary(capture, nowMs = Date.now()) {
  const config = capture?.config ?? {};
  const flow = config.flowLitersPerSecond ?? null;
  const today = dateKeyBahia(nowMs);
  const month = today.slice(0, 7);
  const days = capture?.days ?? [];
  const todayMin = days.find((d) => d.date === today)?.runtimeMin ?? 0;
  const monthMin = days.filter((d) => d.date.startsWith(month))
    .reduce((a, d) => a + (d.runtimeMin ?? 0), 0);
  const todayView = periodView(todayMin, flow, config.dailyLimitLiters);
  const monthView = periodView(monthMin, flow, config.monthlyLimitLiters);
  const worst = [todayView.status, monthView.status].includes('excedido') ? 'excedido'
    : [todayView.status, monthView.status].includes('atencao') ? 'atencao'
    : flow ? 'ok' : 'sem-vazao';
  return {
    simulated: capture?.simulated ?? false,
    estimated: true,
    flowLitersPerSecond: flow,
    flowLitersPerMinute: flow ? round1(flow * 60) : null,
    today: { date: today, ...todayView },
    month: { month, ...monthView },
    status: worst,
    // Só referência p/ conferir no INEMA (pesquisa 08), sem valor legal aqui.
    dispensaReferenciaLps: DISPENSA_REFERENCIA_LPS,
    aboveDispensaReference: flow ? flow > DISPENSA_REFERENCIA_LPS : null,
    note: flow
      ? 'volume estimado por minutos de bomba × vazão informada; hidrômetro/sensor de fluxo substitui a estimativa na versão real'
      : 'sem vazão medida, só o tempo de bomba é registrado — medir com balde cronometrado (checklist de campo) para estimar o volume captado',
  };
}
