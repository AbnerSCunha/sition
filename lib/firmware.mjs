// Autonomia offline do firmware (modelo de referência do ESP32 real).
// Regras que o firmware de verdade deve cumprir — aqui viram código
// testável no simulado, sem hardware:
//  - saídas nascem DESLIGADAS em todo boot (queda de energia, watchdog,
//    OTA): religar bomba é sempre decisão nova das regras, nunca memória;
//  - sem internet/MQTT a central segue autônoma: programações vêm da NVS
//    e o relógio do RTC (DS3231); comando remoto vencido não executa;
//  - reconexão MQTT com backoff exponencial limitado (não martela a rede
//    rural nem gasta dados 4G de reserva);
//  - telemetria offline entra em fila limitada (descarta o mais antigo,
//    nunca trava o controle);
//  - OTA só com bombas desligadas e rede presente, e nunca automático:
//    atualizar é ato explícito, com assinatura verificada no aparelho.

export const FIRMWARE_EVENTS = ['mqtt-drop', 'mqtt-reconnect', 'watchdog-reset', 'power-return', 'ota-check', 'nvs-save'];
export const RECONNECT_BASE_SEC = 5;
export const RECONNECT_MAX_SEC = 300;
export const TELEMETRY_QUEUE_LIMIT = 288; // 1 amostra/5 min = 24h offline

export function reconnectDelaySec(attempt) {
  const n = Math.max(0, Math.floor(attempt) || 0);
  return Math.min(RECONNECT_MAX_SEC, RECONNECT_BASE_SEC * 2 ** n);
}

export function freshFirmware(now = Date.now()) {
  return {
    version: '0.1.0-simulado',
    bootCount: 1,
    lastBootAt: new Date(now).toISOString(),
    lastBootReason: 'power-on',
    outputsSafeOnBoot: true,
    mqtt: { connected: true, reconnectAttempts: 0, nextRetrySec: null },
    watchdog: { timeoutSec: 30, resets: 0, lastResetAt: null },
    nvs: { schedulesStored: true, configVersion: 1, lastSavedAt: new Date(now).toISOString() },
    clock: { source: 'rtc-ds3231', syncedAt: new Date(now).toISOString() },
    telemetry: { intervalSec: 300, queuedOffline: 0, queueLimit: TELEMETRY_QUEUE_LIMIT },
    ota: { lastCheckAt: null, lastCheckAllowed: null, lastCheckReason: null },
  };
}

export function parseFirmwareSimRequest(body) {
  if (!body || typeof body !== 'object') return { error: 'corpo inválido' };
  if (!FIRMWARE_EVENTS.includes(body.event)) {
    return { error: `event deve ser um de: ${FIRMWARE_EVENTS.join(', ')}` };
  }
  return { event: body.event };
}

// Aplica um evento de firmware. ctx: { anyPumpOn, now }.
// Retorna { firmware, message, outputsMustTurnOff } — quem chama desliga
// bombas/válvulas quando outputsMustTurnOff (boot nunca religa nada).
export function applyFirmwareEvent(fw, event, ctx = {}) {
  const now = ctx.now ?? Date.now();
  const at = new Date(now).toISOString();
  const next = structuredClone(fw);
  let message;
  let outputsMustTurnOff = false;

  if (event === 'mqtt-drop') {
    next.mqtt.connected = false;
    next.mqtt.nextRetrySec = reconnectDelaySec(next.mqtt.reconnectAttempts);
    next.mqtt.reconnectAttempts += 1;
    message = `MQTT caiu — central segue autônoma (NVS + RTC); nova tentativa em ${next.mqtt.nextRetrySec}s (backoff limitado a ${RECONNECT_MAX_SEC}s)`;
  } else if (event === 'mqtt-reconnect') {
    next.mqtt.connected = true;
    next.mqtt.reconnectAttempts = 0;
    next.mqtt.nextRetrySec = null;
    next.telemetry.queuedOffline = 0;
    next.clock.syncedAt = at;
    message = 'MQTT reconectado — fila de telemetria enviada, relógio sincronizado, comandos vencidos descartados';
  } else if (event === 'watchdog-reset' || event === 'power-return') {
    next.bootCount += 1;
    next.lastBootAt = at;
    next.lastBootReason = event === 'watchdog-reset' ? 'watchdog' : 'power-return';
    next.outputsSafeOnBoot = true;
    next.mqtt.connected = false;
    next.mqtt.reconnectAttempts = 0;
    next.mqtt.nextRetrySec = reconnectDelaySec(0);
    if (event === 'watchdog-reset') {
      next.watchdog.resets += 1;
      next.watchdog.lastResetAt = at;
    }
    outputsMustTurnOff = true;
    message = event === 'watchdog-reset'
      ? 'Watchdog reiniciou a central — saídas desligadas no boot; bomba só religa por decisão nova das regras'
      : 'Energia voltou — saídas desligadas no boot; nada religa sozinho, agenda retoma pela NVS/RTC';
  } else if (event === 'ota-check') {
    const allowed = !ctx.anyPumpOn && next.mqtt.connected;
    next.ota.lastCheckAt = at;
    next.ota.lastCheckAllowed = allowed;
    next.ota.lastCheckReason = allowed
      ? 'bombas desligadas e rede presente — OTA pode ser iniciado manualmente (assinatura verificada no aparelho)'
      : ctx.anyPumpOn
        ? 'bomba ligada — OTA bloqueado até desligar'
        : 'sem rede/MQTT — OTA bloqueado até reconectar';
    message = `Verificação de OTA: ${next.ota.lastCheckReason}`;
  } else if (event === 'nvs-save') {
    next.nvs.configVersion += 1;
    next.nvs.schedulesStored = true;
    next.nvs.lastSavedAt = at;
    message = `Configuração salva na NVS (versão ${next.nvs.configVersion}) — programações sobrevivem a queda de energia e de internet`;
  } else {
    return { error: `evento desconhecido: ${event}` };
  }
  return { firmware: next, message, outputsMustTurnOff };
}

export function firmwareSummary(fw, ctx = {}) {
  const otaAllowedNow = !ctx.anyPumpOn && fw.mqtt.connected;
  return {
    ...structuredClone(fw),
    simulated: true,
    otaAllowedNow,
    autonomy: fw.mqtt.connected
      ? 'online — comandos e telemetria pelo MQTT; se a rede cair, a agenda segue pela NVS/RTC'
      : 'offline autônomo — programações da NVS com relógio RTC; proteções locais seguem valendo; telemetria em fila limitada',
    rules: [
      'saídas desligadas em todo boot (energia, watchdog, OTA) — religar é decisão nova',
      `reconexão MQTT com backoff ${RECONNECT_BASE_SEC}s→${RECONNECT_MAX_SEC}s (teto), sem martelar a rede`,
      'programações na NVS + relógio RTC: agenda roda sem internet',
      `telemetria offline em fila de até ${TELEMETRY_QUEUE_LIMIT} amostras (descarta a mais antiga)`,
      'OTA só manual, com bombas desligadas, rede presente e assinatura verificada',
    ],
  };
}
