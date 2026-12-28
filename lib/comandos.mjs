// Idempotência e expiração de comandos do Sition (simulado hoje; MQTT depois).
//
// Por quê: rede rural cai e cliente repete o pedido. Sem isto, um "liga por
// 20 min" repetido reinicia o temporizador, um POST de programação repetido
// cria duas programações, e um comando atrasado na fila (ex.: MQTT retido)
// pode ligar bomba muito depois do contexto em que foi pedido.
//
// Contrato (campos opcionais no corpo de qualquer comando POST):
// - commandId: identificador único do cliente (UUID recomendado). Repetir o
//   MESMO commandId com o MESMO pedido devolve o resultado original com
//   duplicate:true, sem executar de novo. Mesmo commandId com pedido
//   DIFERENTE = 409 (erro do cliente, nunca executa).
// - expiresAt (ISO) ou expiresInSec (1–300): depois do prazo o comando é
//   recusado com 410 e NÃO executa. Prazo máximo de 5 min: comando de bomba
//   velho não é comando, é risco. Sem prazo, executa como antes
//   (compatibilidade com painel/cliente atual).
// Registro em memória (protótipo): guarda os últimos comandos por 24h.
// Na versão com servidor, isto vira tabela com commandId único (ledger).

export const COMMAND_TTL_MS = 24 * 3600_000;
export const COMMAND_MAX_AGE_MS = 5 * 60_000;
export const COMMAND_REGISTRY_MAX = 200;

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/;

export const freshCommandRegistry = () => new Map();

// Impressão digital do pedido: o que define "mesmo comando". Exclui os
// próprios campos de idempotência/expiração (repetir com novo expiresAt
// continua sendo o mesmo comando).
export function commandFingerprint(target, body) {
  const { commandId, expiresAt, expiresInSec, ...rest } = body || {};
  const sorted = Object.fromEntries(Object.entries(rest).sort(([a], [b]) => a.localeCompare(b)));
  return `${target}:${JSON.stringify(sorted)}`;
}

// Valida commandId/expiração. Devolve { commandId, expiresAt } ou
// { error, status } (400 inválido, 410 expirado).
export function parseCommand(body, now = Date.now()) {
  let commandId = null;
  if (body?.commandId != null) {
    if (typeof body.commandId !== 'string' || !ID_RE.test(body.commandId)) {
      return { error: 'commandId inválido: 8–128 caracteres [A-Za-z0-9._-], começando com letra ou número (UUID recomendado)', status: 400 };
    }
    commandId = body.commandId;
  }
  let expiresAt = null;
  if (body?.expiresAt != null && body?.expiresInSec != null) {
    return { error: 'envie expiresAt OU expiresInSec, não os dois', status: 400 };
  }
  if (body?.expiresAt != null) {
    const t = Date.parse(body.expiresAt);
    if (!Number.isFinite(t)) return { error: 'expiresAt inválido: envie data/hora ISO', status: 400 };
    expiresAt = t;
  } else if (body?.expiresInSec != null) {
    const s = Number(body.expiresInSec);
    if (!Number.isFinite(s) || s < 1 || s > COMMAND_MAX_AGE_MS / 1000) {
      return { error: `expiresInSec inválido: entre 1 e ${COMMAND_MAX_AGE_MS / 1000} segundos`, status: 400 };
    }
    expiresAt = now + s * 1000;
  }
  if (expiresAt != null) {
    if (expiresAt <= now) {
      return { error: 'comando expirado: não executado (peça de novo se ainda quiser)', status: 410, expired: true, commandId };
    }
    if (expiresAt - now > COMMAND_MAX_AGE_MS) {
      return { error: `expiresAt longe demais: comando vale no máximo ${COMMAND_MAX_AGE_MS / 60_000} min`, status: 400 };
    }
  }
  return { commandId, expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null };
}

function prune(registry, now) {
  for (const [id, entry] of registry) {
    if (now - entry.at > COMMAND_TTL_MS) registry.delete(id);
  }
  while (registry.size > COMMAND_REGISTRY_MAX) {
    registry.delete(registry.keys().next().value); // mais antigo primeiro
  }
}

// Executa `execute()` no máximo uma vez por commandId.
// Devolve { status, body, duplicate } pronto para a rota responder.
// Sem commandId: valida expiração e executa (comportamento atual).
export function runCommand(registry, target, body, execute, now = Date.now()) {
  const parsed = parseCommand(body, now);
  if (parsed.error) return { status: parsed.status, body: { error: parsed.error, ...(parsed.expired ? { expired: true } : {}) }, duplicate: false };
  const { commandId } = parsed;
  if (!commandId) {
    const r = execute();
    return { status: r.status ?? 200, body: r.body, duplicate: false };
  }
  prune(registry, now);
  const fingerprint = commandFingerprint(target, body);
  const seen = registry.get(commandId);
  if (seen) {
    if (seen.fingerprint !== fingerprint) {
      return { status: 409, body: { error: 'commandId já usado para outro comando: gere um commandId novo', commandId }, duplicate: false };
    }
    return { status: seen.status, body: { ...structuredClone(seen.body), duplicate: true, commandId }, duplicate: true };
  }
  const r = execute();
  const status = r.status ?? 200;
  // Só registra sucesso: bloqueio/erro pode ser corrigido (abrir válvula,
  // sair do modo pausa…) e reenviado com o mesmo commandId.
  if (status < 400) {
    registry.set(commandId, { fingerprint, status, body: structuredClone(r.body), at: now });
    prune(registry, now);
  }
  return { status, body: { ...r.body, commandId }, duplicate: false };
}

export const commandRegistrySummary = (registry, now = Date.now()) => {
  prune(registry, now);
  return { remembered: registry.size, ttlHours: COMMAND_TTL_MS / 3600_000, maxAgeMin: COMMAND_MAX_AGE_MS / 60_000 };
};
