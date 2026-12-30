import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTENT_SECURITY_POLICY, SECURITY_HEADERS, API_HEADERS, applyHeaders } from './lib/cabecalhos.mjs';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// CSP libera só o que o painel usa: inline próprio, Inter, Open-Meteo.
for (const frag of ["default-src 'self'", "object-src 'none'", "base-uri 'none'",
  "frame-ancestors 'none'", 'https://fonts.googleapis.com',
  'https://fonts.gstatic.com', 'https://api.open-meteo.com']) {
  ok(CONTENT_SECURITY_POLICY.includes(frag), `CSP contém ${frag}`);
}
ok(!CONTENT_SECURITY_POLICY.includes('*'), 'CSP sem curinga');
ok(!/unsafe-eval/.test(CONTENT_SECURITY_POLICY), 'CSP sem unsafe-eval');

// Cabeçalhos comuns + API sem cache.
ok(SECURITY_HEADERS['X-Content-Type-Options'] === 'nosniff', 'nosniff');
ok(SECURITY_HEADERS['X-Frame-Options'] === 'DENY', 'sem iframe alheio');
ok(SECURITY_HEADERS['Referrer-Policy'] === 'no-referrer', 'sem referrer');
ok(API_HEADERS['Cache-Control'] === 'no-store', 'API nunca cacheada');
ok(API_HEADERS['Content-Security-Policy'] === CONTENT_SECURITY_POLICY, 'API com a mesma CSP');

// Nenhum CORS: é a ausência que barra o site alheio no navegador.
for (const headers of [SECURITY_HEADERS, API_HEADERS]) {
  ok(!Object.keys(headers).some((k) => k.toLowerCase().startsWith('access-control')),
    'sem cabeçalho CORS');
}
const applied = {};
applyHeaders({ setHeader: (k, v) => { applied[k] = v; } }, API_HEADERS);
ok(applied['Cache-Control'] === 'no-store' && !('Access-Control-Allow-Origin' in applied),
  'applyHeaders aplica sem CORS');

// O furo original não pode voltar: servidor local sem CORS curinga e
// os três pontos de saída (server, API Vercel, vercel.json) usando a lib.
const server = readFileSync(new URL('./server.mjs', import.meta.url), 'utf8');
const api = readFileSync(new URL('./api/index.js', import.meta.url), 'utf8');
const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8'));
ok(!server.includes('Access-Control-Allow-Origin'), 'server.mjs sem CORS');
ok(server.includes("from './lib/cabecalhos.mjs'"), 'server.mjs usa a lib');
ok(api.includes("from '../lib/cabecalhos.mjs'"), 'api/index.js usa a lib');
ok(api.includes('applyHeaders(res, API_HEADERS)'), 'API aplica cabeçalhos em toda resposta');
const vercelHeaders = JSON.stringify(vercel.headers || []);
ok(vercelHeaders.includes('frame-ancestors') && vercelHeaders.includes('no-store'),
  'vercel.json protege painel estático e API');
ok(!vercelHeaders.includes('Access-Control'), 'vercel.json sem CORS');

console.log(`test-cabecalhos: ${n} verificações passando`);
