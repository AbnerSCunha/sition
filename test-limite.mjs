import assert from 'node:assert/strict';
import { WRITE_LIMIT, freshWriteLimiter, checkWrite, writeLimiterSummary } from './lib/limite.mjs';

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

const t0 = 1_700_000_000_000;
const limit = { windowMs: 60_000, max: 3 };

// Dentro do teto: permite e conta o restante.
const lim = freshWriteLimiter();
ok(checkWrite(lim, t0, limit).allowed, '1ª escrita permitida');
ok(checkWrite(lim, t0 + 1000, limit).remaining === 1, 'restante cai');
ok(checkWrite(lim, t0 + 2000, limit).allowed, '3ª escrita (no teto) permitida');

// No teto: barra com Retry-After até a mais antiga sair da janela.
const blocked = checkWrite(lim, t0 + 3000, limit);
ok(!blocked.allowed && blocked.remaining === 0, '4ª escrita barrada');
ok(blocked.retryAfterSec === 57, 'retry-after = janela - idade da mais antiga');

// Escrita barrada não entra na janela: repetir não empurra a espera.
const blocked2 = checkWrite(lim, t0 + 30_000, limit);
ok(!blocked2.allowed && blocked2.retryAfterSec === 30, 'barrada não renova a janela');
ok(writeLimiterSummary(lim, t0 + 30_000, limit).writesLastMinute === 3, 'barradas não contam');

// Janela desliza: passada a janela da mais antiga, volta a permitir.
ok(checkWrite(lim, t0 + 60_001, limit).allowed, 'após deslizar, permite de novo');
ok(writeLimiterSummary(lim, t0 + 60_001, limit).writesLastMinute === 3, 'resumo conta a janela atual');

// Resumo de limitador novo é zero; teto padrão é o documentado.
ok(writeLimiterSummary(freshWriteLimiter(), t0).writesLastMinute === 0, 'novo = 0');
ok(WRITE_LIMIT.max === 60 && WRITE_LIMIT.windowMs === 60_000, 'padrão 60/min');

// Rajada legítima (cliques + previsão) fica longe do teto padrão.
const burst = freshWriteLimiter();
for (let i = 0; i < 20; i++) ok(checkWrite(burst, t0 + i * 100).allowed, `rajada ${i + 1} permitida`);

console.log(`test-limite: ${n} verificações passando`);
