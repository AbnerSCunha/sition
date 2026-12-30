// Validação dos comandos diretos de bomba e válvula (POST /api/pumps/:id
// e POST /api/zones/:id) — os endpoints mais críticos do Sition.
// Antes eles aceitavam o corpo cru:
//  - `source` livre: desligar com source "boia"/"automático" não gerava
//    manualHold, e o automático religava o poço logo depois — furando a
//    regra "desligamento manual não é anulado pelo automático". Fontes
//    internas (boia, segurança, temporizador, modo, automático) só o
//    próprio sistema usa; pela API só entram fontes externas conhecidas.
//  - `durationMin` não numérico virava NaN em remainingMin e o
//    temporizador nunca disparava (só o tempo máximo salvava).
//  - `mode` aceitava qualquer texto e era gravado mesmo quando o comando
//    era bloqueado (409), mudando o estado num pedido que "falhou".
//  - válvula fazia Boolean(body.on): "false" (texto) abria a válvula e
//    corpo sem `on` fechava sem o cliente pedir.
// Aqui: on booleano obrigatório, duração inteira de 1 min até o limite da
// bomba, mode só auto/manual, source só da lista externa. Nada aqui liga
// ou desliga nada — só limpa o comando para o setPump decidir.

export const PUMP_MODES = ['auto', 'manual'];
export const COMMAND_SOURCES = ['site', 'api', 'muse', 'teste'];

function cleanSource(body) {
  if (body.source === undefined || body.source === null || body.source === '') {
    return { source: 'api' };
  }
  if (!COMMAND_SOURCES.includes(body.source)) {
    return { error: `source inválida: use ${COMMAND_SOURCES.join(', ')} (fontes internas como boia/segurança não são aceitas pela API)` };
  }
  return { source: body.source };
}

export function parsePumpCommand(body = {}, pump = {}) {
  if (typeof body.on !== 'boolean') {
    return { error: 'envie { "on": true } ou { "on": false }', status: 400 };
  }
  const { source, error: sourceError } = cleanSource(body);
  if (sourceError) return { error: sourceError, status: 400 };

  let durationMin = null;
  if (body.durationMin !== undefined && body.durationMin !== null) {
    const cap = Number(pump.maxRuntimeMin) > 0 ? Number(pump.maxRuntimeMin) : 60;
    if (!Number.isInteger(body.durationMin) || body.durationMin < 1 || body.durationMin > cap) {
      return { error: `durationMin inválido: inteiro entre 1 e ${cap} min (limite desta bomba)`, status: 400 };
    }
    durationMin = body.on ? body.durationMin : null;
  }

  let mode = null;
  if (body.mode !== undefined && body.mode !== null) {
    if (!PUMP_MODES.includes(body.mode)) {
      return { error: `mode inválido: use ${PUMP_MODES.join(' ou ')}`, status: 400 };
    }
    mode = body.mode;
  }

  return { command: { on: body.on, durationMin, mode, source } };
}

export function parseValveCommand(body = {}) {
  if (typeof body.on !== 'boolean') {
    return { error: 'envie { "on": true } para abrir ou { "on": false } para fechar a válvula', status: 400 };
  }
  const { source, error } = cleanSource(body);
  if (error) return { error, status: 400 };
  return { command: { on: body.on, source } };
}
