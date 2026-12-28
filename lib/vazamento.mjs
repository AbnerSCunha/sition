// Detecção de vazamento/falha de fluxo do Sition (simulado hoje; sensor
// de fluxo real no ESP32 depois). Detector com persistência: um pico
// isolado não confirma nada — a condição precisa se manter por minutos
// (tempo simulado hoje, 1 tick = 1 min; no hardware, minutos reais).
//
// Condições, em ordem de gravidade:
// - fluxo-excessivo: irrigação ligada e vazão muito acima da esperada
//   das zonas abertas (>150% e >+5 L/min) por ≥2 min ⇒ provável
//   rompimento de tubulação. Ação: desligar a irrigação (lockout).
// - sem-fluxo: irrigação ligada e vazão ~0 por ≥2 min ⇒ bomba seca,
//   válvula fechada, filtro entupido ou sensor morto. Ação: desligar
//   a irrigação (lockout) — rodar seca danifica a bomba.
// - vazamento: vazão >0,5 L/min com as duas bombas desligadas por
//   ≥2 min ⇒ vazamento ou sensor preso. Sem bomba para desligar:
//   alerta crítico + estimativa do volume perdido.
// - fluxo-baixo: vazão <50% da esperada por ≥5 min ⇒ entupimento
//   parcial. Só alerta, não desliga (a rega ainda entrega água).
//
// Antes de confirmar, o estado é "suspeita" (alerta de atenção).
// Confirmado fica registrado como último incidente mesmo depois de a
// condição sumir (ex.: a própria ação desligou a bomba e o fluxo zerou).

export const FLOW_EPSILON_LPM = 0.5;
export const CONFIRM_MIN = 2;
export const LOW_FLOW_CONFIRM_MIN = 5;
export const EXCESS_RATIO = 1.5;
export const EXCESS_MIN_LPM = 5;
export const LOW_RATIO = 0.5;

export const freshLeakDetector = () => ({
  condition: null,      // condição em observação/confirmada
  sinceMin: 0,          // há quantos minutos a condição se mantém
  confirmed: false,
  lostLitersEstimate: 0,
  lastIncident: null,   // { condition, lostLitersEstimate, at }
  flowOverrideLpm: null, // só simulador: força a leitura do sensor
});

const LABELS = {
  'fluxo-excessivo': 'Fluxo muito acima do esperado — provável rompimento de tubulação',
  'sem-fluxo': 'Irrigação ligada sem fluxo — bomba seca, válvula fechada ou filtro entupido',
  'vazamento': 'Fluxo com as bombas desligadas — provável vazamento',
  'fluxo-baixo': 'Fluxo bem abaixo do esperado — possível entupimento parcial',
};

function detectCondition({ flowLpm, irrigationOn, wellOn, expectedFlowLpm }) {
  if (irrigationOn && expectedFlowLpm > 0 &&
      flowLpm > Math.max(expectedFlowLpm * EXCESS_RATIO, expectedFlowLpm + EXCESS_MIN_LPM)) {
    return 'fluxo-excessivo';
  }
  if (irrigationOn && flowLpm <= FLOW_EPSILON_LPM) return 'sem-fluxo';
  if (!irrigationOn && !wellOn && flowLpm > FLOW_EPSILON_LPM) return 'vazamento';
  if (irrigationOn && expectedFlowLpm > 0 && flowLpm < expectedFlowLpm * LOW_RATIO) {
    return 'fluxo-baixo';
  }
  return null;
}

const confirmAfter = (condition) =>
  condition === 'fluxo-baixo' ? LOW_FLOW_CONFIRM_MIN : CONFIRM_MIN;

// Avança o detector um passo. sample: { flowLpm, irrigationOn, wellOn,
// expectedFlowLpm }; dtMin: minutos decorridos neste passo.
// Devolve { status, action, newlyConfirmed, message } — action é
// 'desligar-irrigacao' só no passo em que confirma condição perigosa.
export function evaluateLeak(detector, sample, dtMin = 1, now = Date.now()) {
  const flow = Number.isFinite(sample.flowLpm) ? sample.flowLpm : 0;
  const expected = Number.isFinite(sample.expectedFlowLpm) ? sample.expectedFlowLpm : 0;
  const condition = detectCondition({ ...sample, flowLpm: flow, expectedFlowLpm: expected });

  if (!condition) {
    if (detector.confirmed && detector.condition) {
      detector.lastIncident = {
        condition: detector.condition,
        lostLitersEstimate: Math.round(detector.lostLitersEstimate),
        at: new Date(now).toISOString(),
      };
    }
    detector.condition = null;
    detector.sinceMin = 0;
    detector.confirmed = false;
    detector.lostLitersEstimate = 0;
    return { status: 'ok', action: null, newlyConfirmed: false, message: null };
  }

  if (detector.condition !== condition) {
    // Troca direta de condição confirmada (ex.: rompimento desliga a
    // bomba e o fluxo restante vira vazamento) preserva o incidente.
    if (detector.confirmed && detector.condition) {
      detector.lastIncident = {
        condition: detector.condition,
        lostLitersEstimate: Math.round(detector.lostLitersEstimate),
        at: new Date(now).toISOString(),
      };
    }
    detector.condition = condition;
    detector.sinceMin = 0;
    detector.confirmed = false;
    detector.lostLitersEstimate = 0;
  }
  detector.sinceMin += dtMin;
  if (condition === 'vazamento') detector.lostLitersEstimate += flow * dtMin;
  if (condition === 'fluxo-excessivo') {
    detector.lostLitersEstimate += Math.max(0, flow - expected) * dtMin;
  }

  const wasConfirmed = detector.confirmed;
  detector.confirmed = detector.sinceMin >= confirmAfter(condition);
  const newlyConfirmed = detector.confirmed && !wasConfirmed;
  const action = newlyConfirmed &&
    (condition === 'fluxo-excessivo' || condition === 'sem-fluxo')
    ? 'desligar-irrigacao' : null;

  return {
    status: detector.confirmed ? condition : 'suspeita',
    condition,
    action,
    newlyConfirmed,
    message: LABELS[condition],
  };
}

export function leakSummary(detector) {
  if (!detector) return { status: 'ok', condition: null, confirmed: false, sinceMin: 0, lostLitersEstimate: 0, lastIncident: null, simulatedFlowLpm: null };
  return {
    status: detector.confirmed ? detector.condition : detector.condition ? 'suspeita' : 'ok',
    condition: detector.condition,
    confirmed: detector.confirmed,
    sinceMin: detector.sinceMin,
    message: detector.condition ? LABELS[detector.condition] : null,
    lostLitersEstimate: Math.round(detector.lostLitersEstimate),
    lastIncident: detector.lastIncident,
    simulatedFlowLpm: detector.flowOverrideLpm,
    rules: {
      confirmMin: CONFIRM_MIN,
      lowFlowConfirmMin: LOW_FLOW_CONFIRM_MIN,
      excessRatio: EXCESS_RATIO,
      lowRatio: LOW_RATIO,
    },
  };
}

// Só simulador: força a leitura do sensor de fluxo para treinar o
// detector sem hardware. { litersPerMinute } ou { clear: true }.
export function parseFlowSimRequest(body) {
  if (body?.clear === true) return { flowOverrideLpm: null };
  const flow = Number(body?.litersPerMinute);
  if (!Number.isFinite(flow) || flow < 0 || flow > 200) {
    return { error: 'litersPerMinute inválido: vazão simulada entre 0 e 200 L/min (ou { clear: true })' };
  }
  return { flowOverrideLpm: Math.round(flow * 10) / 10 };
}
