import assert from 'node:assert';
import { freshWeather, parseWeatherRequest, weatherAssessment, weatherSummary } from './lib/clima.mjs';

const now = Date.parse('2026-12-28T16:00:00-03:00');

// Sem previsão: sem veto, com alerta (agenda segue).
let a = weatherAssessment(freshWeather(), now);
assert.equal(a.veto, false);
assert.equal(a.alerts.length, 1);

// Chuva fresca acima do limiar veta; no limiar também.
let { weather } = parseWeatherRequest({ rainNext24hMm: 12.34, rainProbabilityPercent: 80, source: 'open-meteo' }, now);
assert.equal(weather.rainNext24hMm, 12.3);
a = weatherAssessment(weather, now);
assert.equal(a.veto, true);
assert.match(a.reason, /12,3 mm/);
assert.match(a.reason, /80%/);
({ weather } = parseWeatherRequest({ rainNext24hMm: 8 }, now));
assert.equal(weatherAssessment(weather, now).veto, true);

// Abaixo do limiar não veta, mesmo com probabilidade alta.
({ weather } = parseWeatherRequest({ rainNext24hMm: 7.9, rainProbabilityPercent: 95 }, now));
a = weatherAssessment(weather, now);
assert.equal(a.veto, false);
assert.equal(a.alerts.length, 0);

// Previsão vencida (>6h) não veta: alerta e agenda segue.
({ weather } = parseWeatherRequest({ rainNext24hMm: 30, observedAt: new Date(now - 7 * 3600_000).toISOString() }, now));
a = weatherAssessment(weather, now);
assert.equal(a.veto, false);
assert.equal(a.fresh, false);
assert.match(a.alerts[0], /vencida/);

// Limpar volta ao estado sem previsão.
({ weather } = parseWeatherRequest({ clear: true }, now));
assert.equal(weather.rainNext24hMm, null);

// Validações.
assert.ok(parseWeatherRequest({}, now).error);
assert.ok(parseWeatherRequest({ rainNext24hMm: -1 }, now).error);
assert.ok(parseWeatherRequest({ rainNext24hMm: 999 }, now).error);
assert.ok(parseWeatherRequest({ rainNext24hMm: 5, rainProbabilityPercent: 101 }, now).error);
assert.ok(parseWeatherRequest({ rainNext24hMm: 5, observedAt: 'não é data' }, now).error);
assert.ok(parseWeatherRequest({ rainNext24hMm: 5, observedAt: new Date(now + 3600_000).toISOString() }, now).error);

// Resumo expõe limiar e decisão.
({ weather } = parseWeatherRequest({ rainNext24hMm: 10 }, now));
const s = weatherSummary(weather, now);
assert.equal(s.skipIrrigation, true);
assert.equal(s.skipThresholdMm24h, 8);
assert.equal(s.fresh, true);

console.log('test-clima: OK');
