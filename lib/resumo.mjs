// Resumo do dia: veredito curto + próximo passo, no topo do Controle.
// Não decide nem mede nada novo — sintetiza o que os outros módulos já
// calcularam (alertas, plano 48h, autonomia/recarga, modo, manutenção,
// checklist de campo) numa fila de no máximo 3 ações por prioridade,
// para o uso diário não exigir varrer os 23 cartões. Função pura:
// só usa o que recebe; campo ausente vira silêncio, nunca número inventado.

const fmtLiters = (v) => `${Math.round(v).toLocaleString('pt-BR')} L`;
const fmtWhen = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('pt-BR', {
    timeZone: 'America/Bahia', weekday: 'short', hour: '2-digit', minute: '2-digit',
  }).replace(',', '');
};

export function dailyBrief({ alerts = [], agenda = {}, mode = null,
  maintenance = null, field = null } = {}) {
  const actions = [];
  const add = (priority, severity, text, action = null) =>
    actions.push({ priority, severity, text, action });

  const critical = alerts.filter((a) => a.severity === 'critico');
  const attention = alerts.filter((a) => a.severity === 'atencao');
  if (critical.length) {
    add(10, 'critico',
      critical.length > 1
        ? `${critical.length} alertas críticos — o primeiro: ${critical[0].message}`
        : critical[0].message,
      critical[0].action ?? null);
  }

  const recharge = agenda.recharge ?? {};
  if (recharge.status === 'sensor-invalido' || recharge.status === 'bloqueado') {
    add(15, 'critico', recharge.note);
  } else if (recharge.status === 'deveria-encher') {
    add(20, 'atencao', recharge.note);
  } else if (recharge.status === 'nao-enchendo') {
    add(25, 'atencao', recharge.note);
  }

  const autonomy = agenda.autonomy ?? {};
  if (autonomy.covers48h === false) {
    add(22, 'atencao',
      `reservatório não cobre as próximas 48h sem o poço: ${fmtLiters(autonomy.usableLiters)} úteis acima da reserva para ${fmtLiters(autonomy.next48Liters)} de rega prevista`);
  } else if (autonomy.autonomyDays != null && autonomy.autonomyDays < 3) {
    add(45, 'atencao',
      `autonomia curta: ~${String(autonomy.autonomyDays).replace('.', ',')} dia(s) no ritmo planejado, sem reabastecimento`);
  }

  if (mode && mode.mode && mode.mode !== 'normal') {
    const until = mode.until ? fmtWhen(mode.until) : null;
    add(30, 'info',
      `modo ${mode.label ?? mode.mode} ativo${until ? ` até ${until}` : ''} — irrigação ${mode.blocks?.includes('irrigation') ? 'suspensa' : 'liberada'}`);
  }

  const next = agenda.plan48h?.items?.[0] ?? null;
  if (next?.status === 'segurada') {
    add(35, 'atencao',
      `próxima rega segurada: ${next.zoneLabel} ${fmtWhen(next.at) ?? next.time} — ${(next.reasons ?? []).join('; ') || 'motivo na agenda'}`);
  } else if (next?.status === 'fora-da-janela') {
    add(55, 'info',
      `próxima rega fora da janela tarifária: ${next.zoneLabel} ${fmtWhen(next.at) ?? next.time} (${next.durationMin} min) — roda, mas sem desconto de irrigante`);
  }

  const health = agenda.scheduleHealth ?? {};
  if (health.status === 'problema' && health.issues?.length) {
    add(40, 'atencao', `programação com problema: ${health.issues[0].message}`);
  }

  if (!critical.length && attention.length) {
    add(50, 'atencao',
      attention.length > 1
        ? `${attention.length} alertas de atenção — o primeiro: ${attention[0].message}`
        : attention[0].message,
      attention[0].action ?? null);
  }

  if (maintenance?.overdue?.length) {
    add(48, 'atencao', `manutenção vencida: ${maintenance.overdue[0]}`);
  } else if (maintenance?.dueSoon?.length) {
    add(60, 'info', `manutenção vence em breve: ${maintenance.dueSoon[0]}`);
  }

  // Campo é o gargalo real do projeto (dimensionamento espera medição),
  // mas nunca passa na frente de segurança/operação do dia.
  if (field?.pending > 0 && field.nextPending) {
    add(70, 'info',
      `checklist de campo ${field.done}/${field.total} — próximo: ${field.nextPending}`);
  }

  actions.sort((a, b) => a.priority - b.priority);
  const top = actions.slice(0, 3)
    .map(({ severity, text, action }) => ({ severity, text, action }));

  const facts = [];
  if (next && next.status === 'prevista') {
    facts.push(`próxima rega: ${next.zoneLabel} ${fmtWhen(next.at) ?? next.time} (${next.durationMin} min${next.estimatedLiters != null ? `, ~${fmtLiters(next.estimatedLiters)}` : ''})`);
  }
  if (autonomy.usableLiters != null) {
    facts.push(`reservatório: ${fmtLiters(autonomy.usableLiters)} úteis acima da reserva${autonomy.autonomyDays != null ? ` (~${String(autonomy.autonomyDays).replace('.', ',')} dias no ritmo planejado)` : ''}`);
  }
  if (agenda.tariff) {
    facts.push(agenda.tariff.inside
      ? `dentro da janela tarifária (${agenda.tariff.label})`
      : `fora da janela tarifária (${agenda.tariff.label})`);
  }
  if (!alerts.length) facts.push('nenhum alerta agora');

  const status = top.some((a) => a.severity === 'critico') ? 'critico'
    : top.some((a) => a.severity === 'atencao') ? 'atencao' : 'ok';
  const headline = status === 'critico'
    ? '🚨 Precisa de atenção agora'
    : status === 'atencao' ? '⚠️ Um ponto para olhar hoje' : '✅ Tudo tranquilo por aqui';

  return {
    status,
    headline,
    nextAction: top[0] ?? null,
    actions: top,
    facts,
    note: 'síntese dos módulos existentes (alertas, plano 48h, autonomia/recarga, modo, manutenção, campo) — detalhe em cada cartão; nada aqui liga ou desliga bomba',
  };
}
