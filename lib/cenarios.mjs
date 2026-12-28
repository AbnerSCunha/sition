// Simulador de cenários do Sition (só protótipo simulado — nenhum
// equipamento real). Serve para treinar/ver as proteções reagindo:
// - seca: reservatório baixo + solo seco; o poço automático deve encher
//   e a agenda não tem veto de solo.
// - sensor-travado: leitura de nível congelada e marcada inválida;
//   nenhuma bomba liga com leitura não confiável (pesquisa 02: falha de
//   sensor de nível ⇒ poço desliga + alerta; aqui bloqueia as duas,
//   porque a irrigação também depende do nível p/ não rodar seca).
// - queda-energia: central offline, bombas e válvulas desenergizadas;
//   nenhum comando liga bomba até a energia voltar (encerrar cenário).
// Encerrar (normal) restaura nível/solo/sinal de antes do cenário, mas
// NUNCA religa bomba nem reabre válvula: religar é ato explícito (o
// automático do poço pode voltar a encher se o nível estiver baixo,
// como na operação normal). Cenário não vai para o backup.

export const SCENARIOS = {
  normal: {
    label: 'Normal',
    description: 'Encerra o cenário e restaura nível/solo/sinal, sem religar bomba.',
  },
  seca: {
    label: 'Seca',
    description: 'Reservatório em 24% e solo seco (16%/20%): poço automático enche, agenda sem veto.',
  },
  'sensor-travado': {
    label: 'Sensor de nível travado',
    description: 'Leitura de nível congelada/inválida: bombas bloqueadas até o sensor voltar.',
  },
  'queda-energia': {
    label: 'Queda de energia',
    description: 'Central offline, bombas e válvulas desenergizadas; comando remoto não liga nada.',
  },
};

export const isValidScenario = (id) => Object.hasOwn(SCENARIOS, id);

export const freshScenario = () => ({ scenario: 'normal', setAt: null, source: null, snapshot: null });

export function scenarioSummary(scenarioState) {
  const current = isValidScenario(scenarioState?.scenario) ? scenarioState : freshScenario();
  return {
    scenario: current.scenario,
    label: SCENARIOS[current.scenario].label,
    description: SCENARIOS[current.scenario].description,
    active: current.scenario !== 'normal',
    simulated: true,
    setAt: current.setAt,
    source: current.source,
    catalog: Object.entries(SCENARIOS).map(([id, s]) => ({ id, label: s.label, description: s.description })),
  };
}

const snapshotOf = (state) => ({
  levelPercent: state.tank.levelPercent,
  soilPercent: state.soil.moisturePercent,
  layers: state.soil.layers.map((l) => l.percent),
  online: state.device.online,
  rssiDbm: state.device.rssiDbm,
  holds: Object.fromEntries(Object.entries(state.pumps).map(([id, p]) => [id, {
    manualHold: Boolean(p.manualHold), lockout: Boolean(p.lockout),
  }])),
});

// Desenergiza as saídas sem passar por setPump (não é desligamento
// manual nem lockout: é o cenário tirando a energia/leitura).
function outputsOff(state) {
  for (const pump of Object.values(state.pumps)) {
    pump.on = false;
    pump.runtimeSec = 0;
    pump.remainingMin = null;
  }
  state.flow.litersPerMinute = 0;
}

// Aplica { scenario } no estado simulado. Devolve { ok, summary, message }
// ou { error, status } (o chamador responde 400). Quem registra o evento
// é o chamador, como nos modos.
export function applyScenario(state, body, now = Date.now()) {
  const id = body?.scenario;
  if (!isValidScenario(id)) {
    return { error: `cenário inválido: use ${Object.keys(SCENARIOS).join(', ')}`, status: 400 };
  }
  if (!state.scenarioState) state.scenarioState = freshScenario();
  const source = typeof body.source === 'string' ? body.source : 'api';

  if (id === 'normal') {
    const snap = state.scenarioState.snapshot;
    outputsOff(state);
    if (snap) {
      state.tank.levelPercent = snap.levelPercent;
      state.soil.moisturePercent = snap.soilPercent;
      state.soil.layers.forEach((l, i) => { if (snap.layers[i] != null) l.percent = snap.layers[i]; });
      state.device.rssiDbm = snap.rssiDbm;
      for (const [pumpId, hold] of Object.entries(snap.holds)) {
        if (state.pumps[pumpId]) Object.assign(state.pumps[pumpId], hold);
      }
    }
    state.device.online = true;
    state.tank.sensorStatus = 'ok';
    state.tank.highFloat = state.tank.levelPercent >= 95;
    state.tank.lowFloat = state.tank.levelPercent <= 15;
    state.scenarioState = { ...freshScenario(), setAt: new Date(now).toISOString(), source };
    return {
      ok: true,
      summary: scenarioSummary(state.scenarioState),
      message: 'Cenário encerrado: nível/solo/sinal restaurados, bombas seguem desligadas.',
    };
  }

  // Trocar de cenário sem encerrar mantém o snapshot original.
  if (state.scenarioState.scenario === 'normal' || !state.scenarioState.snapshot) {
    state.scenarioState.snapshot = snapshotOf(state);
  }
  outputsOff(state);
  state.device.online = true;
  state.tank.sensorStatus = 'ok';

  if (id === 'seca') {
    state.tank.levelPercent = 24;
    state.tank.highFloat = false;
    state.tank.lowFloat = false;
    state.soil.moisturePercent = 16;
    state.soil.layers.forEach((l, i) => { l.percent = i === 0 ? 16 : 20; });
  } else if (id === 'sensor-travado') {
    // Leitura plausível, porém congelada: o perigo é parecer normal.
    state.tank.levelPercent = 62;
    state.tank.highFloat = false;
    state.tank.lowFloat = false;
    state.tank.sensorStatus = 'travado';
  } else if (id === 'queda-energia') {
    state.device.online = false;
    for (const zone of state.zones) zone.valveOn = false;
  }

  state.scenarioState = {
    scenario: id,
    setAt: new Date(now).toISOString(),
    source,
    snapshot: state.scenarioState.snapshot,
  };
  return {
    ok: true,
    summary: scenarioSummary(state.scenarioState),
    message: `Cenário simulado ativo: ${SCENARIOS[id].label}. ${SCENARIOS[id].description}`,
  };
}

// Motivo para não ligar bomba neste estado, ou null. Vale para qualquer
// origem (manual, API, automático): sem energia/leitura, não liga.
export function scenarioPumpBlock(state) {
  if (state.device && state.device.online === false) {
    return 'central offline (queda de energia simulada): nenhuma bomba liga até a energia voltar';
  }
  if (state.tank?.sensorStatus && state.tank.sensorStatus !== 'ok') {
    return 'sensor de nível travado/inválido: bombas bloqueadas até a leitura voltar a ser confiável';
  }
  return null;
}

// Como o tick da simulação deve se comportar no cenário vigente.
export function scenarioTick(state) {
  const id = state.scenarioState?.scenario;
  return {
    powerOutage: id === 'queda-energia' || state.device?.online === false,
    freezeLevel: id === 'sensor-travado' || (state.tank?.sensorStatus && state.tank.sensorStatus !== 'ok'),
    soilDryFactor: id === 'seca' ? 5 : 1,
  };
}
