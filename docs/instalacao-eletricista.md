# Sition — guia de instalação para o eletricista

Versão 1, 2026-12-28 (loop de melhorias). Base: pesquisas 01 (falhas
reais), 02 (sensor de nível), 03 (proteção elétrica) e 08 (outorga BA)
em `pesquisas/` do projeto, verificadas em fontes primárias
(WEG/Ebara/NBR 5410) onde indicado.

**Isto não é projeto fechado.** É a especificação do que o Sition espera
da instalação física, para o eletricista validar e dimensionar em campo.
Nenhum dimensionamento fecha sem os dados da seção 2. Trabalho em
quadro energizado só por profissional habilitado, com desenergização e
bloqueio conforme NR-10.

## 1. O que o sistema faz (e o que ele nunca faz)

- Duas bombas: **poço artesiano** (enche os reservatórios) e
  **irrigação** (encharca as bacias do pomar por zonas/válvulas).
- Um ESP32 pede o acionamento; o painel web (Sition) agenda, registra e
  alerta. **Software nunca é a única proteção**: toda proteção que
  importa existe em hardware, em série com a bobina do contator, e
  funciona com o ESP32 desligado, sem Wi-Fi e sem nuvem.
- Saídas nascem desligadas no boot e após queda de energia nada religa
  sozinho sem passar pelas proteções.

## 2. Levantar antes de dimensionar (questionário de campo)

- [ ] Foto da placa de cada motor: potência, tensão, **corrente nominal
      (In)**, fator de serviço. Conhecido hoje: caixa Ebara monofásica
      1 HP, 220 V, 60 Hz, capacitor 30 µF, protetor térmico 10 A, IP44
      (presumivelmente a bomba do poço — confirmar) e rede do sítio
      220 V. A bomba de irrigação ainda será comprada.
- [ ] Esquema de aterramento da entrada (TN/TT) e estado do eletrodo.
- [ ] Tensão no quadro em horário de pico e na partida da bomba
      (queda na partida denuncia cabo longo/fino ou rede fraca).
- [ ] Distância quadro→poço e quadro→irrigação, seção e estado dos
      cabos atuais.
- [ ] Reservatório: altura, material, distância tampa→nível máximo,
      ladrão (escape) existente.
- [ ] Conta de luz (classe/tarifa) e situação da outorga do poço —
      não é elétrico, mas define janela de desconto e volume permitido.

## 3. Arquitetura elétrica (por bomba)

Circuito de **comando**, tudo em série, fail-safe — qualquer item abre
a bobina sem depender de firmware:

```
emergência/seccionadora → contato NF do relé térmico (95-96)
→ boia (nível alto no poço / nível baixo na irrigação)
→ relé de nível do poço, anti-seco (só bomba do poço)
→ relé de subtensão (opcional, ver 4.5)
→ pedido do ESP32 (relé de interface) OU chave Manual
→ bobina do contator
```

A chave Manual/Automático pode pular o ESP32, **nunca** as proteções
em série. Rearme do térmico é manual: desarmou, alguém olha antes de
religar.

Circuito de **potência**: disjuntor do ramal → contator AC-3 → relé
térmico **ou** disjuntor-motor (um dos dois) → bomba. Quadro com DPS
na origem, DR 30 mA e barramento de equipotencialização (BEP).

## 4. Peça por peça

### 4.1 Contator
- Categoria **AC-3**, corrente de emprego ≥ In da placa, com margem
  (candidato 18–25 A AC-3 para motor de ~6–10 A: contato colado é a
  falha clássica e folga custa pouco). Tabela por cv trifásica **não**
  vale para monofásico — dimensionar pela In.
- **Contato auxiliar NA** ligado a entrada do ESP32 = feedback real de
  fechamento. O Sition já alarma e trava em divergência comando ×
  feedback (contato colado / contator que não fecha).
- Supressor/snubber RC na bobina AC, para proteger o relé de interface.

### 4.2 Sobrecarga
- Relé térmico classe 10 (ajuste na In, contato 95-96 NF na bobina,
  97-98 NA sinalizando ao ESP32) **ou** disjuntor-motor ajustável.
  Um ou outro, nunca os dois. Térmico não protege contra curto: exige
  disjuntor/fusível associado; em monofásico seguir o esquema de
  ligação do fabricante (condutor pelos polos conforme catálogo).
- Antes de comprar: confirmar o papel do protetor térmico de 10 A da
  caixa Ebara atual — pode ser o ajuste certo ou só o teto do aparelho.
- Partida direta chega a ~6×In (manual Ebara): disjuntor do ramal
  curva C/D que não desarme na partida; cabo dimensionado também para
  queda de tensão na distância real.

### 4.3 DPS (sobretensão)
- Linha aérea em região de trovoada (AQ2/AQ3 da NBR 5410): DPS é
  obrigatório. Classe II (8/20 µs) no quadro sem SPDA; classe I ou
  I+II na origem se houver para-raios.
- Conferir **In e Imax separados** (usual In 20 kA / Imax 40 kA) e Uc
  compatível com o esquema de aterramento real. "45 kA" de anúncio
  costuma ser Imax de marketing.
- Cabos de ligação curtos e retos (total ≤ 0,5 m), um DPS por condutor
  vivo (+ neutro em TN-S/TT), proteção de retaguarda e indicador de
  estado conferido na manutenção.

### 4.4 Aterramento e DR
- **Nunca terra isolado** para o quadro das bombas: eletrodo(s)
  interligado(s) ao BEP principal, PE contínuo até motor e caixas
  metálicas. Solo seco: 2–3 hastes de 2,4 m interligadas são ponto de
  partida; quem fecha é medição com terrohmímetro.
- DR ≤ 30 mA nos circuitos das bombas (área externa/molhada, NBR 5410
  5.1.3.2.2), **separado** do DR da eletrônica/ESP32 — fuga na bomba
  não apaga o monitoramento e vice-versa.
- DR desarmando = investigar isolação (megômetro; Ebara: ≤ 1 MΩ =
  desligar e reparar). Nunca "resolver" trocando por 100/300 mA no
  circuito que protege pessoas.

### 4.5 Subtensão (opcional, decidir com medição)
- Relé de falta de fase é inútil em monofásico. Se a tensão medida em
  pico/partida mostrar rede fraca, relé de mínima tensão monofásico
  220 V em série com a bobina, com retardo de religamento. Rede firme
  ⇒ esse dinheiro rende mais em DPS/aterramento.

### 4.6 Nível e anti-seco (hardware, não software)
- **Boias independentes são a segurança**: nível alto corta a bomba do
  poço, nível baixo corta a irrigação, ligadas em série na bobina —
  mesmo que o sensor contínuo, o ESP32 e a nuvem falhem juntos.
- Relé de nível condutivo com eletrodos no poço contra bomba rodando
  seca quando o nível dinâmico cai na estiagem.
- Sensor contínuo (JSN-SR04T na Fase 1, TL-136 4–20 mA na Fase 2) é
  telemetria para o painel, nunca o limite rígido. Prever no quadro
  fonte/entrada para ele sem refazer a fiação (24 V + 4–20 mA na Fase 2).
- Sensor de fluxo na saída de cada bomba (pulso p/ ESP32): o Sition já
  detecta vazamento, rompimento e bomba sem fluxo e trava a irrigação.

### 4.7 Quadro e eletrônica
- Caixa IP65 à sombra e elevada, cabos só por baixo com prensa-cabos,
  membrana respirável ePTFE, verniz na placa, isca em gel **fora** do
  quadro. Nunca furar a base (formiga), nunca inseticida dentro.
- Fonte dos relés separada da lógica do ESP32; validar que o módulo
  relé desliga de verdade com o sinal de 3,3 V (módulo 5 V ativo-baixo
  pode ficar meio-ligado — risco real de não desligar).
- RTC DS3231 + watchdog: agenda offline sem depender de internet/NTP.
- Identificar cada condutor e deixar o esquema unifilar impresso
  dentro da porta do quadro.

## 5. Comissionamento — testar cada proteção na mão

Nenhuma proteção entra em serviço sem ser provocada fisicamente, com o
resultado registrado (data, quem testou):

1. Boia de nível alto levantada ⇒ bomba do poço não liga / desliga.
2. Boia de nível baixo abaixada ⇒ irrigação não liga / desliga.
3. Eletrodos do relé de nível fora d'água ⇒ poço não liga.
4. Térmico desarmado (botão de teste) ⇒ bobina abre, painel mostra
   desarme, religar só após rearme manual.
5. DR: botão de teste + fuga provocada com instrumento.
6. Emergência acionada ⇒ tudo desliga, inclusive em Manual.
7. Chave em Manual ⇒ bomba liga sem ESP32, mas **não** com boia
   atuada nem térmico desarmado.
8. ESP32 desligado/sem Wi-Fi ⇒ nenhuma bomba liga sozinha; agenda
   local (RTC) segue as regras e as proteções.
9. Queda e volta de energia ⇒ nada religa fora das proteções; painel
   registra a interrupção.
10. Feedback do contator: painel confere comando × contato auxiliar;
    divergência simulada gera alarme e trava.
11. Medir e registrar: In real em regime, tensão na partida, queda no
    cabo, resistência de terra, isolação do motor/cabo do poço.
12. Conferir ladrão do reservatório desobstruído e vazão real da bomba
    do poço (L/s) — fecha também a pergunta da outorga (pesquisa 08:
    dispensa prática ≤ 0,5 L/s, cadastro obrigatório mesmo dispensado).

## 6. Manutenção mínima (registrar no painel)

- Mensal: indicador do DPS, teste do DR, boias livres de lodo/alga.
- Antes da seca: eletrodos do relé de nível limpos, nível dinâmico do
  poço, estado das hastes/conexões de terra.
- Anual ou após raio próximo: isolação, aperto de bornes (contator e
  térmico), resistência de terra, supressor da bobina.

## 7. O que NÃO fazer

- Não ligar bomba direto no relé do ESP32 sem contator.
- Não pular boia/térmico "só pra testar" e esquecer o jumper.
- Não criar terra separado, não anular DR, não rearme automático do
  térmico.
- Não fechar compra de contator/térmico/cabo antes da In da placa e
  das distâncias medidas (seção 2).
