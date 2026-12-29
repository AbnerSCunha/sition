// Testes da janela tarifária configurável (lib/tarifa.mjs).
import assert from 'node:assert/strict';
import { freshTariff, cleanTariffBlocks, parseTariffRequest, insideTariff, tariffSummary } from './lib/tarifa.mjs';

// Provisória padrão: 21h30–06h, marcada como provisória.
const fresh = freshTariff();
assert.deepEqual(fresh.blocks, [{ start: '21:30', end: '06:00' }]);
assert.equal(fresh.provisional, true);

// 3 blocos válidos (manhã cedo + noite), soma dentro das 8h30, sem aviso.
const ok = cleanTariffBlocks([
  { start: '05:00', end: '08:30' },
  { start: '21:30', end: '01:00' },
  { start: '13:00', end: '14:30' },
]);
assert.equal(ok.error, undefined);
assert.equal(ok.totalMin, 210 + 210 + 90);
assert.deepEqual(ok.warnings, []);

// Erros: vazio, 4 blocos, hora inválida, início=fim, sobreposição
// (inclusive virando a noite contra bloco da madrugada).
assert.match(cleanTariffBlocks([]).error, /entre 1 e 3/);
assert.match(cleanTariffBlocks(Array(4).fill({ start: '01:00', end: '02:00' })).error, /entre 1 e 3/);
assert.match(cleanTariffBlocks([{ start: '25:00', end: '26:00' }]).error, /inválido/);
assert.match(cleanTariffBlocks([{ start: '06:00', end: '06:00' }]).error, /iguais/);
assert.match(cleanTariffBlocks([{ start: '05:00', end: '08:00' }, { start: '07:00', end: '09:00' }]).error, /sobrepostos/);
assert.match(cleanTariffBlocks([{ start: '22:00', end: '02:00' }, { start: '01:00', end: '03:00' }]).error, /sobrepostos/);

// Avisos (não erro): janela maior que 8h30 e bloco no horário de ponta.
const long = cleanTariffBlocks([{ start: '21:30', end: '06:00' }]); // 8h30 exatas: sem aviso
assert.equal(long.totalMin, 510);
assert.deepEqual(long.warnings, []);
const tooLong = cleanTariffBlocks([{ start: '20:00', end: '06:00' }]);
assert.equal(tooLong.error, undefined);
assert.ok(tooLong.warnings.some((w) => w.includes('8h30')));
const peak = cleanTariffBlocks([{ start: '17:30', end: '19:00' }]);
assert.ok(peak.warnings.some((w) => w.includes('ponta')));

// parseTariffRequest: salvar marca não-provisória; reset volta ao padrão.
const saved = parseTariffRequest({ blocks: [{ start: '05:00', end: '08:30' }] });
assert.equal(saved.tariff.provisional, false);
assert.deepEqual(parseTariffRequest({ reset: true }).tariff, fresh);
assert.match(parseTariffRequest({ blocks: 'x' }).error, /entre 1 e 3/);

// Dentro/fora e próxima virada (horário local America/Bahia = UTC-3).
// 2026-12-28T01:00Z = 27/12 22h00 local: dentro da provisória.
const at22 = Date.parse('2026-12-28T01:00:00Z');
assert.equal(insideTariff(fresh, at22), true);
const sum22 = tariffSummary(fresh, at22);
assert.equal(sum22.inside, true);
assert.equal(sum22.nextInside, false);
assert.equal(sum22.nextChangeAt, '2026-12-28T09:00:00.000Z'); // 06h00 local
assert.equal(sum22.label, '21h30–06h00');
// 2026-12-28T15:00Z = 12h00 local: fora; próxima abertura 21h30 local.
const at12 = Date.parse('2026-12-28T15:00:00Z');
const sum12 = tariffSummary(fresh, at12);
assert.equal(sum12.inside, false);
assert.equal(sum12.nextInside, true);
assert.equal(sum12.nextChangeAt, '2026-12-29T00:30:00.000Z');
// Blocos customizados mandam no resumo.
const custom = tariffSummary(saved.tariff, Date.parse('2026-12-28T09:00:00Z')); // 06h local
assert.equal(custom.inside, true);
assert.equal(custom.provisional, false);

console.log('test-tarifa: ok');
