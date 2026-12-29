// Janela tarifária do irrigante configurável (pesquisa 04).
// Até 3 blocos por dia, podendo passar da meia-noite. A janela provisória
// (21h30–06h) vale até Abner confirmar a tarifa real na conta de luz e
// salvar os blocos combinados com a distribuidora.
//
// Regras do desconto (Portaria MME 137/2026, pesquisa 04): janela flexível
// de 8h30/dia em até 3 blocos, fora do horário de ponta (17h–21h30).
// Passar disso não é erro de configuração — a tarifa real pode ser outra —
// então vira aviso, não bloqueio. Quem classifica dentro/fora continua
// sendo energySplit (lib/regras.mjs); aqui só valida e resume.
import { energySplit, tariffSegments } from './regras.mjs';

export const DEFAULT_TARIFF_BLOCKS = [{ start: '21:30', end: '06:00' }];
export const MAX_TARIFF_BLOCKS = 3;
export const DISCOUNT_WINDOW_MIN = 8 * 60 + 30; // 8h30 do desconto de irrigante
const PEAK = { start: '17:00', end: '21:30' }; // horário de ponta (sem desconto)
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MIN_MS = 60000;

export function freshTariff() {
  return { blocks: DEFAULT_TARIFF_BLOCKS.map((b) => ({ ...b })), provisional: true };
}

const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const blockMinutes = ({ start, end }) => {
  const a = toMin(start); const b = toMin(end);
  return b > a ? b - a : b + 1440 - a;
};
export const formatBlocks = (blocks) =>
  blocks.map((b) => `${b.start.replace(':', 'h')}–${b.end.replace(':', 'h')}`).join(', ');

// Valida blocos crus e devolve { blocks, totalMin, warnings } ou { error }.
// Aceita lista vazia só via reset (tratado em parseTariffRequest).
export function cleanTariffBlocks(raw) {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_TARIFF_BLOCKS) {
    return { error: `janela tarifária: entre 1 e ${MAX_TARIFF_BLOCKS} blocos` };
  }
  const blocks = [];
  for (const b of raw) {
    if (!TIME_RE.test(b?.start ?? '') || !TIME_RE.test(b?.end ?? '')) {
      return { error: `horário inválido na janela tarifária: ${b?.start ?? '?'}–${b?.end ?? '?'} (use HH:MM)` };
    }
    if (b.start === b.end) return { error: `bloco tarifário com início e fim iguais: ${b.start}` };
    blocks.push({ start: b.start, end: b.end });
  }
  try {
    tariffSegments({ blocks }); // rejeita sobreposição (inclusive virando a noite)
  } catch {
    return { error: 'blocos da janela tarifária sobrepostos' };
  }
  const totalMin = blocks.reduce((sum, b) => sum + blockMinutes(b), 0);
  const warnings = [];
  if (totalMin > DISCOUNT_WINDOW_MIN) {
    warnings.push(`janela soma ${Math.floor(totalMin / 60)}h${String(totalMin % 60).padStart(2, '0')} — acima das 8h30 do desconto de irrigante; o excedente pode não ter desconto`);
  }
  // Sobreposição com o horário de ponta: testa cada bloco contra 17h–21h30.
  const peakSegments = tariffSegments({ blocks: [PEAK] });
  const overlapsPeak = tariffSegments({ blocks }).some(([a, b]) =>
    peakSegments.some(([pa, pb]) => a < pb && pa < b));
  if (overlapsPeak) {
    warnings.push('janela inclui horário de ponta (17h–21h30), onde o desconto de irrigante não vale');
  }
  return { blocks, totalMin, warnings };
}

// Corpo de POST /api/tariff: { blocks: [...] } ou { reset: true }.
export function parseTariffRequest(body) {
  if (body?.reset === true) return { tariff: freshTariff(), warnings: [] };
  const { blocks, warnings, error } = cleanTariffBlocks(body?.blocks);
  if (error) return { error };
  return { tariff: { blocks, provisional: false }, warnings };
}

export function insideTariff(tariff, at = Date.now()) {
  return energySplit({ blocks: tariff.blocks }, at, at + 1).insideMs === 1;
}

// Resumo p/ API/painel: dentro/fora agora, próxima virada e avisos vigentes.
export function tariffSummary(tariff, at = Date.now()) {
  const t = tariff?.blocks?.length ? tariff : freshTariff();
  const inside = insideTariff(t, at);
  // Próxima virada: varre minuto a minuto (máx. 24h) — barato e exato.
  let nextChangeAt = null;
  const minuteStart = Math.floor(at / MIN_MS) * MIN_MS;
  for (let i = 1; i <= 1440; i++) {
    const probe = minuteStart + i * MIN_MS;
    if (insideTariff(t, probe) !== inside) { nextChangeAt = new Date(probe).toISOString(); break; }
  }
  const { totalMin, warnings } = cleanTariffBlocks(t.blocks);
  return {
    blocks: t.blocks.map((b) => ({ ...b })),
    provisional: Boolean(t.provisional),
    inside,
    totalMin,
    label: formatBlocks(t.blocks),
    nextChangeAt,
    nextInside: nextChangeAt ? !inside : null,
    warnings: warnings ?? [],
  };
}
