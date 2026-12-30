// Relatório semanal de água por zona (últimos 7 dias, incluindo hoje).
// Volume é estimado: minutos de irrigação com a válvula aberta × vazão
// cadastrada da zona. Na versão real, um sensor de fluxo na saída da bomba
// substitui a estimativa; a estrutura (dia × zona) permanece.
// Funções puras com relógio injetado; datas no fuso do sítio (America/Bahia).

const DAY_INDEX = { dom: 0, seg: 1, ter: 2, qua: 3, qui: 4, sex: 5, sab: 6 };
const round1 = (v) => Math.round(v * 10) / 10;

export function dateKeyBahia(atMs) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bahia', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(atMs));
}

// Chave YYYY-MM-DD deslocada de `days` (aritmética em UTC, sem fuso).
export function shiftDateKey(key, days) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const weekdayOf = (key) => new Date(`${key}T12:00:00Z`).getUTCDay();

const emptyDay = (date) => ({ date, zones: {} });
function addMinutes(day, zone, minutes) {
  const entry = day.zones[zone.id] ?? (day.zones[zone.id] = { minutes: 0, liters: 0 });
  entry.minutes = round1(entry.minutes + minutes);
  entry.liters = round1(entry.liters + minutes * (Number(zone.flowLpm) || 0));
}

// Semente simulada, como histórico/energia: os 6 dias anteriores seguem as
// programações habilitadas (o que teria regado); hoje começa zerado e só
// acumula com a irrigação ligada de verdade nesta sessão.
export function seedWeeklyWater(zones, schedules, nowMs = Date.now()) {
  const today = dateKeyBahia(nowMs);
  const days = [];
  for (let back = 6; back >= 0; back--) {
    const date = shiftDateKey(today, -back);
    const day = emptyDay(date);
    if (back > 0) {
      for (const sc of schedules ?? []) {
        if (!sc.enabled || !(sc.days ?? []).some((d) => DAY_INDEX[d] === weekdayOf(date))) continue;
        const zone = (zones ?? []).find((z) => z.id === sc.zoneId);
        if (zone) addMinutes(day, zone, Number(sc.durationMin) || 0);
      }
    }
    days.push(day);
  }
  return { simulated: true, days };
}

// Registra minutos de irrigação nas zonas abertas e mantém só os últimos
// 7 dias. Bomba desligada ou nenhuma válvula aberta: nada é contabilizado.
export function recordWater(week, zones, irrigationOn, minutes, nowMs = Date.now()) {
  if (!week?.days || !(minutes > 0)) return week;
  const today = dateKeyBahia(nowMs);
  let day = week.days.find((d) => d.date === today);
  if (!day) { day = emptyDay(today); week.days.push(day); }
  if (irrigationOn) {
    for (const zone of zones ?? []) if (zone.valveOn) addMinutes(day, zone, minutes);
  }
  const cutoff = shiftDateKey(today, -6);
  week.days = week.days.filter((d) => d.date >= cutoff && d.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  return week;
}

// Planejado dos próximos 7 dias (amanhã em diante) pelas programações
// habilitadas: duração × vazão cadastrada, por zona.
function plannedNext7(zones, schedules, today) {
  const planned = {};
  for (let ahead = 1; ahead <= 7; ahead++) {
    const date = shiftDateKey(today, ahead);
    for (const sc of schedules ?? []) {
      if (!sc.enabled || !(sc.days ?? []).some((d) => DAY_INDEX[d] === weekdayOf(date))) continue;
      const zone = (zones ?? []).find((z) => z.id === sc.zoneId);
      if (!zone) continue;
      const entry = planned[zone.id] ?? (planned[zone.id] = { minutes: 0, liters: 0 });
      entry.minutes += Number(sc.durationMin) || 0;
      entry.liters = round1(entry.liters + (Number(sc.durationMin) || 0) * (Number(zone.flowLpm) || 0));
    }
  }
  return planned;
}

export function weeklyReport(week, zones, schedules, nowMs = Date.now()) {
  const today = dateKeyBahia(nowMs);
  const cutoff = shiftDateKey(today, -6);
  const days = (week?.days ?? []).filter((d) => d.date >= cutoff && d.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const planned = plannedNext7(zones, schedules, today);

  // Inclui zonas já excluídas que regaram na semana (histórico não some).
  const ids = new Set([...(zones ?? []).map((z) => z.id),
    ...days.flatMap((d) => Object.keys(d.zones ?? {}))]);
  const zoneRows = [...ids].map((id) => {
    const zone = (zones ?? []).find((z) => z.id === id);
    let minutes = 0, liters = 0;
    for (const day of days) {
      minutes += day.zones?.[id]?.minutes ?? 0;
      liters += day.zones?.[id]?.liters ?? 0;
    }
    return {
      id, label: zone?.label ?? id, crop: zone?.crop ?? '',
      flowLpm: zone?.flowLpm ?? null, removed: !zone,
      minutes: round1(minutes), liters: round1(liters),
      plannedNext7Min: planned[id]?.minutes ?? 0,
      plannedNext7Liters: planned[id]?.liters ?? 0,
    };
  }).sort((a, b) => b.liters - a.liters);

  const totalLiters = round1(zoneRows.reduce((a, z) => a + z.liters, 0));
  for (const z of zoneRows) {
    z.sharePercent = totalLiters > 0 ? Math.round((z.liters / totalLiters) * 100) : 0;
  }
  return {
    simulated: week?.simulated ?? false,
    estimated: true,
    from: cutoff, to: today,
    days: days.map((d) => ({
      date: d.date,
      minutes: round1(Object.values(d.zones ?? {}).reduce((a, e) => a + e.minutes, 0)),
      liters: round1(Object.values(d.zones ?? {}).reduce((a, e) => a + e.liters, 0)),
      zones: d.zones,
    })),
    zones: zoneRows,
    totals: {
      minutes: round1(zoneRows.reduce((a, z) => a + z.minutes, 0)),
      liters: totalLiters,
      avgLitersPerDay: round1(totalLiters / 7),
      plannedNext7Liters: round1(zoneRows.reduce((a, z) => a + z.plannedNext7Liters, 0)),
      plannedNext7Min: zoneRows.reduce((a, z) => a + z.plannedNext7Min, 0),
    },
    note: 'volume estimado por minutos × vazão cadastrada da zona; sensor de fluxo substitui a estimativa na versão real',
  };
}

const csvCell = (v) => {
  const s = (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" : '') + String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function weeklyCsv(report) {
  const labelOf = Object.fromEntries(report.zones.map((z) => [z.id, z.label]));
  const rows = [['data', 'zona_id', 'zona', 'minutos', 'litros_estimados']];
  for (const day of report.days) {
    for (const [id, entry] of Object.entries(day.zones ?? {})) {
      rows.push([day.date, id, labelOf[id] ?? id, entry.minutes, entry.liters]);
    }
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}
