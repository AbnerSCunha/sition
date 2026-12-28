# 🌱 Sition

Automação inteligente para sítio: uma central com **ESP32** controla a bomba
do poço artesiano que enche os reservatórios e a bomba de irrigação que rega
as plantas por zonas — com dashboard web, programações de horário e uma API
autenticada para um assistente de IA operar o sítio por chat.

> Estado atual: protótipo com ESP32 **simulado** (site + API funcionais).
> Hardware em fase de projeto.

## Segurança em primeiro lugar

- Relés do ESP32 comandam **contatores** dimensionados — nunca a bomba direto.
- **Boias elétricas** como intertravamento físico, independente do software:
  reservatório cheio corta o poço; nível baixo impede irrigação a seco.
- Bomba do poço automática: liga abaixo de 35%, desliga aos 95%.
- Tempo máximo por acionamento e comando com duração ("liga por 20 min").
- Histórico de todo acionamento com a origem (site, API, assistente, boia).
- ESP32 nunca exposto direto na internet: comunicação via MQTT.

## Rodando localmente

```bash
node server.mjs        # http://localhost:3333
npm test               # testes de segurança, regras, alertas, histórico, consumo, modos e comandos
API_TOKEN=segredo node server.mjs   # protege os comandos
```

## API

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/status` | Nível, bombas, zonas, solo, vazão, programações, alertas, modo de operação, histórico 24h e consumo estimado por bomba |
| POST | `/api/pumps/well` · `/api/pumps/irrigation` | `{ "on": true, "durationMin": 20 }` |
| POST | `/api/zones/:id` | Abre/fecha válvula da zona |
| GET/POST/PATCH/DELETE | `/api/schedules` | Programações de irrigação |
| GET | `/api/events` | Histórico de acionamentos e bloqueios |
| POST (comandos) | bombas, zonas, modo e programações aceitam `commandId` (repetir o mesmo não executa de novo; devolve `duplicate: true`) e `expiresAt`/`expiresInSec` (máx. 5 min; expirado = 410, não executa) |
| POST | `/api/mode` | Modo de operação: `normal`, `chuva`/`ferias` (suspendem a irrigação, poço segue enchendo) ou `pausa` (bloqueia as duas bombas); aceita `durationHours` ou `until` |
| GET | `/api/backup` · `/api/backup/events.csv` | Backup JSON (zonas, programações, limites, eventos) e eventos em CSV |
| POST | `/api/backup/import` | Importa backup validado (tudo ou nada; nunca liga bomba nem alonga rega além de 60 min) |

## Estrutura

- `public/` — dashboard web
- `api/` — funções serverless (deploy na Vercel)
- `server.mjs` — servidor local completo, sem dependências
- `firmware/` — esboço do firmware do ESP32
- `test.mjs` — testes automatizados

## Roadmap

MQTT + hardware real · umidade do solo pulando irrigação · detecção de
vazamento por fluxo · alertas · câmeras · energia solar
