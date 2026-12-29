# Firmware ESP32 — autonomia offline (especificação)

Modelo de referência testável: `lib/firmware.mjs` + `test-firmware.mjs`
(no simulado). O firmware real deve cumprir as mesmas regras; nenhuma
saída física é habilitada por este documento.

## Regras inegociáveis
1. **Saídas desligadas em todo boot** — queda de energia, watchdog ou
   OTA: relés nascem desligados (pull-down no gate/base) e religar bomba
   é sempre decisão nova das regras (agenda/manual/proteções), nunca
   memória do estado anterior.
2. **Autonomia sem internet** — programações e limites na NVS
   (versionados, com CRC), relógio no RTC DS3231 (sincroniza via NTP
   quando há rede; sem rede, o RTC manda). Proteções locais (boia,
   térmico, fluxo, tempo máximo) valem offline, sem depender de nuvem.
3. **Comando remoto expira** — comando MQTT carrega `commandId` +
   validade curta; vencido ou repetido não executa (idempotência dos
   dois lados: API e aparelho).
4. **Reconexão com backoff** — MQTT/Wi-Fi tentam de novo com espera
   crescente limitada (5 s → 300 s no modelo), sem martelar a rede
   rural nem queimar dados do 4G de reserva. Telemetria offline entra
   em fila limitada (288 amostras = 24 h a cada 5 min), descartando a
   mais antiga — fila cheia nunca trava o controle.
5. **Watchdog** — task watchdog (30 s no modelo) reinicia se o loop
   travar; contador de boots/resets e motivo do último boot ficam
   registrados e vão na telemetria.
6. **OTA só manual e seguro** — atualização apenas com bombas
   desligadas, rede presente, imagem assinada verificada no aparelho
   e partição de rollback; nunca automático, nunca com bomba ligada.

## Mapeamento modelo → aparelho
| Modelo (`lib/firmware.mjs`) | ESP32 real |
| --- | --- |
| `mqtt-drop/reconnect` + backoff | cliente MQTT/TLS (EMQX, pesquisa 09), LWT de offline |
| `watchdog-reset` | `esp_task_wdt`, motivo via `esp_reset_reason()` |
| `power-return` | boot com saídas em nível seguro antes de qualquer lógica |
| `nvs.configVersion` | NVS com namespace próprio + CRC + versão de esquema |
| `clock.source=rtc-ds3231` | DS3231 I2C com bateria; NTP só corrige |
| `telemetry.queuedOffline` | fila em RAM/flash limitada, envio ao reconectar |
| `ota-check` | `esp_https_ota` com assinatura + rollback (`CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`) |

## Antes de ligar hardware
- Homologar em bancada com carga falsa (lâmpada/contator sem bomba):
  boot, queda de rede, queda de energia, watchdog forçado, OTA
  interrompido no meio.
- Só depois, com o guia `docs/instalacao-eletricista.md` e as medições
  de campo (In da placa, aterramento, tensão em pico).
