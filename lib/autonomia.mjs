// Autonomia do reservatório: quantos dias a água atual cobre se o poço
// não reabastecer. Junta o plano de 48h (lib/plano.mjs) com o consumo
// planejado da semana (lib/relatorio.mjs). A reserva de 15% — o mesmo
// limite que bloqueia a irrigação — fica intocada na conta: autonomia é
// só sobre os litros acima dela. Sem vazão cadastrada numa rega prevista,
// o litro é desconhecido e a cobertura vira "não dá para afirmar", nunca
// um número inventado.
export const RESERVE_PERCENT = 15;

const round1 = (v) => Math.round(v * 10) / 10;

export function tankAutonomy({ tank = {}, plan = null, plannedNext7Liters = null } = {}) {
  const capacity = Number(tank.capacityLiters) || 0;
  const level = Math.min(100, Math.max(0, Number(tank.levelPercent) || 0));
  const currentLiters = Math.round((capacity * level) / 100);
  const reserveLiters = Math.round((capacity * RESERVE_PERCENT) / 100);
  const usableLiters = Math.max(0, currentLiters - reserveLiters);

  const items = plan?.items ?? [];
  const upcoming = items.filter((i) => i.status !== 'segurada');
  const unknownFlow = upcoming.some((i) => i.estimatedLiters == null);
  const next48Liters = unknownFlow
    ? null
    : upcoming.reduce((sum, i) => sum + (i.estimatedLiters ?? 0), 0);
  const covers48h = next48Liters == null ? null : usableLiters >= next48Liters;
  const after48Liters = next48Liters == null ? null : usableLiters - next48Liters;

  const weekly = Number(plannedNext7Liters);
  const dailyPlannedLiters = Number.isFinite(weekly) && weekly > 0 ? round1(weekly / 7) : null;
  const autonomyDays = dailyPlannedLiters ? round1(usableLiters / dailyPlannedLiters) : null;

  let status;
  if (level <= RESERVE_PERCENT) status = 'critico';
  else if (covers48h === false) status = 'insuficiente-48h';
  else if (autonomyDays != null && autonomyDays < 3) status = 'atencao';
  else if (dailyPlannedLiters == null && next48Liters == null) status = 'sem-consumo-planejado';
  else status = 'confortavel';

  return {
    reservePercent: RESERVE_PERCENT,
    currentLiters,
    reserveLiters,
    usableLiters,
    next48Liters,
    covers48h,
    after48Liters,
    dailyPlannedLiters,
    autonomyDays,
    status,
    note: 'sem reabastecimento do poço; litros estimados pela vazão cadastrada das zonas e reserva de 15% intocada',
  };
}
