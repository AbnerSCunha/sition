import assert from 'node:assert/strict';
import { parseJsonBody, checkContentType, isJsonContentType, MAX_BODY_BYTES } from './lib/corpo.mjs';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// Corpo legítimo passa intacto (comando do painel, backup).
ok(parseJsonBody('{"on":true,"source":"site"}').body.on === true, 'JSON válido passa');
ok(parseJsonBody(Buffer.from('{"mode":"chuva"}')).body.mode === 'chuva', 'Buffer válido passa');
ok(parseJsonBody('{"backup":{"app":"sition"}}').body.backup.app === 'sition', 'backup passa');

// Corpo vazio/ausente continua {} (DELETE sem corpo).
for (const raw of [undefined, null, '', '  \n ']) {
  const r = parseJsonBody(raw);
  ok(!r.error && Object.keys(r.body).length === 0, `corpo vazio vira {}: ${JSON.stringify(raw)}`);
}

// O furo: JSON malformado virava {} e executava comando vazio (reset!).
for (const raw of ['{', '{"on":true', 'on=true', '{on:true}', '{"a":1} lixo', '\x00\x01']) {
  const r = parseJsonBody(raw);
  ok(r.status === 400 && r.body === undefined, `malformado recusado 400: ${JSON.stringify(raw)}`);
}

// Teto de tamanho: acima de 256 KiB é 413, no limite exato passa.
const atLimit = '{"x":"' + 'a'.repeat(MAX_BODY_BYTES - 8) + '"}';
ok(atLimit.length === MAX_BODY_BYTES, 'fixture no limite exato');
ok(!parseJsonBody(atLimit).error, 'corpo no limite passa');
ok(parseJsonBody(atLimit + ' ').status === 413, 'acima do limite é 413');
ok(parseJsonBody('a'.repeat(MAX_BODY_BYTES * 4)).status === 413, 'gigante é 413 (antes do parse)');
// Multibyte conta em bytes, não caracteres.
ok(parseJsonBody('ç'.repeat(MAX_BODY_BYTES)).status === 413, 'limite é em bytes UTF-8');

// Content-Type: painel (application/json) passa; pedido simples de
// outro site (text/plain/formulário, sem preflight) não vira comando.
ok(isJsonContentType('application/json'), 'application/json ok');
ok(isJsonContentType('application/json; charset=utf-8'), 'com charset ok');
ok(isJsonContentType('application/vnd.sition+json'), '+json ok');
ok(!isJsonContentType('text/plain'), 'text/plain não é JSON');
ok(!isJsonContentType(undefined), 'ausente não é JSON');
ok(checkContentType('application/json', true) === null, 'escrita JSON ok');
ok(checkContentType('text/plain', true).status === 415, 'text/plain com corpo é 415');
ok(checkContentType('application/x-www-form-urlencoded', true).status === 415, 'formulário é 415');
ok(checkContentType(undefined, true).status === 415, 'corpo sem Content-Type é 415');
ok(checkContentType(undefined, false) === null, 'DELETE sem corpo sem Content-Type ok');
ok(checkContentType('text/plain', false) === null, 'sem corpo, tipo não importa');

console.log(`test-corpo: ${n} verificações passando`);
