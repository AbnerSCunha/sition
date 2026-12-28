// Previsão de chuva na agenda do Sition (simulado hoje; fonte real depois).
// Funções puras: registram a previsão e decidem o veto da rega programada.
// Não comandam hardware e não bloqueiam ligar a bomba manualmente —
// quem decide regar na mão é o operador; a previsão só segura a agenda.
//
// Semântica (decisão do loop, 2026-12-28; regra já anunciada na agenda):
// - chuva prevista ≥ 8 mm nas próximas 24h, com previsão fresca (≤ 6h),
//   pula a rega programada (wouldIrrigate=false com motivo);
// - probabilidade sozinha não veta (sem volume, não encharca bacia);
// - previsão ausente ou vencida (> 6h) gera alerta e a agenda segue,
//   igual ao sensor de solo falho (pesquisa 06): dado velho não decide;
// - a fonte hoje é o painel (Open-Meteo, região de Brumado/BA, coordenadas
//   provisórias) postando em POST /api/weather; no futuro, o servidor
//   busca direto e o painel só mostra.

export const RAIN_SKIP_MM_24H = 8;
export const FORECAST_FRESH_MS = 6 * 3600_000;

export const freshWeather = () => ({
  rainNext24hMm: null,
  rainProbabilityPercent: null,
  observedAt: null,
  source: null,
});

// Valida um registro de previsão. Aceita
// { rainNext24hMm, rainProbabilityPercent?, observedAt?, source? } ou
// { clear: true } para limpar. Devolve { weather } ou { error }.
export function parseWeatherRequest(body, now = Date.now()) {
  if (body?.clear === true) return { weather: freshWeather() };
  const rain = Number(body?.rainNext24hMm);
  if (!Number.isFinite(rain) || rain < 0 || rain > 500) {
    return { error: 'rainNext24hMm inválido: chuva prevista em mm nas próximas 24h (0–500)' };
  }
  let prob = null;
  if (body.rainProbabilityPercent != null) {
    prob = Number(body.rainProbabilityPercent);
    if (!Number.isFinite(prob) || prob < 0 || prob > 100) {
      return { error: 'rainProbabilityPercent inválido: entre 0 e 100' };
    }
    prob = Math.round(prob);
  }
  let observedAt = now;
  if (body.observedAt != null) {
    observedAt = Date.parse(body.observedAt);
    if (!Number.isFinite(observedAt)) return { error: 'observedAt inválido: envie data/hora ISO' };
    if (observedAt > now + 5 * 60_000) return { error: 'observedAt no futuro: previsão não pode ser de depois de agora' };
  }
  return {
    weather: {
      rainNext24hMm: Math.round(rain * 10) / 10,
      rainProbabilityPercent: prob,
      observedAt: new Date(observedAt).toISOString(),
      source: typeof body.source === 'string' && body.source ? body.source.slice(0, 40) : 'api',
    },
  };
}

// Avaliação para a agenda: veto, motivo e alertas.
export function weatherAssessment(weather, now = Date.now()) {
  const w = weather && weather.rainNext24hMm != null ? weather : null;
  if (!w) {
    return {
      veto: false, fresh: false, reason: null,
      alerts: ['sem previsão de chuva registrada — agenda segue sem veto de clima'],
    };
  }
  const ageMs = now - Date.parse(w.observedAt);
  if (!Number.isFinite(ageMs) || ageMs > FORECAST_FRESH_MS) {
    return {
      veto: false, fresh: false, reason: null,
      alerts: ['previsão de chuva vencida (mais de 6h) — agenda segue sem veto de clima'],
    };
  }
  if (w.rainNext24hMm >= RAIN_SKIP_MM_24H) {
    const probTxt = w.rainProbabilityPercent != null ? ` (${w.rainProbabilityPercent}% de chance)` : '';
    return {
      veto: true, fresh: true,
      reason: `chuva prevista de ${String(w.rainNext24hMm).replace('.', ',')} mm nas próximas 24h${probTxt} — rega programada pulada`,
      alerts: [],
    };
  }
  return { veto: false, fresh: true, reason: null, alerts: [] };
}

export function weatherSummary(weather, now = Date.now()) {
  const a = weatherAssessment(weather, now);
  return {
    rainNext24hMm: weather?.rainNext24hMm ?? null,
    rainProbabilityPercent: weather?.rainProbabilityPercent ?? null,
    observedAt: weather?.observedAt ?? null,
    source: weather?.source ?? null,
    fresh: a.fresh,
    skipIrrigation: a.veto,
    skipThresholdMm24h: RAIN_SKIP_MM_24H,
  };
}
