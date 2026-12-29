// Alertas derivados do estado da central (simulado hoje; MQTT real depois).
// Função pura: recebe o estado e devolve alertas ordenados por severidade.
// Não comanda nada — quem corta bomba continua sendo a regra de segurança.
import { modeSummary } from './modos.mjs';
import { leakSummary } from './vazamento.mjs';
import { contactorSummary } from './contator.mjs';
import { tariffSummary } from './tarifa.mjs';
import { wellCaptureSummary } from './captacao.mjs';
import { maintenanceSummary } from './manutencao.mjs';

const SEVERITY_ORDER = { critico: 0, atencao: 1, info: 2 };

export function deriveAlerts(state, now = Date.now()) {
  const alerts = [];
  const add = (id, severity, message, action) => alerts.push({ id, severity, message, action });
  const { device, tank, pumps, flow } = state;

  const mode = modeSummary(state.operationMode);
  if (mode.mode !== 'normal') {
    const untilTxt = mode.until
      ? ` até ${new Date(mode.until).toLocaleString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`
      : ' sem prazo definido';
    add(`modo-${mode.mode}`, 'info',
      `${mode.label} ativo${untilTxt} — ${mode.blocks.includes('well') ? 'nenhuma bomba liga' : 'irrigação suspensa, poço segue enchendo'}.`,
      'Voltar ao modo normal no painel/API para retomar a operação completa.');
  }

  if (!device?.online) {
    add('esp32-offline', 'critico', 'Central (ESP32) offline — sem telemetria nem comando remoto.',
      'Verificar energia e Wi-Fi no sítio; proteções locais (boias/térmico) seguem valendo.');
  } else if (typeof device.rssiDbm === 'number' && device.rssiDbm <= -80) {
    add('sinal-fraco', 'atencao', `Sinal Wi-Fi fraco na central (${device.rssiDbm} dBm).`,
      'Medir RSSI no local e avaliar repetidor/antena antes de depender do remoto.');
  }

  const scenario = state.scenarioState?.scenario;
  if (scenario && scenario !== 'normal') {
    add(`cenario-${scenario}`, 'info',
      `Cenário simulado ativo: ${scenario} — estado de treino, nenhum equipamento real.`,
      'Encerrar o cenário no cartão do simulador para voltar à operação simulada normal.');
  }
  if (tank?.sensorStatus && tank.sensorStatus !== 'ok') {
    add('sensor-nivel-travado', 'critico',
      'Sensor de nível travado/inválido — leitura congelada, bombas bloqueadas.',
      'Conferir sensor, cabo e boias independentes; sem leitura confiável o poço não enche no automático.');
  }

  const level = tank?.levelPercent;
  if (typeof level !== 'number' || !Number.isFinite(level) || level < 0 || level > 100) {
    add('nivel-invalido', 'critico', 'Leitura de nível inválida do sensor.',
      'Poço não deve encher no automático sem leitura confiável; conferir sensor e boias.');
  } else {
    if (level <= 15) add('nivel-critico', 'critico',
      `Reservatório em ${Math.round(level)}% — irrigação bloqueada para não rodar bomba seca.`,
      'Conferir se o poço está enchendo; se não, verificar bomba/energia do poço.');
    else if (level <= 35) add('nivel-baixo', 'atencao',
      `Reservatório baixo (${Math.round(level)}%) — poço automático deve encher.`,
      pumps.well.manualHold || pumps.well.lockout
        ? 'Poço está travado (manual/segurança): reativar para voltar a encher.'
        : 'Acompanhar a subida do nível; se não subir, investigar o poço.');
    if (level >= 95) add('nivel-cheio', 'info',
      `Reservatório cheio (${Math.round(level)}%).`, 'Poço cortado pela boia de nível alto.');
  }
  if (tank?.highFloat && pumps.well.on) add('boia-alta-com-poco-ligado', 'critico',
    'Boia de nível alto acionada com a bomba do poço ligada — risco de transbordo.',
    'Desligar o poço e conferir contator (contato colado?) e fiação da boia.');
  if (tank?.lowFloat && pumps.irrigation.on) add('boia-baixa-com-irrigacao', 'critico',
    'Boia de nível baixo acionada com a irrigação ligada — risco de bomba seca.',
    'Desligar a irrigação e conferir a regra de bloqueio por nível.');

  for (const [id, pump] of Object.entries(pumps)) {
    if (pump.on && pump.maxRuntimeMin > 0) {
      const ratio = pump.runtimeSec / (pump.maxRuntimeMin * 60);
      if (ratio >= 1) add(`tempo-maximo-${id}`, 'critico',
        `${pump.label} passou do tempo máximo (${pump.maxRuntimeMin} min) e continua ligada.`,
        'Desligar já e conferir contator/feedback — o corte de segurança falhou.');
      else if (ratio >= 0.8) add(`tempo-longo-${id}`, 'atencao',
        `${pump.label} ligada há ${Math.round(pump.runtimeSec / 60)} min (máximo ${pump.maxRuntimeMin} min).`,
        'Vai desligar sozinha no limite; se não era para estar ligada, desligar agora.');
    }
    if (pump.lockout) add(`lockout-${id}`, 'atencao',
      `${pump.label} em lockout de segurança (tempo máximo/temporizador).`,
      'Automático suspenso até religar manualmente após conferir a causa.');
    else if (pump.manualHold) add(`manual-hold-${id}`, 'info',
      `${pump.label} desligada manualmente — automático suspenso.`,
      'Religar pelo painel/API para voltar ao automático.');
  }

  // Divergência comando × feedback do contator / proteção desarmada
  // (lib/contator.mjs, pesquisa 03): tudo crítico — contato colado não
  // desliga pelo ESP32, e proteção desarmada exige rearme manual.
  if (state.contactors) {
    for (const [id, c] of Object.entries(contactorSummary(state.contactors, pumps))) {
      if (!c.condition) continue;
      add(`contator-${id}-${c.condition}`, 'critico',
        `${pumps[id].label}: ${c.message}${c.sinceMin ? ` há ${c.sinceMin} min` : ''}.`,
        c.condition === 'ligado-sem-comando'
          ? 'Abrir o disjuntor/seccionadora já — o comando não desliga contato colado; trocar/conferir o contator.'
          : c.condition === 'comandado-sem-feedback'
          ? 'Comando cortado com lockout; conferir bobina, comando e contato auxiliar antes de religar.'
          : 'Não religar no automático: conferir a causa e rearmar manualmente no quadro.');
    }
  }

  // Bomba ligada fora da janela tarifária: custo sem desconto de irrigante.
  if (state.tariff && (pumps.well.on || pumps.irrigation.on)) {
    const tariff = tariffSummary(state.tariff, now);
    if (!tariff.inside) {
      const onLabels = Object.values(pumps).filter((p) => p.on).map((p) => p.label).join(' e ');
      add('fora-janela-tarifaria', 'atencao',
        `${onLabels} ligada fora da janela tarifária (${tariff.label}${tariff.provisional ? ', provisória' : ''}) — energia sem desconto de irrigante.`,
        tariff.nextChangeAt
          ? `A janela abre às ${new Date(tariff.nextChangeAt).toLocaleTimeString('pt-BR', { timeZone: 'America/Bahia', hour: '2-digit', minute: '2-digit' })}; se não for urgente, desligar e esperar.`
          : 'Se não for urgente, desligar e esperar a janela.');
    }
  }

  // Captação do poço vs. limite informado da outorga/dispensa (pesquisa 08):
  // só alerta com vazão e limite informados; sem eles, nada é presumido.
  if (state.wellCapture) {
    const cap = wellCaptureSummary(state.wellCapture, now);
    if (cap.status === 'excedido' || cap.status === 'atencao') {
      const parts = [];
      if (cap.today.percentOfLimit !== null) parts.push(`hoje ${cap.today.percentOfLimit}% do limite diário`);
      if (cap.month.percentOfLimit !== null) parts.push(`mês ${cap.month.percentOfLimit}% do limite mensal`);
      add('captacao-poco', cap.status === 'excedido' ? 'critico' : 'atencao',
        `Captação estimada do poço ${cap.status === 'excedido' ? 'acima do limite informado' : 'perto do limite informado'} (${parts.join(' · ')}).`,
        'Conferir o ato de outorga/dispensa e a vazão medida; reduzir o tempo de bomba se o limite for real.');
    }
  }

  // Manutenção preventiva vencida (guia do eletricista, seção 6): só
  // alerta com registro real vencido — item sem registro não alarma.
  if (state.maintenance) {
    const maint = maintenanceSummary(state.maintenance, now);
    if (maint.overdue.length) {
      add('manutencao-vencida', 'atencao',
        `Manutenção preventiva vencida: ${maint.overdue.join('; ')}.`,
        'Fazer a verificação e registrar no cartão de manutenção; proteção sem teste pode falhar calada.');
    } else if (maint.dueSoon.length) {
      add('manutencao-vence-em-breve', 'info',
        `Manutenção vencendo em até 7 dias: ${maint.dueSoon.join('; ')}.`,
        'Aproveitar a próxima ida ao sítio e registrar no cartão de manutenção.');
    }
  }

  const flowRate = flow?.litersPerMinute ?? 0;
  if (state.leakDetector) {
    // Detector com persistência (lib/vazamento.mjs): suspeita = atenção,
    // confirmado = crítico (fluxo-baixo confirmado segue atenção).
    const leak = leakSummary(state.leakDetector);
    if (leak.condition) {
      const lost = leak.lostLitersEstimate > 0 ? ` Perda estimada: ${leak.lostLitersEstimate} L.` : '';
      add(`vazamento-${leak.condition}`,
        leak.confirmed && leak.condition !== 'fluxo-baixo' ? 'critico' : 'atencao',
        `${leak.message} (${flowRate} L/min há ${leak.sinceMin} min${leak.confirmed ? ', confirmado' : ', observando'}).${lost}`,
        leak.condition === 'vazamento'
          ? 'Conferir tubulação/válvulas e o sensor de fluxo; fechar o registro se for vazamento real.'
          : 'Conferir tubulação, válvulas, filtro e sensor de fluxo antes de religar a irrigação.');
    }
  } else {
    if (flowRate > 0 && !pumps.irrigation.on && !pumps.well.on) add('fluxo-sem-bomba', 'atencao',
      `Fluxo de ${flowRate} L/min sem nenhuma bomba ligada — possível vazamento ou sensor de fluxo preso.`,
      'Conferir tubulação/válvulas e o sensor de fluxo.');
    if (pumps.irrigation.on && flowRate === 0 && pumps.irrigation.runtimeSec >= 120) add('irrigacao-sem-fluxo', 'atencao',
      'Irrigação ligada há mais de 2 min sem fluxo medido.',
      'Conferir válvula aberta, filtro entupido, ar na tubulação ou sensor de fluxo.');
  }

  return alerts.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}
