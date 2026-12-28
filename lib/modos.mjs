// Modos de operação do Sition (simulado hoje; firmware/MQTT depois).
// Funções puras: decidem o que cada modo bloqueia. Não comandam hardware —
// quem corta/liga bomba continua sendo setPump com as regras de segurança.
//
// Semântica (decisão do loop, 2026-12-27):
// - normal: tudo como sempre.
// - chuva: suspende a irrigação (programada e manual); o poço segue
//   enchendo o reservatório no automático. Pensado para chuva prevista/
//   recente — regar seria desperdício. Costuma ter prazo (ex.: 24h).
// - ferias: suspende a irrigação por tempo indeterminado (ou até a data
//   de volta); o poço mantém o reservatório cheio. Não é "desligar tudo":
//   reservatório parado por semanas é pior que cheio e monitorado.
// - pausa: pausa geral — nenhuma bomba liga (nem automático) até voltar
//   ao normal. Para manutenção/viagem longa/emergência. Ativar desliga
//   o que estiver ligado (desligar é sempre o lado seguro).
// Para regar/ligar fora do modo, o operador volta ao normal antes:
// um passo explícito, sem override escondido.

export const MODES = {
  normal: { label: 'Normal', blocks: [] },
  chuva: { label: 'Modo chuva', blocks: ['irrigation'] },
  ferias: { label: 'Modo férias', blocks: ['irrigation'] },
  pausa: { label: 'Pausa geral', blocks: ['well', 'irrigation'] },
};

export const isValidMode = (mode) => Object.hasOwn(MODES, mode);

export const freshMode = () => ({ mode: 'normal', until: null, setAt: null, source: null });

// Valida um pedido de troca de modo. Aceita { mode, until?, durationHours? }.
// Devolve { modeState } ou { error } (o chamador responde 400).
export function parseModeRequest(body, now = Date.now()) {
  const mode = body?.mode;
  if (!isValidMode(mode)) {
    return { error: `modo inválido: use ${Object.keys(MODES).join(', ')}` };
  }
  let until = null;
  if (body.until != null) {
    const t = Date.parse(body.until);
    if (!Number.isFinite(t)) return { error: 'until inválido: envie data/hora ISO' };
    if (t <= now) return { error: 'until já passou: escolha um prazo no futuro' };
    until = new Date(t).toISOString();
  } else if (body.durationHours != null) {
    const h = Number(body.durationHours);
    if (!Number.isFinite(h) || h <= 0 || h > 24 * 90) {
      return { error: 'durationHours inválido: entre 0 e 2160 horas (90 dias)' };
    }
    until = new Date(now + h * 3600_000).toISOString();
  }
  if (mode === 'normal') until = null; // normal não expira
  return {
    modeState: {
      mode,
      until,
      setAt: new Date(now).toISOString(),
      source: typeof body.source === 'string' ? body.source : 'api',
    },
  };
}

// Modo vigente: prazo vencido volta ao normal (expired=true uma vez,
// para o chamador registrar o evento e persistir a volta).
export function effectiveMode(modeState, now = Date.now()) {
  const current = isValidMode(modeState?.mode) ? modeState : freshMode();
  if (current.mode !== 'normal' && current.until && Date.parse(current.until) <= now) {
    return { ...freshMode(), expiredFrom: current.mode, expired: true };
  }
  return { ...current, expired: false };
}

export function modeBlocks(modeState, pumpId, now = Date.now()) {
  const eff = effectiveMode(modeState, now);
  return MODES[eff.mode].blocks.includes(pumpId) ? eff : null;
}

export function modeSummary(modeState, now = Date.now()) {
  const eff = effectiveMode(modeState, now);
  return {
    mode: eff.mode,
    label: MODES[eff.mode].label,
    blocks: [...MODES[eff.mode].blocks],
    until: eff.until,
    setAt: eff.setAt,
    source: eff.source,
  };
}

// Motivo para a agenda inteligente segurar a rega, ou null.
export function modeAgendaReason(modeState, now = Date.now()) {
  const eff = effectiveMode(modeState, now);
  if (!MODES[eff.mode].blocks.includes('irrigation')) return null;
  const untilTxt = eff.until
    ? ` até ${new Date(eff.until).toLocaleString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`
    : '';
  return `${MODES[eff.mode].label.toLowerCase()} ativo${untilTxt} — irrigação suspensa`;
}
