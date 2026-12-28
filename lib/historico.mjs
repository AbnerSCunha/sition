// Histórico de nível do reservatório e umidade do solo (24h).
// Hoje os dados são do ESP32 simulado: a série inicial é gerada de forma
// determinística (rotulada como simulada na API/painel) e os pontos novos
// vêm do estado a cada amostra. Na versão real, os pontos vêm da telemetria
// MQTT persistida (SQLite na bancada) — mesma forma de saída.
// Funções puras, sem relógio próprio: quem chama passa `nowMs`.

const clampPct = (v) => Math.max(0, Math.min(100, Math.round(v * 10) / 10));
const HOUR_MS = 3600_000;

export function sampleFromState(state, nowMs) {
  const layer = (depth) => state.soil?.layers?.find((l) => l.depthCm === depth)?.percent;
  return {
    at: new Date(nowMs).toISOString(),
    levelPercent: clampPct(state.tank?.levelPercent ?? 0),
    soil15Percent: clampPct(layer(15) ?? state.soil?.moisturePercent ?? 0),
    soil40Percent: clampPct(layer(40) ?? state.soil?.moisturePercent ?? 0),
  };
}

// Série simulada das últimas 24h (1 ponto a cada 15 min = 97 pontos),
// terminando exatamente nos valores atuais. Determinística: mesmo `nowMs`
// e mesmos valores atuais geram a mesma série (testável, sem aleatoriedade).
export function seedHistory(state, nowMs, { hours = 24, stepMin = 15 } = {}) {
  const now = sampleFromState(state, nowMs);
  const steps = Math.round((hours * 60) / stepMin);
  const points = [];
  for (let i = steps; i >= 0; i--) {
    const t = nowMs - i * stepMin * 60_000;
    const frac = 1 - i / steps; // 0 = 24h atrás, 1 = agora
    // Curvas plausíveis de demonstração: nível sobe de madrugada (poço
    // enchendo na janela tarifária) e cai nas regas; solo seca ao longo
    // do dia e umedece na rega. Amplitude some no ponto atual (frac=1).
    const wave = Math.sin(frac * Math.PI * 4 - 1.2);
    const fade = 1 - frac;
    points.push({
      at: new Date(t).toISOString(),
      levelPercent: clampPct(now.levelPercent + fade * (14 * wave - 6)),
      soil15Percent: clampPct(now.soil15Percent + fade * (10 * Math.sin(frac * Math.PI * 2 + 0.6) - 4)),
      soil40Percent: clampPct(now.soil40Percent + fade * (6 * Math.sin(frac * Math.PI * 2 + 0.2) - 2)),
    });
  }
  points[points.length - 1] = now;
  return points;
}

// Acrescenta uma amostra respeitando o intervalo mínimo e a janela de
// retenção. Dentro do intervalo, atualiza o último ponto (o gráfico mexe
// ao vivo sem inflar a série). Devolve a lista (mutada) para encadear.
export function recordSample(history, state, nowMs, { minIntervalMs = 30_000, retainHours = 24 } = {}) {
  const sample = sampleFromState(state, nowMs);
  const last = history[history.length - 1];
  if (last && nowMs - Date.parse(last.at) < minIntervalMs) {
    history[history.length - 1] = { ...sample, at: last.at };
  } else {
    history.push(sample);
    const cutoff = nowMs - retainHours * HOUR_MS;
    while (history.length > 1 && Date.parse(history[0].at) < cutoff) history.shift();
  }
  return history;
}

export function summarizeHistory(history) {
  if (!history?.length) return null;
  const stats = (key) => {
    const values = history.map((p) => p[key]).filter(Number.isFinite);
    return {
      min: Math.min(...values),
      max: Math.max(...values),
      avg: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10,
      first: values[0],
      last: values[values.length - 1],
      delta: Math.round((values[values.length - 1] - values[0]) * 10) / 10,
    };
  };
  return {
    points: history.length,
    from: history[0].at,
    to: history[history.length - 1].at,
    level: stats('levelPercent'),
    soil15: stats('soil15Percent'),
    soil40: stats('soil40Percent'),
  };
}
