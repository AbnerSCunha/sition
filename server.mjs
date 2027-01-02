// Sition — API protótipo com ESP32 simulado
// Sem dependências: rode com `node server.mjs` (Node 18+)
// Na versão real, o estado abaixo vem do ESP32 via MQTT e os comandos
// são publicados no tópico do dispositivo, em vez de alterar o objeto local.
import http from 'node:http';
import { soilAssessment } from './lib/regras.mjs';
import { deriveAlerts } from './lib/alertas.mjs';
import { seedHistory, recordSample, summarizeHistory } from './lib/historico.mjs';
import { seedEnergy, recordEnergy, estimateEnergy, ENERGY_DEFAULTS } from './lib/consumo.mjs';
import { freshMode, parseModeRequest, effectiveMode, modeBlocks, modeSummary, modeAgendaReason, MODES } from './lib/modos.mjs';
import { freshCommandRegistry, runCommand, commandRegistrySummary, parseCommand } from './lib/comandos.mjs';
import { exportBackup, eventsCsv, parseBackup, applyBackup } from './lib/backup.mjs';
import { createZone, updateZone, deleteZone, openZonesFlowLpm } from './lib/zonas.mjs';
import { seedWeeklyWater, recordWater, weeklyReport, weeklyCsv } from './lib/relatorio.mjs';
import { freshScenario, applyScenario, scenarioSummary, scenarioPumpBlock, scenarioTick } from './lib/cenarios.mjs';
import { freshWeather, parseWeatherRequest, weatherAssessment, weatherSummary } from './lib/clima.mjs';
import { freshLeakDetector, evaluateLeak, leakSummary, parseFlowSimRequest } from './lib/vazamento.mjs';
import { freshContactors, evaluateContactors, contactorSummary, contactorStartBlock, parseContactorSimRequest } from './lib/contator.mjs';
import { freshTariff, parseTariffRequest, tariffSummary, insideTariff, formatBlocks } from './lib/tarifa.mjs';
import { freshCameras, createCamera, updateCamera, deleteCamera, cameraSummary } from './lib/cameras.mjs';
import { freshFirmware, parseFirmwareSimRequest, applyFirmwareEvent, firmwareSummary } from './lib/firmware.mjs';
import { freshFieldChecklist, updateFieldItem, fieldChecklistView, fieldSummary } from './lib/campo.mjs';
import { freshWellCapture, recordWellCapture, parseWellCaptureRequest, wellCaptureSummary } from './lib/captacao.mjs';
import { tankRecharge } from './lib/recarga.mjs';
import { tankAutonomy } from './lib/autonomia.mjs';
import { plan48h } from './lib/plano.mjs';
import { scheduleHealth } from './lib/conflitos.mjs';
import { freshMaintenance, updateMaintenance, maintenanceView, maintenanceSummary } from './lib/manutencao.mjs';
import { readiness } from './lib/prontidao.mjs';
import { dailyBrief } from './lib/resumo.mjs';
import { createSchedule, updateSchedule, deleteSchedule } from './lib/programacoes.mjs';
import { parsePumpCommand, parseValveCommand } from './lib/bombas.mjs';
import { validateWriteBody, COMMAND_SOURCES } from './lib/fontes.mjs';
import { parseJsonBody, checkContentType, MAX_BODY_BYTES } from './lib/corpo.mjs';
import { SECURITY_HEADERS, API_HEADERS } from './lib/cabecalhos.mjs';
import { freshWriteLimiter, checkWrite, writeLimiterSummary } from './lib/limite.mjs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PORT = process.env.PORT || 3333;
const API_TOKEN = process.env.API_TOKEN || ''; // defina em produção
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------- Estado simulado do ESP32 ----------
const freshState = () => {
  const s = {
  device: { id: 'esp32-central-01', online: true, firmware: '0.1.0-simulado', rssiDbm: -58, uptimeSec: 0 },
  tank: { levelPercent: 62, capacityLiters: 5000, highFloat: false, lowFloat: false, sensorStatus: 'ok' },
  soil: { moisturePercent: 38, limitPercent: 55, layers: [{ depthCm: 15, percent: 38 }, { depthCm: 40, percent: 44 }] },
  flow: { litersPerMinute: 0, totalLitersToday: 0 },
  pumps: {
    well:       { label: 'Bomba do poço artesiano', on: false, mode: 'auto', runtimeSec: 0, maxRuntimeMin: 120, autoStartBelowPercent: 35, autoStopAtPercent: 95, remainingMin: null, manualHold: false, lockout: false },
    irrigation: { label: 'Bomba de irrigação',      on: false, mode: 'auto', runtimeSec: 0, maxRuntimeMin: 60,  blockBelowPercent: 15 , remainingMin: null, manualHold: false, lockout: false },
  },
  zones: [
    { id: 'zona-1', label: 'Zona 1 — Horta', crop: 'Horta', flowLpm: 8, soilTargetPercent: 55, valveOn: false },
    { id: 'zona-2', label: 'Zona 2 — Frutíferas', crop: 'Frutíferas', flowLpm: 10, soilTargetPercent: 55, valveOn: false },
  ],
  schedules: [
    { id: 'sch-1', target: 'irrigation', zoneId: 'zona-1', time: '06:00', durationMin: 20, days: ['seg','qua','sex'], enabled: true, skipIfSoilAbovePercent: 55 },
    { id: 'sch-2', target: 'irrigation', zoneId: 'zona-2', time: '17:30', durationMin: 30, days: ['ter','qui','sab'], enabled: true, skipIfSoilAbovePercent: 55 },
  ],
  events: [],
  };
  // Histórico 24h simulado (série inicial gerada; pontos novos do estado).
  s.history = seedHistory(s, Date.now());
  s.energy = seedEnergy();
  s.waterWeek = seedWeeklyWater(s.zones, s.schedules, Date.now());
  s.operationMode = freshMode();
  s.scenarioState = freshScenario();
  s.weather = freshWeather();
  s.leakDetector = freshLeakDetector();
  s.contactors = freshContactors();
  s.tariff = freshTariff();
  s.cameras = freshCameras();
  s.firmwareState = freshFirmware();
  s.fieldChecklist = freshFieldChecklist();
  s.wellCapture = freshWellCapture();
  s.maintenance = freshMaintenance();
  return s;
};
let state = freshState();
let scheduleSeq = 3;
let commandRegistry = freshCommandRegistry();
// Limite de taxa das escritas: fora do estado, o reset do simulador não zera.
const writeLimiter = freshWriteLimiter();


// Agenda inteligente (rodada 2 do Codex): a central decide se a rega programada acontece.
// Fusão 0.4.0 (Codex): próxima avaliação + motivos detalhados da agenda.
const DAY_INDEX = { dom: 0, seg: 1, ter: 2, qua: 3, qui: 4, sex: 5, sab: 6 };
function nextEvaluation(now) {
  let best = null;
  for (const sc of state.schedules.filter(s => s.enabled)) {
    const [h, m] = sc.time.split(':').map(Number);
    for (let add = 0; add < 8; add++) {
      const d = new Date(now); d.setDate(d.getDate() + add); d.setHours(h, m, 0, 0);
      if (d <= now) continue;
      if (!sc.days.some(day => DAY_INDEX[day] === d.getDay())) continue;
      if (!best || d < best.at) best = { at: d, scheduleId: sc.id, zoneId: sc.zoneId, time: sc.time, durationMin: sc.durationMin };
      break;
    }
  }
  return best && { ...best, at: best.at.toISOString() };
}
// Janela tarifária configurável em até 3 blocos (lib/tarifa.mjs, pesquisa 04);
// provisória 21h30–06h até Abner confirmar a tarifa real e salvar os blocos.
const insideTariffAt = (at) => insideTariff(state.tariff, at);
function agendaDecision() {
  const reasons = [];
  const modeReason = modeAgendaReason(state.operationMode);
  if (modeReason) reasons.push(modeReason);
  const scenarioBlock = scenarioPumpBlock(state);
  if (scenarioBlock) reasons.push(scenarioBlock);
  if (state.tank.levelPercent <= 15) reasons.push('reservatório ≤15%');
  // Fusão rodada 4 (regras.mjs validado 28/28): veto de solo só com as
  // duas profundidades (15/40 cm) úmidas e leitura fresca; leitura
  // ausente/vencida gera alerta e a agenda segue (pesquisa 06).
  const at = Date.now();
  const calibration = state.soil.layers.map(l => ({ depthCm: l.depthCm, dry: 0, field: 100, min: 0, max: 100 }));
  const readings = state.soil.layers.map(l => ({ at, raw: l.percent, valid: true }));
  const soil = soilAssessment(readings, calibration, state.soil.limitPercent, at);
  if (soil.veto) reasons.push('solo úmido nas duas profundidades (≥' + state.soil.limitPercent + '%)');
  // Veto de clima: chuva prevista ≥8 mm/24h com previsão fresca pula a
  // rega programada; previsão ausente/vencida alerta e a agenda segue.
  const weather = weatherAssessment(state.weather, at);
  if (weather.veto) reasons.push(weather.reason);
  // Janela tarifária provisória em blocos (até 3, pesquisa 04); confirmar tarifa real.
  const insideTariff = insideTariffAt(at);
  if (!insideTariff) reasons.push(`fora da janela tarifária${state.tariff.provisional ? ' provisória' : ''} (${formatBlocks(state.tariff.blocks)})`);
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Bahia' }));
  const plan = plan48h({ schedules: state.schedules, zones: state.zones, tariff: state.tariff, now: at,
    blockers: { modeReason, modeUntil: state.operationMode.until, scenarioBlock,
      tankLow: state.tank.levelPercent <= 15, soilVeto: soil.veto,
      weatherVeto: weather.veto, weatherReason: weather.reason } });
  return { scheduleHealth: scheduleHealth({ schedules: state.schedules, zones: state.zones,
      maxRuntimeMin: state.pumps.irrigation.maxRuntimeMin }), plan48h: plan, autonomy: tankAutonomy({ tank: state.tank, plan,
      plannedNext7Liters: weeklyReport(state.waterWeek, state.zones, state.schedules, at).totals.plannedNext7Liters }),
    recharge: tankRecharge({ tank: state.tank, wellPump: state.pumps.well,
      flowLitersPerSecond: state.wellCapture.config.flowLitersPerSecond,
      irrigationOn: state.pumps.irrigation.on, irrigationFlowLpm: openZonesFlowLpm(state.zones), nowMs: at,
      tariff: state.tariff, energy: { powerKw: ENERGY_DEFAULTS.powerKw.well,
        pricePerKwhBrl: ENERGY_DEFAULTS.pricePerKwhBrl,
        irrigantDiscountPercent: ENERGY_DEFAULTS.irrigantDiscountPercent } }), wouldIrrigate: reasons.length === 0, reasons, alerts: [...soil.alerts, ...weather.alerts],
    weather: weatherSummary(state.weather, at),
    soil: { veto: soil.veto, reason: soil.reason, layers: soil.layers },
    tariff: tariffSummary(state.tariff, at),
    evaluatedAt: now.toISOString(), nextEvaluation: nextEvaluation(now),
    rules: ['pular com chuva prevista ≥8 mm/24h (previsão fresca ≤6h; sem previsão ou vencida, agenda segue com alerta)', 'pular só com solo ≥55% nas duas profundidades (15/40 cm); sensor falho = alerta, agenda segue', 'bloquear com reservatório ≤15%',
      `janela tarifária ${formatBlocks(state.tariff.blocks)}${state.tariff.provisional ? ' (provisória — confirmar tarifa real)' : ''} em até 3 blocos`,
      'modo chuva/férias suspende a irrigação; pausa geral bloqueia as duas bombas'] };
}

function logEvent(type, message, source = 'sistema') {
  state.events.unshift({ id: `evt-${Date.now()}`, at: new Date().toISOString(), type, message, source });
  state.events = state.events.slice(0, 100);
}

// ---------- Regras de segurança (espelham o firmware real) ----------
// Modo vencido volta ao normal uma vez, com registro.
function applyModeExpiry() {
  const eff = effectiveMode(state.operationMode);
  if (eff.expired) {
    state.operationMode = freshMode();
    logEvent('modo', `${MODES[eff.expiredFrom].label} venceu — operação voltou ao normal`);
  }
}
// Troca de modo: ativar pausa desliga as duas; chuva/férias desligam a
// irrigação (desligar é o lado seguro; religar exige voltar ao normal).
function setMode(body) {
  const { modeState, error } = parseModeRequest(body);
  if (error) return { error, status: 400 };
  state.operationMode = modeState;
  const blocks = MODES[modeState.mode].blocks;
  for (const id of blocks) if (state.pumps[id].on) setPump(id, false, 'modo');
  const untilTxt = modeState.until ? ` até ${modeState.until}` : '';
  logEvent('modo', `${MODES[modeState.mode].label} ativado${untilTxt}`, modeState.source);
  return { ok: true, mode: modeSummary(state.operationMode) };
}

function setPump(id, on, source = 'api', durationMin = null) {
  const pump = state.pumps[id];
  if (!pump) return { error: 'bomba não encontrada', status: 404 };
  applyModeExpiry();
  if (on) {
    const blockedBy = modeBlocks(state.operationMode, id);
    if (blockedBy) {
      logEvent('bloqueio', `${pump.label} bloqueada: ${MODES[blockedBy.mode].label.toLowerCase()} ativo`, source);
      return { error: `${MODES[blockedBy.mode].label} ativo: volte ao modo normal para ligar`, status: 409 };
    }
  }
  if (on) {
    const blockedByScenario = scenarioPumpBlock(state);
    if (blockedByScenario) {
      logEvent('bloqueio', `${pump.label} bloqueada: ${blockedByScenario}`, source);
      return { error: blockedByScenario, status: 409 };
    }
  }
  if (on) {
    const contactorBlock = contactorStartBlock(state.contactors, id);
    if (contactorBlock) {
      logEvent('bloqueio', `${pump.label} bloqueada: ${contactorBlock}`, source);
      return { error: contactorBlock, status: 409 };
    }
  }
  if (on && id === 'irrigation' && state.tank.levelPercent <= pump.blockBelowPercent) {
    logEvent('bloqueio', `Irrigação bloqueada: nível do reservatório em ${state.tank.levelPercent.toFixed(0)}% (mínimo ${pump.blockBelowPercent}%)`, source);
    return { error: 'nível do reservatório abaixo do mínimo de segurança', status: 409 };
  }
  if (on && id === 'irrigation' && !state.zones.some(z => z.valveOn)) {
    logEvent('bloqueio', 'Irrigação bloqueada: nenhuma válvula de zona aberta', source);
    return { error: 'abra uma válvula de zona antes de ligar a irrigação', status: 409 };
  }
  if (on && id === 'well' && state.tank.levelPercent >= pump.autoStopAtPercent) {
    return { error: 'reservatório cheio: boia de nível alto acionada', status: 409 };
  }
  if (pump.on !== on) {
    pump.on = on;
    pump.runtimeSec = 0;
    if (on) { pump.manualHold = false; pump.lockout = false; }
    else if (COMMAND_SOURCES.includes(source)) pump.manualHold = true;
    else if (['temporizador','segurança'].includes(source)) pump.lockout = true;
    logEvent(on ? 'ligou' : 'desligou', `${pump.label} ${on ? 'ligada' : 'desligada'}${on && durationMin ? ` por ${durationMin} min` : ''}`, source);
    if (on && !insideTariffAt(Date.now())) {
      logEvent('tarifa', `${pump.label} ligada fora da janela tarifária (${formatBlocks(state.tariff.blocks)}) — energia sem desconto de irrigante`, source);
    }
  }
  pump.remainingMin = on && Number.isInteger(durationMin) && durationMin > 0 ? Math.min(durationMin, pump.maxRuntimeMin) : null;
  return { ok: true };
}

// Simulação acelerada: 1s real ≈ 1min de operação, para ver o nível mexer.
setInterval(() => {
  applyModeExpiry();
  const tick = scenarioTick(state);
  if (tick.powerOutage) { recordSample(state.history, state, Date.now()); return; }
  state.device.uptimeSec += 1;
  // 1 tick = 1 min simulado de operação: contabiliza energia das bombas
  // ligadas, classificado pela janela tarifária vigente.
  recordEnergy(state.energy, state.pumps, 1, insideTariffAt(Date.now()));
  recordWater(state.waterWeek, state.zones, state.pumps.irrigation.on, 1, Date.now());
  recordWellCapture(state.wellCapture, state.pumps.well.on, 1, Date.now());
  const { tank, pumps } = state;
  if (pumps.well.on && !tick.freezeLevel) tank.levelPercent = Math.min(100, tank.levelPercent + 0.35);
  if (pumps.irrigation.on) {
    if (!tick.freezeLevel) tank.levelPercent = Math.max(0, tank.levelPercent - 0.22);
    state.soil.moisturePercent = Math.min(85, state.soil.moisturePercent + 0.15); state.soil.layers.forEach((l,i)=>l.percent=Math.min(85,l.percent+(i?0.08:0.15)));
    state.flow.litersPerMinute = openZonesFlowLpm(state.zones);
    state.flow.totalLitersToday += state.flow.litersPerMinute;
  } else {
    state.flow.litersPerMinute = 0;
    state.soil.moisturePercent = Math.max(12, state.soil.moisturePercent - 0.01 * tick.soilDryFactor); state.soil.layers.forEach((l,i)=>l.percent=Math.max(12,l.percent-(i?0.005:0.01) * tick.soilDryFactor));
  }
  // Detector de vazamento/falha de fluxo (persistência; lib/vazamento.mjs).
  if (state.leakDetector.flowOverrideLpm != null) state.flow.litersPerMinute = state.leakDetector.flowOverrideLpm;
  const leak = evaluateLeak(state.leakDetector, { flowLpm: state.flow.litersPerMinute, irrigationOn: pumps.irrigation.on, wellOn: pumps.well.on, expectedFlowLpm: openZonesFlowLpm(state.zones) }, 1);
  if (leak.newlyConfirmed) logEvent('vazamento', `${leak.message} (confirmado após ${state.leakDetector.sinceMin} min)`, 'segurança');
  if (leak.action === 'desligar-irrigacao' && pumps.irrigation.on) setPump('irrigation', false, 'segurança');
  // Divergência comando × feedback do contator / térmico / DR (lib/contator.mjs).
  for (const a of evaluateContactors(state.contactors, pumps, 1)) {
    logEvent('contator', a.message, 'segurança');
    if (a.action === 'desligar-e-lockout' && pumps[a.pumpId].on) setPump(a.pumpId, false, 'segurança');
    else pumps[a.pumpId].lockout = true;
  }
  if (!tick.freezeLevel) { tank.highFloat = tank.levelPercent >= 95; tank.lowFloat = tank.levelPercent <= 15; }

  for (const [id, pump] of Object.entries(pumps)) {
    if (!pump.on) continue;
    pump.runtimeSec += 60;
    if (pump.remainingMin != null) {
      pump.remainingMin -= 1;
      if (pump.remainingMin <= 0) {
        setPump(id, false, 'temporizador');
        continue;
      }
    }
    if (pump.runtimeSec >= pump.maxRuntimeMin * 60) {
      setPump(id, false, 'segurança');
      logEvent('segurança', `${pump.label} desligada por tempo máximo (${pump.maxRuntimeMin} min)`);
    }
  }
  if (pumps.well.on && tank.levelPercent >= pumps.well.autoStopAtPercent) setPump('well', false, 'boia');
  if (pumps.irrigation.on && tank.levelPercent <= pumps.irrigation.blockBelowPercent) setPump('irrigation', false, 'boia');
  if (!pumps.well.on && pumps.well.mode === 'auto' && !pumps.well.manualHold && !pumps.well.lockout && !scenarioPumpBlock(state) && tank.levelPercent <= pumps.well.autoStartBelowPercent) setPump('well', true, 'automático');
  recordSample(state.history, state, Date.now());
}, 1000);

// ---------- HTTP ----------
const send = (res, status, body) => {
  // Sem CORS de propósito (lib/cabecalhos.mjs): painel é da mesma origem;
  // liberar `*` deixava qualquer site no navegador comandar as bombas.
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...API_HEADERS });
  res.end(JSON.stringify(body, null, 2));
};
// Lê o corpo com teto de tamanho (lib/corpo.mjs): JSON malformado é erro,
// nunca comando vazio — comando vazio no reset apagaria o estado.
const readBody = (req) => new Promise((resolve) => {
  const chunks = [];
  let size = 0;
  let tooBig = false;
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX_BODY_BYTES) { tooBig = true; chunks.length = 0; return; }
    if (!tooBig) chunks.push(c);
  });
  req.on('end', () => {
    if (tooBig) return resolve({ error: `corpo grande demais: máximo de ${MAX_BODY_BYTES / 1024} KiB`, status: 413 });
    const raw = Buffer.concat(chunks);
    const ct = checkContentType(req.headers['content-type'], raw.length > 0);
    if (ct) return resolve(ct);
    resolve(parseJsonBody(raw));
  });
  req.on('error', () => resolve({ error: 'falha ao ler o corpo do pedido', status: 400 }));
});

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const route = url.pathname;
  if (req.method === 'OPTIONS') return send(res, 204, {});

  if (route === '/' && req.method === 'GET') {
    const html = await readFile(path.join(__dirname, 'public', 'index.html'), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...SECURITY_HEADERS });
    return res.end(html);
  }
  if (route === '/api/health') return send(res, 200, { ok: true, deviceOnline: state.device.online });

  const isWrite = ['POST', 'PATCH', 'DELETE'].includes(req.method);
  if (isWrite) {
    const rate = checkWrite(writeLimiter);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      return send(res, 429, { error: 'muitas escritas seguidas: aguarde e tente de novo', retryAfterSec: rate.retryAfterSec });
    }
  }
  if (isWrite && API_TOKEN && req.headers.authorization !== `Bearer ${API_TOKEN}`) {
    return send(res, 401, { error: 'token inválido ou ausente' });
  }
  // Portão de escrita: corpo objeto + source externa conhecida (lib/fontes.mjs).
  let writeBody = {};
  let writeSource = 'api';
  if (isWrite) {
    const parsed = await readBody(req);
    if (parsed.error) return send(res, parsed.status, { error: parsed.error });
    writeBody = parsed.body;
    const v = validateWriteBody(writeBody);
    if (v.error) return send(res, v.status, { error: v.error });
    writeSource = v.source;
  }

  if (route === '/api/status' && req.method === 'GET') { const agenda = agendaDecision(); const alerts = deriveAlerts(state); const mode = modeSummary(state.operationMode); const maintenanceSummaryNow = maintenanceSummary(state.maintenance); const fieldSummaryNow = fieldSummary(state.fieldChecklist); return send(res, 200, { ...state, dailyBrief: dailyBrief({ alerts, agenda, mode, maintenance: maintenanceSummaryNow, field: fieldSummaryNow }), agenda, alerts, mode, scenario: scenarioSummary(state.scenarioState), weather: weatherSummary(state.weather), leak: leakSummary(state.leakDetector), contactors: contactorSummary(state.contactors, state.pumps), tariff: tariffSummary(state.tariff), cameraSummary: cameraSummary(state.cameras), fieldChecklist: fieldChecklistView(state.fieldChecklist), fieldSummary: fieldSummaryNow, wellCapture: wellCaptureSummary(state.wellCapture), maintenance: maintenanceView(state.maintenance), maintenanceSummary: maintenanceSummaryNow, readiness: readiness({ field: fieldSummaryNow, tariff: tariffSummary(state.tariff), wellCapture: wellCaptureSummary(state.wellCapture), maintenance: maintenanceSummaryNow }), firmware: firmwareSummary(state.firmwareState, { anyPumpOn: state.pumps.well.on || state.pumps.irrigation.on }), commands: commandRegistrySummary(commandRegistry), writeRate: writeLimiterSummary(writeLimiter), historySimulated: true, historySummary: summarizeHistory(state.history), energy: estimateEnergy(state.energy), waterReport: weeklyReport(state.waterWeek, state.zones, state.schedules, Date.now()) }); }
  if (route === '/api/events' && req.method === 'GET') return send(res, 200, { events: state.events });
  if (route === '/api/report/weekly' && req.method === 'GET') return send(res, 200, weeklyReport(state.waterWeek, state.zones, state.schedules, Date.now()));
  if (route === '/api/report/weekly.csv' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="sition-agua-semana.csv"', ...API_HEADERS });
    return res.end(weeklyCsv(weeklyReport(state.waterWeek, state.zones, state.schedules, Date.now())));
  }
  if (route === '/api/backup' && req.method === 'GET') return send(res, 200, exportBackup(state));
  if (route === '/api/backup/events.csv' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="sition-eventos.csv"', ...API_HEADERS });
    return res.end(eventsCsv(state.events));
  }
  if (route === '/api/backup/import' && req.method === 'POST') {
    const body = writeBody;
    const r = runCommand(commandRegistry, 'backup/import', body, () => {
      const { config, error } = parseBackup(body);
      if (error) return { status: 400, body: { error } };
      const { irrigationWithoutValve } = applyBackup(state, config);
      if (irrigationWithoutValve) setPump('irrigation', false, 'segurança');
      for (const sc of state.schedules) {
        const n = Number(sc.id.replace('sch-', ''));
        if (Number.isFinite(n) && n >= scheduleSeq) scheduleSeq = n + 1;
      }
      logEvent('backup', `Backup importado: ${config.zones.length} zonas, ${config.schedules.length} programações`, body.source || 'api');
      return { body: { ok: true, zones: state.zones, schedules: state.schedules } };
    });
    return send(res, r.status, r.body);
  }
  if (route === '/api/tariff' && req.method === 'GET') return send(res, 200, { tariff: tariffSummary(state.tariff) });
  if (route === '/api/tariff' && req.method === 'POST') {
    const body = writeBody;
    const r = runCommand(commandRegistry, 'tariff', body, () => {
      const { tariff, warnings, error } = parseTariffRequest(body);
      if (error) return { status: 400, body: { error } };
      state.tariff = tariff;
      logEvent('tarifa', tariff.provisional
        ? 'Janela tarifária voltou à provisória (21h30–06h)'
        : `Janela tarifária salva: ${formatBlocks(tariff.blocks)}`, body.source || 'api');
      return { body: { ok: true, tariff: tariffSummary(state.tariff), warnings } };
    });
    return send(res, r.status, r.body);
  }
  if (route === '/api/mode' && req.method === 'POST') {
    const body = writeBody;
    const r = runCommand(commandRegistry, 'mode', body, () => {
      const result = setMode(body);
      return result.error ? { status: result.status, body: result } : { body: result };
    });
    return send(res, r.status, r.body);
  }

  const pumpMatch = route.match(/^\/api\/pumps\/(well|irrigation)$/);
  if (pumpMatch && req.method === 'POST') {
    const body = writeBody;
    const parsed = parsePumpCommand(body, state.pumps[pumpMatch[1]]);
    if (parsed.error) return send(res, parsed.status, { error: parsed.error });
    const r = runCommand(commandRegistry, `pumps/${pumpMatch[1]}`, body, () => {
      const { on, durationMin, mode, source } = parsed.command;
      const result = setPump(pumpMatch[1], on, source, durationMin);
      // mode só muda se o comando não foi bloqueado: pedido que falhou
      // (409) não pode alterar estado em silêncio.
      if (!result.error && mode) state.pumps[pumpMatch[1]].mode = mode;
      return result.error ? { status: result.status, body: result } : { body: { ok: true, pump: state.pumps[pumpMatch[1]] } };
    });
    return send(res, r.status, r.body);
  }

  if (route === '/api/cameras' && req.method === 'GET') return send(res, 200, { cameras: state.cameras, cameraSummary: cameraSummary(state.cameras) });
  if (route === '/api/cameras' && req.method === 'POST') {
    const body = writeBody;
    const r = runCommand(commandRegistry, 'cameras/create', body, () => {
      const result = createCamera(state, body);
      if (result.error) return { status: result.status, body: { error: result.error } };
      logEvent('camera', `Ponto de câmera cadastrado: ${result.camera.label} (${result.camera.status})`, body.source || 'api');
      return { status: 201, body: { ok: true, camera: result.camera } };
    });
    return send(res, r.status, r.body);
  }
  const cameraMatch = route.match(/^\/api\/cameras\/([\w-]+)$/);
  if (cameraMatch && req.method === 'PATCH') {
    const body = writeBody;
    const r = runCommand(commandRegistry, `cameras/${cameraMatch[1]}/edit`, body, () => {
      const result = updateCamera(state, cameraMatch[1], body);
      if (result.error) return { status: result.status, body: { error: result.error } };
      logEvent('camera', `Ponto de câmera editado: ${result.camera.label} (${result.camera.status})`, body.source || 'api');
      return { body: { ok: true, camera: result.camera } };
    });
    return send(res, r.status, r.body);
  }
  if (cameraMatch && req.method === 'DELETE') {
    const body = writeBody;
    const r = runCommand(commandRegistry, `cameras/${cameraMatch[1]}/delete`, body, () => {
      const result = deleteCamera(state, cameraMatch[1]);
      if (result.error) return { status: result.status, body: { error: result.error } };
      logEvent('camera', `Ponto de câmera excluído: ${result.camera.label}`, body.source || 'api');
      return { body: { ok: true, camera: result.camera } };
    });
    return send(res, r.status, r.body);
  }

  if (route === '/api/field' && req.method === 'GET') return send(res, 200, { fieldChecklist: fieldChecklistView(state.fieldChecklist), fieldSummary: fieldSummary(state.fieldChecklist) });
  const fieldMatch = route.match(/^\/api\/field\/([\w-]+)$/);
  if (fieldMatch && req.method === 'PATCH') {
    const body = writeBody;
    const r = runCommand(commandRegistry, `field/${fieldMatch[1]}/edit`, body, () => {
      const result = updateFieldItem(state, fieldMatch[1], body);
      if (result.error) return { status: result.status, body: { error: result.error } };
      logEvent('campo', `Checklist de campo: ${result.item.label} → ${result.item.status}`, body.source || 'api');
      return { body: { ok: true, item: result.item, fieldSummary: fieldSummary(state.fieldChecklist) } };
    });
    return send(res, r.status, r.body);
  }

  if (route === '/api/well-capture' && req.method === 'GET') return send(res, 200, { wellCapture: wellCaptureSummary(state.wellCapture) });
  if (route === '/api/well-capture' && req.method === 'POST') {
    const body = writeBody;
    const r = runCommand(commandRegistry, 'well-capture', body, () => {
      const { config, error } = parseWellCaptureRequest(body, state.wellCapture.config);
      if (error) return { status: 400, body: { error } };
      state.wellCapture.config = config;
      logEvent('captacao', config.flowLitersPerSecond
        ? `Captação do poço configurada: vazão ${config.flowLitersPerSecond} L/s`
        : 'Captação do poço sem vazão informada — só o tempo de bomba é registrado', body.source || 'api');
      return { body: { ok: true, wellCapture: wellCaptureSummary(state.wellCapture) } };
    });
    return send(res, r.status, r.body);
  }

  if (route === '/api/maintenance' && req.method === 'GET') return send(res, 200, { maintenance: maintenanceView(state.maintenance), maintenanceSummary: maintenanceSummary(state.maintenance) });
  const maintenanceMatch = route.match(/^\/api\/maintenance\/([\w-]+)$/);
  if (maintenanceMatch && req.method === 'PATCH') {
    const body = writeBody;
    const r = runCommand(commandRegistry, `maintenance/${maintenanceMatch[1]}/edit`, body, () => {
      const result = updateMaintenance(state, maintenanceMatch[1], body);
      if (result.error) return { status: result.status, body: { error: result.error } };
      logEvent('manutencao', result.item.lastDoneAt
        ? `Manutenção registrada: ${result.item.label} (feita em ${result.item.lastDoneAt})`
        : `Registro de manutenção apagado: ${result.item.label}`, body.source || 'api');
      return { body: { ok: true, item: result.item, maintenanceSummary: maintenanceSummary(state.maintenance) } };
    });
    return send(res, r.status, r.body);
  }

  if (route === '/api/zones' && req.method === 'GET') return send(res, 200, { zones: state.zones });
  if (route === '/api/zones' && req.method === 'POST') {
    const body = writeBody;
    const r = runCommand(commandRegistry, 'zones/create', body, () => {
      const result = createZone(state, body);
      if (result.error) return { status: result.status, body: { error: result.error } };
      logEvent('zona', `Zona criada: ${result.zone.label} (válvula fechada)`, body.source || 'api');
      return { status: 201, body: { ok: true, zone: result.zone } };
    });
    return send(res, r.status, r.body);
  }

  const zoneMatch = route.match(/^\/api\/zones\/([\w-]+)$/);
  if (zoneMatch && req.method === 'POST') {
    const zone = state.zones.find((z) => z.id === zoneMatch[1]);
    if (!zone) return send(res, 404, { error: 'zona não encontrada' });
    const body = writeBody;
    const parsed = parseValveCommand(body);
    if (parsed.error) return send(res, parsed.status, { error: parsed.error });
    const r = runCommand(commandRegistry, `zones/${zone.id}`, body, () => {
      zone.valveOn = parsed.command.on;
      if (!zone.valveOn && !state.zones.some(z => z.valveOn) && state.pumps.irrigation.on) setPump('irrigation', false, 'segurança');
      logEvent(zone.valveOn ? 'ligou' : 'desligou', `Válvula da ${zone.label} ${zone.valveOn ? 'aberta' : 'fechada'}`, parsed.command.source);
      return { body: { ok: true, zone } };
    });
    return send(res, r.status, r.body);
  }

  if (zoneMatch && req.method === 'PATCH') {
    const body = writeBody;
    const r = runCommand(commandRegistry, `zones/${zoneMatch[1]}/edit`, body, () => {
      const result = updateZone(state, zoneMatch[1], body);
      if (result.error) return { status: result.status, body: { error: result.error } };
      logEvent('zona', `Zona editada: ${result.zone.label}`, body.source || 'api');
      return { body: { ok: true, zone: result.zone } };
    });
    return send(res, r.status, r.body);
  }
  if (zoneMatch && req.method === 'DELETE') {
    const body = writeBody;
    const r = runCommand(commandRegistry, `zones/${zoneMatch[1]}/delete`, body, () => {
      const result = deleteZone(state, zoneMatch[1]);
      if (result.error) return { status: result.status, body: { error: result.error } };
      if (result.irrigationWithoutValve) setPump('irrigation', false, 'segurança');
      logEvent('zona', `Zona excluída: ${result.zone.label}`, body.source || 'api');
      return { body: { ok: true, zone: result.zone } };
    });
    return send(res, r.status, r.body);
  }

  if (route === '/api/schedules' && req.method === 'GET') return send(res, 200, { schedules: state.schedules });
  if (route === '/api/schedules' && req.method === 'POST') {
    const body = writeBody;
    const r = runCommand(commandRegistry, 'schedules', body, () => {
      const result = createSchedule(state, body, `sch-${scheduleSeq}`);
      if (result.error) return { status: result.status, body: { error: result.error } };
      scheduleSeq++;
      logEvent('agenda', `Programação criada: ${result.schedule.zoneId} às ${result.schedule.time} por ${result.schedule.durationMin} min`, body.source || 'api');
      return { status: 201, body: { ok: true, schedule: result.schedule } };
    });
    return send(res, r.status, r.body);
  }
  const scheduleMatch = route.match(/^\/api\/schedules\/([\w-]+)$/);
  if (scheduleMatch && req.method === 'PATCH') {
    const body = writeBody;
    const r = runCommand(commandRegistry, `schedules/${scheduleMatch[1]}/edit`, body, () => {
      const result = updateSchedule(state, scheduleMatch[1], body);
      if (result.error) return { status: result.status, body: { error: result.error } };
      logEvent('agenda', `Programação editada: ${result.schedule.zoneId} às ${result.schedule.time} por ${result.schedule.durationMin} min${result.schedule.enabled ? '' : ' (pausada)'}`, body.source || 'api');
      return { body: { ok: true, schedule: result.schedule } };
    });
    return send(res, r.status, r.body);
  }
  if (scheduleMatch && req.method === 'DELETE') {
    const body = writeBody;
    const r = runCommand(commandRegistry, `schedules/${scheduleMatch[1]}/delete`, body, () => {
      const result = deleteSchedule(state, scheduleMatch[1]);
      if (result.error) return { status: result.status, body: { error: result.error } };
      logEvent('agenda', `Programação excluída: ${result.schedule.zoneId} às ${result.schedule.time}`, body.source || 'api');
      return { body: { ok: true, schedule: result.schedule } };
    });
    return send(res, r.status, r.body);
  }

  if (route === '/api/simulator/scenario' && req.method === 'POST') {
    const body = writeBody;
    const r = runCommand(commandRegistry, 'simulator/scenario', body, () => {
      const result = applyScenario(state, body);
      if (result.error) return { status: result.status, body: { error: result.error } };
      logEvent('cenario', result.message, body.source || 'api');
      return { body: { ok: true, scenario: result.summary, message: result.message } };
    });
    return send(res, r.status, r.body);
  }
  if (route === '/api/weather' && req.method === 'POST') {
    const body = writeBody;
    const r = runCommand(commandRegistry, 'weather', body, () => {
      const { weather, error } = parseWeatherRequest(body);
      if (error) return { status: 400, body: { error } };
      const wasSkipping = weatherAssessment(state.weather).veto;
      state.weather = weather;
      const summary = weatherSummary(state.weather);
      if (summary.skipIrrigation !== wasSkipping) {
        logEvent('clima', summary.skipIrrigation
          ? `Chuva prevista de ${summary.rainNext24hMm} mm/24h — rega programada será pulada`
          : 'Previsão sem chuva relevante — rega programada liberada pelo clima', body.source || 'api');
      }
      return { body: { ok: true, weather: summary } };
    });
    return send(res, r.status, r.body);
  }
  if (route === '/api/simulator/flow' && req.method === 'POST') {
    const body = writeBody;
    const r = runCommand(commandRegistry, 'simulator/flow', body, () => {
      const { flowOverrideLpm, error } = parseFlowSimRequest(body);
      if (error) return { status: 400, body: { error } };
      state.leakDetector.flowOverrideLpm = flowOverrideLpm;
      logEvent('vazamento', flowOverrideLpm == null
        ? 'Simulação de fluxo encerrada — sensor volta à leitura do estado'
        : `Fluxo simulado forçado em ${flowOverrideLpm} L/min (treino do detector)`, body.source || 'api');
      return { body: { ok: true, leak: leakSummary(state.leakDetector) } };
    });
    return send(res, r.status, r.body);
  }
  if (route === '/api/simulator/contactor' && req.method === 'POST') {
    const body = writeBody;
    const r = runCommand(commandRegistry, 'simulator/contactor', body, () => {
      const parsed = parseContactorSimRequest(body);
      if (parsed.error) return { status: 400, body: { error: parsed.error } };
      if (parsed.clearAll) { state.contactors = freshContactors(); }
      else state.contactors[parsed.pump].fault = parsed.fault;
      logEvent('contator', parsed.clearAll || !parsed.fault
        ? 'Simulação de falha de contator encerrada (manutenção feita)'
        : `Falha simulada de contator/proteção: ${state.pumps[parsed.pump].label} — ${parsed.fault}`, body.source || 'api');
      return { body: { ok: true, contactors: contactorSummary(state.contactors, state.pumps) } };
    });
    return send(res, r.status, r.body);
  }
  if (route === '/api/simulator/firmware' && req.method === 'POST') {
    const body = writeBody;
    const r = runCommand(commandRegistry, 'simulator/firmware', body, () => {
      const parsed = parseFirmwareSimRequest(body);
      if (parsed.error) return { status: 400, body: { error: parsed.error } };
      const result = applyFirmwareEvent(state.firmwareState, parsed.event,
        { anyPumpOn: state.pumps.well.on || state.pumps.irrigation.on });
      state.firmwareState = result.firmware;
      if (result.outputsMustTurnOff) {
        // Boot seguro: bombas desligadas e válvulas fechadas; religar é
        // decisão nova das regras (manual/automático), nunca memória.
        for (const pump of Object.values(state.pumps)) { pump.on = false; pump.remainingMin = null; }
        for (const zone of state.zones) zone.valveOn = false;
        state.device.online = true;
      }
      logEvent('firmware', result.message, body.source || 'api');
      return { body: { ok: true, message: result.message,
        firmware: firmwareSummary(state.firmwareState, { anyPumpOn: state.pumps.well.on || state.pumps.irrigation.on }) } };
    });
    return send(res, r.status, r.body);
  }
  if (route === '/api/simulator/reset' && req.method === 'POST') {
    const parsed = parseCommand(writeBody);
    if (parsed.error) return send(res, parsed.status, { error: parsed.error, ...(parsed.expired ? { expired: true } : {}) });
    state = freshState();
    commandRegistry = freshCommandRegistry();
    logEvent('sistema', 'Simulador reiniciado', writeSource);
    return send(res, 200, { ok: true });
  }

  return send(res, 404, { error: 'rota não encontrada', rotas: ['GET /api/status', 'POST /api/pumps/well', 'POST /api/pumps/irrigation', 'GET/POST /api/zones', 'POST/PATCH/DELETE /api/zones/:id', 'GET/POST /api/schedules', 'PATCH/DELETE /api/schedules/:id', 'GET /api/events', 'POST /api/mode', 'GET/POST /api/tariff', 'GET/POST /api/cameras', 'PATCH/DELETE /api/cameras/:id', 'GET/POST /api/well-capture', 'GET /api/field', 'PATCH /api/field/:id', 'GET /api/maintenance', 'PATCH /api/maintenance/:id', 'GET /api/backup', 'GET /api/backup/events.csv', 'POST /api/backup/import', 'GET /api/report/weekly', 'GET /api/report/weekly.csv', 'POST /api/simulator/scenario', 'POST /api/weather', 'POST /api/simulator/flow', 'POST /api/simulator/contactor', 'POST /api/simulator/firmware', 'POST /api/simulator/reset'] });
});

server.listen(PORT, () => console.log(`Sition (protótipo) em http://localhost:${PORT}`));
