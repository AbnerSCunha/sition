// Recarga do reservatório: quanto falta p/ encher e, com a vazão do poço
// informada (lib/captacao.mjs), em quanto tempo chega ao alvo de parada
// automática. Sem vazão medida nenhum tempo é inventado — só os litros
// que faltam. Se a irrigação estiver tirando água ao mesmo tempo, a conta
// é pelo fluxo líquido (poço − zonas abertas); líquido ≤ 0 = não enche
// enquanto regar. Sensor de nível inválido/travado: nenhuma estimativa.
// Função pura com relógio injetado.
const round1 = (v) => Math.round(v * 10) / 10;

export function tankRecharge({ tank = {}, wellPump = {}, flowLitersPerSecond = null,
  irrigationFlowLpm = 0, irrigationOn = false, nowMs = Date.now() } = {}) {
  const capacity = Number(tank.capacityLiters) || 0;
  const level = Math.min(100, Math.max(0, Number(tank.levelPercent) || 0));
  const targetPercent = Math.min(100, Math.max(0,
    Number(wellPump.autoStopAtPercent) || 95));
  const autoStartBelowPercent = Number(wellPump.autoStartBelowPercent) || 35;
  const currentLiters = Math.round((capacity * level) / 100);
  const targetLiters = Math.round((capacity * targetPercent) / 100);
  const litersToTarget = Math.max(0, targetLiters - currentLiters);
  const flowLpm = flowLitersPerSecond > 0 ? round1(flowLitersPerSecond * 60) : null;
  const drainLpm = irrigationOn ? Math.max(0, Number(irrigationFlowLpm) || 0) : 0;
  const netFlowLpm = flowLpm == null ? null : round1(flowLpm - drainLpm);
  const sensorOk = !tank.sensorStatus || tank.sensorStatus === 'ok';

  let status;
  if (!sensorOk) status = 'sensor-invalido';
  else if (litersToTarget === 0) status = 'cheio';
  else if (flowLpm == null) status = 'sem-vazao';
  else if (wellPump.lockout) status = 'bloqueado';
  else if (wellPump.on && netFlowLpm <= 0) status = 'nao-enchendo';
  else if (wellPump.on) status = 'enchendo';
  else if (wellPump.manualHold) status = 'manual-desligado';
  else if (level <= autoStartBelowPercent) status = 'deveria-encher';
  else status = 'aguardando-nivel';

  // Tempo só quando há vazão e o nível é confiável; se o poço está
  // desligado é o tempo de bomba necessária, não uma previsão de relógio.
  const minutesToTarget = sensorOk && litersToTarget > 0 && netFlowLpm > 0
    ? Math.ceil(litersToTarget / netFlowLpm) : null;
  const etaAt = status === 'enchendo' && minutesToTarget != null
    ? new Date(nowMs + minutesToTarget * 60000).toISOString() : null;

  const note = {
    'sensor-invalido': 'sensor de nível inválido/travado — sem estimativa de recarga até a leitura voltar',
    'cheio': `reservatório no alvo de ${targetPercent}% (parada automática do poço)`,
    'sem-vazao': 'sem vazão do poço medida, só os litros que faltam são mostrados — medir com balde cronometrado (checklist de campo)',
    'bloqueado': 'poço em lockout de segurança — recarga só após liberar a proteção',
    'nao-enchendo': 'irrigação tirando tanto quanto o poço repõe (fluxo líquido ≤ 0) — nível não sobe enquanto regar',
    'enchendo': 'tempo estimado pela vazão informada do poço, descontando a irrigação ligada',
    'manual-desligado': 'poço desligado na mão (manualHold) — automático não religa; tempo é de bomba necessária se ligar',
    'deveria-encher': `nível abaixo de ${autoStartBelowPercent}% e poço desligado — automático deveria ter ligado; conferir modo/proteções`,
    'aguardando-nivel': `poço liga sozinho abaixo de ${autoStartBelowPercent}%; tempo mostrado é de bomba necessária p/ chegar ao alvo`,
  }[status];

  return {
    targetPercent, autoStartBelowPercent, currentLiters, targetLiters,
    litersToTarget, flowLitersPerMinute: flowLpm, drainLitersPerMinute: drainLpm,
    netFlowLitersPerMinute: netFlowLpm, minutesToTarget, etaAt, status, note,
  };
}
