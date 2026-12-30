// Cabeçalhos de segurança do Sition (painel + API).
//
// O furo que isto fecha: o servidor local respondia
// `Access-Control-Allow-Origin: *` em toda a API. Com isso, qualquer
// site aberto no navegador do Abner podia fazer fetch JSON (com
// preflight aprovado pelo `*`) para http://localhost:3333 e comandar
// as bombas — a exigência de Content-Type JSON (lib/corpo.mjs) só
// barra pedido simples, não pedido com preflight liberado. O painel é
// da mesma origem e a Muse chama a API pelo servidor: ninguém legítimo
// precisa de CORS. Sem cabeçalho CORS, o navegador barra a leitura e a
// escrita cross-origin; chamadas servidor-a-servidor (com token, quando
// houver) não são afetadas, porque CORS é regra de navegador.
//
// CSP: o painel é um HTML único com script/style inline e handlers
// inline, fonte Inter do Google Fonts e clima do Open-Meteo — a
// política libera exatamente isso e nada mais (sem objeto, sem base
// trocada, sem ser embutido em iframe de outro site: clickjacking num
// painel que liga bomba não é aceitável).
// Cache-Control no-store na API: estado de bomba/nível nunca pode vir
// de cache de navegador/proxy — leitura velha fingindo ser atual é
// risco operacional, não só de segurança.

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self' https://api.open-meteo.com",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

// Cabeçalhos comuns a painel e API.
export const SECURITY_HEADERS = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

// API: além dos comuns, nunca cachear estado/comando.
export const API_HEADERS = {
  ...SECURITY_HEADERS,
  'Cache-Control': 'no-store',
};

// Aplica num res estilo Node/Vercel (setHeader). Nunca emite CORS:
// ausência do cabeçalho é a decisão (mesma origem apenas).
export function applyHeaders(res, headers) {
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
}
