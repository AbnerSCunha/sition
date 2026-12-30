// Fonte (`source`) de comandos externos do Sition — trilha de auditoria.
//
// A validação de bomba/válvula (lib/bombas.mjs) já recusava source forjada
// nesses endpoints, mas os outros 37 pontos de escrita aceitavam
// `body.source` livre e gravavam direto no registro de eventos: dava para
// postar um modo/backup/tarifa com source "segurança", "boia" ou
// "automático" e fazer a ação parecer decisão interna do sistema, ou
// mandar um objeto/texto gigante e sujar o histórico e o CSV de eventos.
//
// Regra: pela API só entram fontes externas conhecidas (as que o painel e
// os clientes reais usam). Fontes internas são só do próprio sistema.
// Sem source = 'api' (compatibilidade). Nada aqui executa comando — só
// valida quem está pedindo, antes de qualquer rota de escrita rodar.

export const COMMAND_SOURCES = ['site', 'api', 'muse', 'teste', 'open-meteo', 'site-simulado'];
export const INTERNAL_SOURCES = ['boia', 'segurança', 'temporizador', 'modo', 'automático', 'sistema'];

// Devolve { source } limpa ou { error, status: 400 }.
export function parseCommandSource(body = {}) {
  const raw = body?.source;
  if (raw === undefined || raw === null || raw === '') return { source: 'api' };
  if (typeof raw !== 'string' || !COMMAND_SOURCES.includes(raw)) {
    return {
      error: `source inválida: use ${COMMAND_SOURCES.join(', ')} (fontes internas como ${INTERNAL_SOURCES.slice(0, 3).join('/')} não são aceitas pela API)`,
      status: 400,
    };
  }
  return { source: raw };
}

// Portão de toda escrita (POST/PATCH/DELETE): corpo precisa ser objeto JSON
// (array/texto/número não é comando) e a source precisa ser externa
// conhecida. Corpo ausente vira {} (DELETE sem corpo continua válido).
export function validateWriteBody(body) {
  if (body === undefined || body === null) return { source: 'api' };
  if (typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'corpo inválido: envie um objeto JSON', status: 400 };
  }
  return parseCommandSource(body);
}
