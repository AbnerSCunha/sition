// Testes unitários do histórico 24h — rode com `node test-historico.mjs`
import assert from 'node:assert';
import { seedHistory, recordSample, summarizeHistory, sampleFromState } from './lib/historico.mjs';

const state = (level = 62, s15 = 38, s40 = 44) => ({
  tank: { levelPercent: level },
  soil: { moisturePercent: s15, layers: [{ depthCm: 15, percent: s15 }, { depthCm: 40, percent: s40 }] },
});
const NOW = Date.parse('2026-12-27T21:00:00-03:00');

// Seed: 97 pontos (24h a cada 15 min), último = estado atual, tudo em 0–100.
const h = seedHistory(state(), NOW);
assert.equal(h.length, 97);
assert.equal(h[h.length - 1].levelPercent, 62);
assert.equal(h[h.length - 1].soil15Percent, 38);
assert.equal(h[h.length - 1].soil40Percent, 44);
assert.equal(Date.parse(h[h.length - 1].at) - Date.parse(h[0].at), 24 * 3600_000);
for (const p of h) for (const k of ['levelPercent', 'soil15Percent', 'soil40Percent'])
  assert.ok(p[k] >= 0 && p[k] <= 100, `${k} fora de 0–100: ${p[k]}`);
// Determinística e com variação (não é linha reta).
assert.deepEqual(seedHistory(state(), NOW), h);
assert.ok(new Set(h.map((p) => p.levelPercent)).size > 10, 'nível deveria variar na série');
// Extremos não estouram o clamp.
const hCheio = seedHistory(state(99, 98, 97), NOW);
assert.ok(hCheio.every((p) => p.levelPercent <= 100 && p.soil15Percent <= 100));

// recordSample: dentro do intervalo atualiza o último ponto, sem crescer.
const antes = h.length;
recordSample(h, state(63, 39, 45), NOW + 10_000);
assert.equal(h.length, antes);
assert.equal(h[h.length - 1].levelPercent, 63);
// Passado o intervalo, acrescenta; retenção descarta o que saiu das 24h
// (entra 1, sai o ponto de 24h atrás: tamanho estável, janela anda).
const primeiroAntes = h[0].at;
recordSample(h, state(64, 40, 46), NOW + 31_000);
assert.equal(h.length, antes);
assert.ok(Date.parse(h[0].at) > Date.parse(primeiroAntes));
assert.equal(h[h.length - 1].levelPercent, 64);
recordSample(h, state(50, 30, 35), NOW + 25 * 3600_000);
assert.ok(Date.parse(h[0].at) >= NOW + 3600_000 - 1, 'pontos velhos fora da janela de 24h');
assert.equal(h[h.length - 1].levelPercent, 50);

// Resumo: min/max/média/delta coerentes com a série.
const s = summarizeHistory(seedHistory(state(), NOW));
assert.equal(s.points, 97);
assert.equal(s.level.last, 62);
assert.ok(s.level.min <= s.level.avg && s.level.avg <= s.level.max);
assert.equal(s.level.delta, Math.round((s.level.last - s.level.first) * 10) / 10);
assert.equal(summarizeHistory([]), null);

// Amostra sem camadas cai para a umidade geral; nível inválido vira 0–100.
const semCamadas = sampleFromState({ tank: { levelPercent: 130 }, soil: { moisturePercent: 41 } }, NOW);
assert.equal(semCamadas.levelPercent, 100);
assert.equal(semCamadas.soil15Percent, 41);
assert.equal(semCamadas.soil40Percent, 41);

console.log('✅ Histórico: todos os testes passaram');
