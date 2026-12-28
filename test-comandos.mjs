import assert from 'node:assert';
import { freshCommandRegistry, parseCommand, runCommand, commandFingerprint, commandRegistrySummary } from './lib/comandos.mjs';

const NOW = Date.parse('2026-12-28T04:00:00Z');
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('ok -', name); };

check('sem commandId executa normalmente (compatibilidade)', () => {
  let n = 0;
  const r = runCommand(freshCommandRegistry(), 'pumps/well', { on: true }, () => ({ body: { ok: true, n: ++n } }), NOW);
  assert.equal(r.status, 200); assert.equal(n, 1); assert.equal(r.duplicate, false);
});

check('repetir commandId não executa de novo e devolve duplicate:true', () => {
  const reg = freshCommandRegistry(); let n = 0;
  const body = { on: true, durationMin: 20, commandId: 'cmd-0001-abcd' };
  const exec = () => ({ body: { ok: true, n: ++n } });
  const a = runCommand(reg, 'pumps/irrigation', body, exec, NOW);
  const b = runCommand(reg, 'pumps/irrigation', body, exec, NOW + 1000);
  assert.equal(n, 1); assert.equal(b.duplicate, true); assert.equal(b.body.n, a.body.n);
});

check('mesmo commandId com pedido diferente = 409 sem executar', () => {
  const reg = freshCommandRegistry(); let n = 0;
  const exec = () => ({ body: { ok: true, n: ++n } });
  runCommand(reg, 'pumps/well', { on: true, commandId: 'cmd-0002-abcd' }, exec, NOW);
  const r = runCommand(reg, 'pumps/well', { on: false, commandId: 'cmd-0002-abcd' }, exec, NOW);
  assert.equal(r.status, 409); assert.equal(n, 1);
  const r2 = runCommand(reg, 'pumps/irrigation', { on: true, commandId: 'cmd-0002-abcd' }, exec, NOW);
  assert.equal(r2.status, 409); assert.equal(n, 1);
});

check('comando expirado = 410 e não executa', () => {
  let n = 0;
  const r = runCommand(freshCommandRegistry(), 'pumps/well',
    { on: true, commandId: 'cmd-0003-abcd', expiresAt: new Date(NOW - 1000).toISOString() },
    () => ({ body: { ok: true, n: ++n } }), NOW);
  assert.equal(r.status, 410); assert.equal(r.body.expired, true); assert.equal(n, 0);
});

check('expiresInSec válido executa; fora de 1–300 = 400', () => {
  assert.equal(parseCommand({ expiresInSec: 60 }, NOW).error, undefined);
  assert.equal(parseCommand({ expiresInSec: 0 }, NOW).status, 400);
  assert.equal(parseCommand({ expiresInSec: 301 }, NOW).status, 400);
  assert.equal(parseCommand({ expiresAt: new Date(NOW + 10 * 60_000).toISOString() }, NOW).status, 400);
  assert.equal(parseCommand({ expiresAt: 'não é data' }, NOW).status, 400);
  assert.equal(parseCommand({ expiresAt: new Date(NOW + 60_000).toISOString(), expiresInSec: 60 }, NOW).status, 400);
});

check('commandId inválido = 400 sem executar', () => {
  let n = 0;
  const r = runCommand(freshCommandRegistry(), 'pumps/well', { on: true, commandId: 'x' },
    () => ({ body: { ok: true, n: ++n } }), NOW);
  assert.equal(r.status, 400); assert.equal(n, 0);
});

check('bloqueio (409) não fica em cache: corrigir e repetir executa', () => {
  const reg = freshCommandRegistry(); let blocked = true;
  const body = { on: true, commandId: 'cmd-0004-abcd' };
  const exec = () => blocked ? { status: 409, body: { error: 'sem válvula' } } : { body: { ok: true } };
  assert.equal(runCommand(reg, 'pumps/irrigation', body, exec, NOW).status, 409);
  blocked = false;
  const r = runCommand(reg, 'pumps/irrigation', body, exec, NOW + 1000);
  assert.equal(r.status, 200); assert.equal(r.duplicate, false);
});

check('fingerprint ignora commandId/expiração e ordem das chaves', () => {
  const a = commandFingerprint('pumps/well', { on: true, durationMin: 20, commandId: 'cmd-0005-abcd', expiresInSec: 60 });
  const b = commandFingerprint('pumps/well', { durationMin: 20, on: true, commandId: 'cmd-9999-zzzz' });
  assert.equal(a, b);
});

check('resultado em cache é cópia (mutar resposta não contamina)', () => {
  const reg = freshCommandRegistry();
  const body = { on: true, commandId: 'cmd-0006-abcd' };
  const a = runCommand(reg, 'pumps/well', body, () => ({ body: { ok: true, pump: { on: true } } }), NOW);
  a.body.pump.on = false;
  const b = runCommand(reg, 'pumps/well', body, () => ({ body: { ok: true } }), NOW);
  assert.equal(b.body.pump.on, true);
});

check('registro expira após 24h', () => {
  const reg = freshCommandRegistry(); let n = 0;
  const body = { on: true, commandId: 'cmd-0007-abcd' };
  const exec = () => ({ body: { ok: true, n: ++n } });
  runCommand(reg, 'pumps/well', body, exec, NOW);
  assert.equal(commandRegistrySummary(reg, NOW).remembered, 1);
  const r = runCommand(reg, 'pumps/well', body, exec, NOW + 25 * 3600_000);
  assert.equal(r.duplicate, false); assert.equal(n, 2);
});

console.log(`✅ Comandos: ${passed} testes passaram`);
