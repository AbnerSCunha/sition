// Saúde das programações: conflitos que o plano 48h não mostra.
// Duas regas sobrepostas abrem duas válvulas ao mesmo tempo (vazão soma,
// pressão cai e o reservatório drena mais rápido); duração acima do tempo
// máximo da bomba de irrigação seria cortada pela proteção no meio da rega;
// programação apontando para zona excluída nunca rega. É só AVISO: nada é
// bloqueado nem alterado aqui — quem decide é Abner, e a capacidade real da
// bomba de irrigação (ainda não comprada) é que diz se a vazão simultânea
// cabe. Função pura, horários de parede America/Bahia como no plano 48h.

const DAY_INDEX = { dom: 0, seg: 1, ter: 2, qua: 3, qui: 4, sex: 5, sab: 6 };
const DAY_LABEL = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
const WEEK_MIN = 7 * 1440;
const round1 = (v) => Math.round(v * 10) / 10;

function parseTime(time) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(time ?? ''));
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  return h <= 23 && min <= 59 ? h * 60 + min : null;
}
const fmtWeekMin = (wm) => {
  const day = DAY_LABEL[Math.floor(wm / 1440) % 7];
  const rest = wm % 1440;
  return { day, time: `${String(Math.floor(rest / 60)).padStart(2, '0')}:${String(rest % 60).padStart(2, '0')}` };
};

export function scheduleHealth({ schedules = [], zones = [], maxRuntimeMin = 60 } = {}) {
  const zoneById = new Map(zones.map((z) => [z.id, z]));
  const enabled = schedules.filter((s) => s.enabled);
  const issues = [];
  const intervals = []; // pedaços dentro da semana (virada de semana dividida)
  let flowUnknown = false;

  for (const sc of enabled) {
    const zone = zoneById.get(sc.zoneId);
    const startMin = parseTime(sc.time);
    const duration = Number(sc.durationMin) || 0;
    const days = (sc.days ?? []).filter((d) => d in DAY_INDEX);
    if (!zone) {
      issues.push({ type: 'zona-inexistente', severity: 'alta', scheduleIds: [sc.id],
        message: `programação ${sc.time ?? ''} aponta para zona que não existe (${sc.zoneId}) — nunca rega` });
      continue;
    }
    if (startMin === null || !days.length || duration <= 0) {
      issues.push({ type: 'programacao-invalida', severity: 'alta', scheduleIds: [sc.id],
        message: `programação de ${zone.label} inválida (horário/dias/duração) — nunca rega` });
      continue;
    }
    if (maxRuntimeMin > 0 && duration > maxRuntimeMin) {
      issues.push({ type: 'duracao-acima-do-limite', severity: 'alta', scheduleIds: [sc.id],
        message: `${zone.label} às ${sc.time} dura ${duration} min, acima do limite de ${maxRuntimeMin} min da bomba — a proteção cortaria no meio` });
    }
    const flowLpm = Number(zone.flowLpm) || 0;
    if (!(flowLpm > 0)) flowUnknown = true;
    for (const day of days) {
      const start = DAY_INDEX[day] * 1440 + startMin;
      const end = start + duration;
      if (end <= WEEK_MIN) {
        intervals.push({ scheduleId: sc.id, zoneId: zone.id, zoneLabel: zone.label, flowLpm, start, end });
      } else {
        intervals.push({ scheduleId: sc.id, zoneId: zone.id, zoneLabel: zone.label, flowLpm, start, end: WEEK_MIN });
        intervals.push({ scheduleId: sc.id, zoneId: zone.id, zoneLabel: zone.label, flowLpm, start: 0, end: end - WEEK_MIN });
      }
    }
  }

  // Sobreposições entre programações diferentes (uma por par, com os dias).
  const overlaps = new Map();
  for (let i = 0; i < intervals.length; i++) {
    for (let j = i + 1; j < intervals.length; j++) {
      const a = intervals[i], b = intervals[j];
      if (a.scheduleId === b.scheduleId) continue;
      const from = Math.max(a.start, b.start);
      const overlapMin = Math.min(a.end, b.end) - from;
      if (overlapMin <= 0) continue;
      const key = [a.scheduleId, b.scheduleId].sort().join('|');
      const entry = overlaps.get(key) ?? { a, b, days: new Set(), overlapMin: 0 };
      entry.days.add(fmtWeekMin(from).day);
      entry.overlapMin = Math.max(entry.overlapMin, overlapMin);
      overlaps.set(key, entry);
    }
  }
  for (const { a, b, days, overlapMin } of overlaps.values()) {
    const sameZone = a.zoneId === b.zoneId;
    issues.push({
      type: sameZone ? 'sobreposicao-mesma-zona' : 'sobreposicao-zonas',
      severity: 'media', scheduleIds: [a.scheduleId, b.scheduleId],
      days: [...days], overlapMin,
      message: sameZone
        ? `${a.zoneLabel} tem duas programações sobrepostas (${[...days].join(', ')}, ${overlapMin} min) — rega duplicada`
        : `${a.zoneLabel} e ${b.zoneLabel} regam juntas (${[...days].join(', ')}, ${overlapMin} min de sobreposição) — vazão soma ${round1(a.flowLpm + b.flowLpm)} L/min`,
    });
  }

  // Pico de vazão simultânea na semana (zonas distintas; válvula já aberta
  // não dobra a vazão da mesma zona).
  const events = intervals.flatMap((iv) => [
    { at: iv.start, kind: 1, iv }, { at: iv.end, kind: -1, iv },
  ]).sort((x, y) => x.at - y.at || x.kind - y.kind);
  const active = new Map(); // zoneId -> { count, flowLpm, label }
  let peak = null;
  for (const ev of events) {
    const cur = active.get(ev.iv.zoneId) ?? { count: 0, flowLpm: ev.iv.flowLpm, label: ev.iv.zoneLabel };
    cur.count += ev.kind;
    if (cur.count <= 0) active.delete(ev.iv.zoneId); else active.set(ev.iv.zoneId, cur);
    if (ev.kind === 1 && active.size) {
      const flowLpm = round1([...active.values()].reduce((sum, z) => sum + z.flowLpm, 0));
      if (!peak || flowLpm > peak.flowLpm) {
        peak = { flowLpm, zones: [...active.values()].map((z) => z.label),
          simultaneousZones: active.size, ...fmtWeekMin(ev.at) };
      }
    }
  }
  if (peak) peak.complete = !flowUnknown;

  return {
    status: issues.some((i) => i.severity === 'alta') ? 'problema'
      : issues.length ? 'atencao' : 'ok',
    enabledCount: enabled.length,
    issues,
    peakSimultaneous: peak,
    note: 'aviso de configuração — nada é bloqueado; se a vazão simultânea cabe depende da bomba de irrigação (ainda não comprada) e da tubulação',
  };
}
