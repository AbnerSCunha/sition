// Plano das próximas 48h: cada rega programada com o veredito de hoje.
// Não decide nada novo — junta os vetos que a agenda já aplica (modo,
// cenário, reservatório, solo, chuva) com a janela tarifária no horário
// de cada rega, para Abner ver de véspera o que vai acontecer e por quê.
// É previsão "se nada mudar": solo/nível/modo são reavaliados na hora da
// rega; o veto de chuva só vale dentro das 24h da previsão fresca.
import { insideTariff } from './tarifa.mjs';

const DAY_INDEX = { dom: 0, seg: 1, ter: 2, qua: 3, qui: 4, sex: 5, sab: 6 };
const HOUR = 3600_000;

// Horários das programações são de parede em America/Bahia. Converte a
// data de parede (ano/mês/dia + HH:MM) para epoch usando o offset real
// do fuso naquele instante (sem presumir -03 fixo).
function bahiaWallToEpoch(year, month, day, hour, minute) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Bahia', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(guess));
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return guess - (wallAsUtc - guess);
}

function bahiaDateParts(at) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Bahia', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(at));
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
  return { year: p.year, month: p.month, day: p.day };
}

// blockers: { modeReason, modeUntil (ISO|null), scenarioBlock,
//             tankLow, soilVeto, weatherVeto, weatherReason }
export function plan48h({ schedules = [], zones = [], tariff, blockers = {}, now = Date.now() } = {}) {
  const horizon = now + 48 * HOUR;
  const zoneById = new Map(zones.map((z) => [z.id, z]));
  const modeUntilMs = blockers.modeUntil ? Date.parse(blockers.modeUntil) : null;
  const items = [];
  for (const sc of schedules.filter((s) => s.enabled)) {
    const [h, m] = String(sc.time).split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) continue;
    // Varre os próximos 4 dias de parede; filtra pela janela de 48h.
    for (let add = 0; add < 4; add++) {
      const base = bahiaDateParts(now + add * 24 * HOUR);
      const at = bahiaWallToEpoch(base.year, base.month, base.day, h, m);
      if (at <= now || at > horizon) continue;
      const weekday = new Date(at).toLocaleDateString('en-US', { timeZone: 'America/Bahia', weekday: 'short' });
      const dayIdx = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(weekday);
      if (!(sc.days ?? []).some((d) => DAY_INDEX[d] === dayIdx)) continue;
      const reasons = [];
      if (blockers.modeReason && (modeUntilMs === null || at < modeUntilMs)) reasons.push(blockers.modeReason);
      if (blockers.scenarioBlock) reasons.push(blockers.scenarioBlock);
      if (blockers.tankLow) reasons.push('reservatório ≤15% (se não encher até lá)');
      if (blockers.soilVeto) reasons.push('solo úmido nas duas profundidades (se seguir úmido)');
      if (blockers.weatherVeto && at <= now + 24 * HOUR) reasons.push(blockers.weatherReason || 'chuva prevista ≥8 mm/24h');
      const inside = tariff ? insideTariff(tariff, at) : null;
      const zone = zoneById.get(sc.zoneId);
      const flowLpm = Number(zone?.flowLpm) || 0;
      items.push({
        scheduleId: sc.id,
        zoneId: sc.zoneId,
        zoneLabel: zone?.label ?? sc.zoneId,
        at: new Date(at).toISOString(),
        time: sc.time,
        durationMin: sc.durationMin,
        estimatedLiters: flowLpm > 0 ? Math.round(flowLpm * sc.durationMin) : null,
        status: reasons.length ? 'segurada' : inside === false ? 'fora-da-janela' : 'prevista',
        reasons,
        insideTariff: inside,
      });
    }
  }
  items.sort((a, b) => a.at.localeCompare(b.at));
  return {
    horizonHours: 48,
    note: 'previsão se nada mudar — solo, nível, modo e chuva são reavaliados na hora de cada rega',
    items,
    summary: {
      total: items.length,
      previstas: items.filter((i) => i.status === 'prevista').length,
      seguradas: items.filter((i) => i.status === 'segurada').length,
      foraDaJanela: items.filter((i) => i.status === 'fora-da-janela').length,
      estimatedLiters: items.filter((i) => i.status !== 'segurada')
        .reduce((sum, i) => sum + (i.estimatedLiters ?? 0), 0),
    },
  };
}
