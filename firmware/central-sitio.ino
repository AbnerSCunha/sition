// Sition — esboço do firmware do ESP32 (fase hardware)
// Bibliotecas: PubSubClient (MQTT), ArduinoJson
// Pinos provisórios — confirmar no projeto elétrico final.
#include <WiFi.h>
#include <PubSubClient.h>

const char* WIFI_SSID = "SUA_REDE";
const char* WIFI_PASS = "SUA_SENHA";
const char* MQTT_HOST = "seu-broker.exemplo.com";
const char* DEVICE_ID = "esp32-central-01";

const int PIN_RELE_POCO = 26;       // -> contator da bomba do poço
const int PIN_RELE_IRRIGACAO = 27;  // -> contator da bomba de irrigação
const int PIN_RELE_ZONA1 = 14;      // -> válvula solenoide zona 1
const int PIN_BOIA_ALTA = 34;       // entrada: boia nível alto (intertravamento físico também em série com o contator)
const int PIN_BOIA_BAIXA = 35;      // entrada: boia nível baixo
const int PIN_UMIDADE_SOLO = 32;    // analógico: sensor capacitivo
// Sensor ultrassônico JSN-SR04T (nível em %): TRIG 12, ECHO 13 (com divisor de tensão no ECHO)

WiFiClient wifi;
PubSubClient mqtt(wifi);

void aplicarComando(const String& topico, const String& payload) {
  bool ligar = payload.indexOf("\"on\":true") >= 0;
  // Segurança local: mesmo que a nuvem mande, boia manda mais.
  if (topico.endsWith("/pumps/well") && !(ligar && digitalRead(PIN_BOIA_ALTA) == HIGH))
    digitalWrite(PIN_RELE_POCO, ligar ? HIGH : LOW);
  if (topico.endsWith("/pumps/irrigation") && !(ligar && digitalRead(PIN_BOIA_BAIXA) == LOW))
    digitalWrite(PIN_RELE_IRRIGACAO, ligar ? HIGH : LOW);
  if (topico.endsWith("/zones/zona-1"))
    digitalWrite(PIN_RELE_ZONA1, ligar ? HIGH : LOW);
}

void setup() {
  pinMode(PIN_RELE_POCO, OUTPUT);
  pinMode(PIN_RELE_IRRIGACAO, OUTPUT);
  pinMode(PIN_RELE_ZONA1, OUTPUT);
  pinMode(PIN_BOIA_ALTA, INPUT);
  pinMode(PIN_BOIA_BAIXA, INPUT);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  mqtt.setServer(MQTT_HOST, 8883);
  // TODO fase hardware: reconexão, telemetria a cada 10s em
  // sitio/esp32-central-01/status, comandos em sitio/esp32-central-01/cmd/#,
  // horários salvos na NVS para operar sem internet, watchdog.
}

void loop() { mqtt.loop(); }
