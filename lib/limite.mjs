// Limite de taxa das escritas (POST/PATCH/DELETE).
//
// Por que existe: a leitura do painel é pública por decisão do Abner e a
// autenticação/papéis ainda aguarda a decisão dele. Sem limite, qualquer
// script podia martelar os comandos (ligar/desligar bomba, reset do
// simulador, importar backup) milhares de vezes por minuto, enchendo o
// registro de eventos e disputando com o uso legítimo. O limite é por
// instância (memória do processo/serverless): não é proteção distribuída,
// é um freio simples até a autenticação chegar — e continua útil depois,
// contra cliente com defeito em loop.
//
// Uso legítimo fica muito abaixo do teto: o painel escreve por clique
// humano e registra a previsão do tempo a cada 30 min; a Muse comanda
// por chat. 60 escritas/minuto é folga de sobra para os dois e corta o
// abuso óbvio. Leituras (GET) não têm limite aqui: o painel consulta o
// status a cada 2 s e limitar a leitura quebraria o uso normal.
//
// Escritas recusadas pelo limite NÃO são registradas (senão o abuso
// empurraria a janela para sempre e o dono nunca voltaria a comandar).
// Quem estourou espera a janela deslizar; Retry-After diz quanto falta
// para a escrita mais antiga sair da janela.

export const WRITE_LIMIT = Object.freeze({ windowMs: 60_000, max: 60 });

export function freshWriteLimiter() {
  return { stamps: [] };
}

function prune(limiter, now, windowMs) {
  const cutoff = now - windowMs;
  let i = 0;
  while (i < limiter.stamps.length && limiter.stamps[i] <= cutoff) i++;
  if (i > 0) limiter.stamps.splice(0, i);
}

// Confere e, se couber, registra a escrita. Retorna
// { allowed, remaining, retryAfterSec } — retryAfterSec só quando barrado.
export function checkWrite(limiter, now = Date.now(), limit = WRITE_LIMIT) {
  prune(limiter, now, limit.windowMs);
  if (limiter.stamps.length >= limit.max) {
    const oldest = limiter.stamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + limit.windowMs - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }
  limiter.stamps.push(now);
  return { allowed: true, remaining: limit.max - limiter.stamps.length, retryAfterSec: 0 };
}

export function writeLimiterSummary(limiter, now = Date.now(), limit = WRITE_LIMIT) {
  prune(limiter, now, limit.windowMs);
  return {
    writesLastMinute: limiter.stamps.length,
    maxWritesPerMinute: limit.max,
  };
}
