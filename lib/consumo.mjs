// Consumo estimado de energia e custo por bomba (tempo ligado × potência).
// Estimativa, não medição: a versão real troca a potência presumida por
// sensor de corrente e a tarifa ilustrativa pela conta de luz do sítio.
//
// Premissas provisórias (pesquisa 04, a confirmar em campo):
// - Poço: motor 1 HP (foto da caixa Ebara) ⇒ ~1,1 kW elétricos em operação
//   (eixo 0,75 kW ÷ rendimento). Corrente nominal da placa ainda desconhecida.
// - Irrigação: bomba ainda não comprada ⇒ potência desconhecida (null).
//   Sem potência, o módulo registra o tempo mas não inventa kWh/custo.
// - Tarifa ilustrativa de R$ 0,90/kWh (NÃO é a tarifa real da Coelba).
// - Desconto de irrigante de 73% (NE Grupo B) só dentro da janela e só
//   sobre TE+TUSD: o custo "com desconto" é o piso otimista, não a fatura.
//   Por isso o custo do dia sai como faixa [com desconto, sem desconto].
// Funções puras, sem relógio próprio: quem chama classifica o minuto como
// dentro/fora da janela tarifária (energySplit de lib/regras.mjs).

export const ENERGY_DEFAULTS = {
  pricePerKwhBrl: 0.9,
  priceProvisional: true,
  irrigantDiscountPercent: 73,
  // Potência elétrica presumida por bomba (kW); null = ainda desconhecida.
  powerKw: { well: 1.1, irrigation: null },
  powerProvisional: { well: true, irrigation: true },
};

const round = (v, places = 2) => Math.round(v * 10 ** places) / 10 ** places;

// Contador do dia (minutos ligados dentro/fora da janela), por bomba.
// A semente é simulada, como o histórico: representa o que já teria rodado
// hoje antes de abrir o painel. Na versão real vem dos ciclos persistidos.
export function seedEnergy() {
  return {
    simulated: true,
    pumps: {
      well: { insideMin: 42, outsideMin: 32 },
      irrigation: { insideMin: 0, outsideMin: 20 },
    },
  };
}

// Registra `minutes` de operação das bombas ligadas, classificados pela
// janela tarifária vigente. Muta e devolve o contador para encadear.
export function recordEnergy(energy, pumps, minutes, insideTariff) {
  if (!energy?.pumps || !(minutes > 0)) return energy;
  for (const [id, pump] of Object.entries(pumps ?? {})) {
    if (!pump?.on) continue;
    const counter = energy.pumps[id] ?? (energy.pumps[id] = { insideMin: 0, outsideMin: 0 });
    counter[insideTariff ? 'insideMin' : 'outsideMin'] += minutes;
  }
  return energy;
}

function estimatePump(counter, powerKw, config) {
  const insideMin = counter?.insideMin ?? 0;
  const outsideMin = counter?.outsideMin ?? 0;
  const runtimeMinToday = insideMin + outsideMin;
  if (!(powerKw > 0)) {
    return {
      powerKw: null, runtimeMinToday, insideMin, outsideMin,
      kwhToday: null, kwhInside: null, kwhOutside: null,
      costTodayBrl: null, costPerHourBrl: null,
      note: 'potência desconhecida (bomba ainda não comprada) — informar a placa para estimar',
    };
  }
  const kwh = (min) => powerKw * (min / 60);
  const kwhInside = kwh(insideMin);
  const kwhOutside = kwh(outsideMin);
  const price = config.pricePerKwhBrl;
  const discountFactor = 1 - config.irrigantDiscountPercent / 100;
  // Piso: desconto aplicado a todo o consumo dentro da janela (otimista,
  // pois nem toda a fatura é TE+TUSD). Teto: nenhum desconto.
  const costWithDiscount = price * (kwhOutside + kwhInside * discountFactor);
  const costWithoutDiscount = price * (kwhInside + kwhOutside);
  return {
    powerKw,
    runtimeMinToday, insideMin, outsideMin,
    kwhToday: round(kwhInside + kwhOutside, 3),
    kwhInside: round(kwhInside, 3),
    kwhOutside: round(kwhOutside, 3),
    costTodayBrl: { min: round(costWithDiscount), max: round(costWithoutDiscount) },
    costPerHourBrl: {
      insideWindow: round(powerKw * price * discountFactor),
      outsideWindow: round(powerKw * price),
    },
    // Referência reconciliada com a pesquisa 04: 100 h de poço a 1,1 kW
    // = 110 kWh ≈ R$ 99 sem desconto / ≈ R$ 27 com desconto de 73%.
    costPer100hBrl: {
      insideWindow: round(powerKw * 100 * price * discountFactor),
      outsideWindow: round(powerKw * 100 * price),
    },
  };
}

export function estimateEnergy(energy, config = ENERGY_DEFAULTS) {
  const pumps = {};
  for (const id of Object.keys(config.powerKw)) {
    pumps[id] = {
      ...estimatePump(energy?.pumps?.[id], config.powerKw[id], config),
      powerProvisional: config.powerProvisional?.[id] ?? true,
    };
  }
  const known = Object.values(pumps).filter((p) => p.kwhToday !== null);
  return {
    simulated: energy?.simulated ?? false,
    provisional: true,
    pricePerKwhBrl: config.pricePerKwhBrl,
    priceProvisional: config.priceProvisional,
    irrigantDiscountPercent: config.irrigantDiscountPercent,
    pumps,
    totals: {
      kwhToday: round(known.reduce((a, p) => a + p.kwhToday, 0), 3),
      costTodayBrl: {
        min: round(known.reduce((a, p) => a + p.costTodayBrl.min, 0)),
        max: round(known.reduce((a, p) => a + p.costTodayBrl.max, 0)),
      },
      pumpsWithoutPower: Object.entries(pumps)
        .filter(([, p]) => p.powerKw === null).map(([id]) => id),
    },
    assumptions: [
      'poço 1,1 kW presumido do motor 1 HP (confirmar corrente da placa)',
      'irrigação sem potência até a bomba ser comprada',
      'tarifa ilustrativa de R$ 0,90/kWh (substituir pela conta do sítio)',
      'custo mínimo supõe desconto de irrigante de 73% em toda a janela; máximo, sem desconto',
    ],
  };
}
