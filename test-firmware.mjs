import assert from 'node:assert';
import { freshFirmware, reconnectDelaySec, parseFirmwareSimRequest, applyFirmwareEvent, firmwareSummary } from './lib/firmware.mjs';

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

// Backoff exponencial com teto.
assert.equal(reconnectDelaySec(0), 5); n++;
assert.equal(reconnectDelaySec(1), 10); n++;
assert.equal(reconnectDelaySec(3), 40); n++;
assert.equal(reconnectDelaySec(20), 300); n++;

// Queda de MQTT: autônomo, retry agendado, tentativas sobem.
let fw = freshFirmware(0);
let r = applyFirmwareEvent(fw, 'mqtt-drop', { now: 1000 });
ok(!r.firmware.mqtt.connected && r.firmware.mqtt.nextRetrySec === 5, 'queda agenda retry 5s');
ok(!r.outputsMustTurnOff, 'queda de rede não desliga bomba (proteções locais seguem)');
r = applyFirmwareEvent(r.firmware, 'mqtt-drop', { now: 2000 });
ok(r.firmware.mqtt.nextRetrySec === 10, 'segunda queda dobra o backoff');

// Reconexão zera tentativas e limpa a fila.
r = applyFirmwareEvent(r.firmware, 'mqtt-reconnect', { now: 3000 });
ok(r.firmware.mqtt.connected && r.firmware.mqtt.reconnectAttempts === 0, 'reconexão zera backoff');
ok(r.firmware.telemetry.queuedOffline === 0, 'fila de telemetria enviada');

// Watchdog e retorno de energia: boot novo, saídas desligadas.
const wd = applyFirmwareEvent(r.firmware, 'watchdog-reset', { now: 4000 });
ok(wd.outputsMustTurnOff && wd.firmware.bootCount === 2 && wd.firmware.watchdog.resets === 1, 'watchdog: boot seguro');
const pr = applyFirmwareEvent(wd.firmware, 'power-return', { now: 5000 });
ok(pr.outputsMustTurnOff && pr.firmware.bootCount === 3 && pr.firmware.lastBootReason === 'power-return', 'energia voltou: nada religa sozinho');
ok(!pr.firmware.mqtt.connected && pr.firmware.mqtt.nextRetrySec === 5, 'boot agenda reconexão');

// OTA: bloqueado com bomba ligada ou sem rede; liberado só parado+online.
ok(!applyFirmwareEvent(freshFirmware(0), 'ota-check', { anyPumpOn: true }).firmware.ota.lastCheckAllowed, 'OTA bloqueado com bomba ligada');
ok(!applyFirmwareEvent(pr.firmware, 'ota-check', { anyPumpOn: false }).firmware.ota.lastCheckAllowed, 'OTA bloqueado offline');
ok(applyFirmwareEvent(freshFirmware(0), 'ota-check', { anyPumpOn: false }).firmware.ota.lastCheckAllowed, 'OTA liberado parado e online');

// NVS versiona a configuração salva.
const saved = applyFirmwareEvent(freshFirmware(0), 'nvs-save', { now: 6000 });
ok(saved.firmware.nvs.configVersion === 2 && saved.firmware.nvs.schedulesStored, 'NVS salva e versiona');

// Validação e resumo.
ok(parseFirmwareSimRequest({ event: 'explodir' }).error, 'evento inválido recusado');
ok(parseFirmwareSimRequest({ event: 'mqtt-drop' }).event === 'mqtt-drop', 'evento válido aceito');
ok(applyFirmwareEvent(fw, 'explodir').error, 'apply recusa evento desconhecido');
const sum = firmwareSummary(pr.firmware, { anyPumpOn: false });
ok(sum.simulated && !sum.otaAllowedNow && sum.autonomy.includes('offline'), 'resumo offline autônomo');

console.log(`test-firmware: ${n} verificações OK`);
