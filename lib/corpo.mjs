// Corpo das escritas (POST/PATCH/DELETE) do Sition — JSON válido, com teto.
//
// Antes, o servidor local fazia `JSON.parse` com catch virando `{}`:
// um corpo malformado (ou cortado no meio pela rede rural) era tratado
// como comando vazio — e comando vazio no reset do simulador APAGA o
// estado. Também não havia limite de tamanho: um POST gigante era
// acumulado inteiro na memória antes de qualquer validação.
//
// Regras:
// - corpo vazio/ausente continua válido ({}) — DELETE sem corpo;
// - JSON malformado = 400, nunca vira comando vazio;
// - acima de 256 KiB = 413 (o maior corpo legítimo é o backup, com
//   eventos limitados a 100 — muito abaixo disso);
// - corpo presente exige Content-Type application/json (ou +json):
//   pedido simples de outro site (text/plain, formulário) não vira
//   comando sem preflight — defesa contra CSRF enquanto a API do
//   simulado é pública e o CORS é aberto.

export const MAX_BODY_BYTES = 256 * 1024;

export function isJsonContentType(contentType) {
  if (typeof contentType !== 'string') return false;
  const media = contentType.split(';', 1)[0].trim().toLowerCase();
  return media === 'application/json' || media.endsWith('+json');
}

// contentType pode ser undefined quando não há corpo (DELETE sem corpo).
// Devolve { error, status } ou null quando o tipo está ok.
export function checkContentType(contentType, hasBody) {
  if (!hasBody) return null;
  if (isJsonContentType(contentType)) return null;
  return {
    error: 'Content-Type inválido: envie application/json',
    status: 415,
  };
}

// raw: string | Buffer | undefined/null (corpo cru do servidor local).
// Devolve { body } ou { error, status }.
export function parseJsonBody(raw) {
  if (raw === undefined || raw === null) return { body: {} };
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw), 'utf8');
  if (buf.length > MAX_BODY_BYTES) {
    return {
      error: `corpo grande demais: máximo de ${MAX_BODY_BYTES / 1024} KiB`,
      status: 413,
    };
  }
  const text = buf.toString('utf8');
  if (text.trim() === '') return { body: {} };
  try {
    return { body: JSON.parse(text) };
  } catch {
    return {
      error: 'corpo inválido: JSON malformado — nada foi executado',
      status: 400,
    };
  }
}
