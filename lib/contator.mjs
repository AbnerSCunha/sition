// Divergência comando × feedback do contator (simulado hoje; contato
// auxiliar real no ESP32 depois — pesquisa 03). O ESP32 só *pede*: quem
// liga a bomba é o contator, e o contato auxiliar dele diz se fechou.
//
// Falhas modeladas por bomba:
// - colado: contato de potência soldado — feedback ligado mesmo com o
//   comando desligado. O ESP32 NÃO consegue desligar: alerta crítico
//   para abrir o disjuntor/seccionadora e lockout (sem religamento).
// - nao-fecha: comando ligado e feedback desligado (bobina aberta,
//   comando interrompido) — corta o comando e lockout, para não ficar
//   tentando partida repetida.
// - termico / dr: proteção desarmada (relé térmico / DR) — estado
//   visível mesmo com a bomba desligada, bloqueia ligar até rearmar
//   (no hardware, rearme manual após conferir a causa; nunca automático).
//
// Contator responde em fração de segundo; no simulador 1 tick = 1 min,
// então a divergência confirma no primeiro tick em que aparece. No
// firmware real, usar carência de poucos segundos após o comando.

export const CONTACTOR_FAULTS = ['colado', 'nao-fecha', 'termico', 'dr'];

const freshOne = () => ({ fault: null, condition: null, sinceMin: 0, lastIncident: null });

export const freshContactors = () => ({ well: freshOne(), irrigation: freshOne() });

// Feedback do contato auxiliar dada a falha simulada (sem falha, segue
// o comando). Proteção desarmada mantém o circuito aberto.
export function contactorFeedback(fault, commandedOn) {
  if (fault === 'colado') return true;
  if (fault === 'nao-fecha' || fault === 'termico' || fault === 'dr') return false;
  return Boolean(commandedOn);
}

const LABELS = {
  'ligado-sem-comando': 'feedback ligado com comando desligado — provável contato colado',
  'comandado-sem-feedback': 'comando ligado sem feedback do contator — contator não fechou',
  'termico-desarmado': 'relé térmico desarmado',
  'dr-desarmado': 'DR desarmado',
};

export function contactorCondition(fault, commandedOn) {
  if (fault === 'termico') return 'termico-desarmado';
  if (fault === 'dr') return 'dr-desarmado';
  const feedback = contactorFeedback(fault, commandedOn);
  if (feedback && !commandedOn) return 'ligado-sem-comando';
  if (!feedback && commandedOn) return 'comandado-sem-feedback';
  return null;
}

// Falha diagnosticada bloqueia ligar (409): religar sobre contato
// colado, contator que não fecha ou proteção desarmada só piora.
export function contactorStartBlock(contactors, pumpId) {
  const fault = contactors?.[pumpId]?.fault;
  if (!fault) return null;
  return {
    colado: 'contato do contator colado: abra o disjuntor e confira o contator antes de religar',
    'nao-fecha': 'contator não fechou na última partida: confira bobina/comando antes de religar',
    termico: 'relé térmico desarmado: confira a causa (sobrecarga) e rearme manualmente',
    dr: 'DR desarmado: confira fuga/curto e rearme manualmente',
  }[fault] || 'falha de contator/proteção ativa';
}

// Avança os detectores um tick. Devolve ações novas:
// { pumpId, condition, message, action } com action
// 'desligar-e-lockout' (comando ligado sem feedback/proteção) ou
// 'lockout' (colado: comando já desligado, quem desliga é o disjuntor).
export function evaluateContactors(contactors, pumps, dtMin = 1, now = Date.now()) {
  const actions = [];
  for (const [pumpId, pump] of Object.entries(pumps)) {
    const c = contactors[pumpId] || (contactors[pumpId] = freshOne());
    const condition = contactorCondition(c.fault, pump.on);
    if (!condition) {
      if (c.condition) {
        c.lastIncident = { condition: c.condition, at: new Date(now).toISOString() };
      }
      c.condition = null;
      c.sinceMin = 0;
      continue;
    }
    const isNew = c.condition !== condition;
    if (isNew) {
      if (c.condition) c.lastIncident = { condition: c.condition, at: new Date(now).toISOString() };
      c.condition = condition;
      c.sinceMin = 0;
    }
    c.sinceMin += dtMin;
    if (isNew) {
      actions.push({
        pumpId,
        condition,
        message: `${pump.label}: ${LABELS[condition]}`,
        action: pump.on ? 'desligar-e-lockout' : 'lockout',
      });
    }
  }
  return actions;
}

export function contactorSummary(contactors, pumps) {
  const out = {};
  for (const [pumpId, pump] of Object.entries(pumps || {})) {
    const c = contactors?.[pumpId] || freshOne();
    const condition = contactorCondition(c.fault, pump.on);
    out[pumpId] = {
      commandedOn: Boolean(pump.on),
      feedbackOn: contactorFeedback(c.fault, pump.on),
      fault: c.fault,
      condition,
      status: condition || 'ok',
      message: condition ? LABELS[condition] : null,
      sinceMin: condition ? c.sinceMin : 0,
      lastIncident: c.lastIncident,
    };
  }
  return out;
}

// Só simulador: injeta/limpa falha de contator/proteção para treino.
// { pump, fault } ou { pump, clear: true } ou { clear: true } (todas).
export function parseContactorSimRequest(body) {
  const pump = body?.pump;
  if (body?.clear === true && !pump) return { clearAll: true };
  if (!['well', 'irrigation'].includes(pump)) {
    return { error: 'pump inválida: use "well" ou "irrigation"' };
  }
  if (body?.clear === true) return { pump, fault: null };
  if (!CONTACTOR_FAULTS.includes(body?.fault)) {
    return { error: `fault inválida: use ${CONTACTOR_FAULTS.join(', ')} (ou { clear: true })` };
  }
  return { pump, fault: body.fault };
}
