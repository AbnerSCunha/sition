// Prontidão para sair do simulado: junta os portões que já existem
// (checklist de campo, tarifa salva, vazão do poço, manutenção) num
// veredito único de DADOS. Não dimensiona, não compra e não autoriza
// ligar hardware: autenticação/papéis e compra/instalação seguem sendo
// decisões do Abner, fora desta conta. Função pura — campo ausente vira
// pendência nomeada, nunca medição inventada.

export function readiness({ field = null, tariff = null, wellCapture = null,
  maintenance = null } = {}) {
  const readyFor = field?.readyFor ?? {};
  const gates = [];
  const gate = (id, label, status, detail, next = null) =>
    gates.push({ id, label, status, detail, next });

  gate('eletrica', 'Dimensionamento elétrico',
    readyFor.dimensionamentoEletrico ? 'pronto' : 'pendente',
    readyFor.dimensionamentoEletrico
      ? 'placas, aterramento, tensão e cabo coletados — dá para fechar contator/térmico/DPS'
      : 'faltam medições elétricas do checklist (placas, aterramento, tensão, cabo)',
    readyFor.dimensionamentoEletrico ? null
      : 'coletar os itens elétricos do checklist de campo');

  const flowKnown = wellCapture?.flowLitersPerSecond != null;
  gate('agua', 'Nível e captação do poço',
    readyFor.sensorNivel && flowKnown ? 'pronto' : 'pendente',
    [
      readyFor.sensorNivel ? 'reservatório medido (sensor/boias definidos)'
        : 'reservatório ainda não medido (sensor JSN-SR04T × TL-136 em aberto)',
      flowKnown ? `vazão do poço informada (${String(wellCapture.flowLitersPerSecond).replace('.', ',')} L/s)`
        : 'vazão do poço ainda não informada (balde cronometrado)',
    ].join('; '),
    readyFor.sensorNivel && flowKnown ? null
      : !readyFor.sensorNivel ? 'medir o reservatório no checklist de campo'
        : 'informar a vazão medida no cartão Captação do poço');

  const tariffSaved = tariff != null && tariff.provisional === false;
  gate('tarifa-outorga', 'Tarifa e outorga',
    readyFor.janelaTarifaria && tariffSaved && readyFor.limiteOutorga ? 'pronto' : 'pendente',
    [
      readyFor.janelaTarifaria ? 'conta de luz conferida' : 'conta de luz ainda não conferida',
      tariffSaved ? 'janela tarifária salva com os blocos reais'
        : 'janela tarifária ainda provisória',
      readyFor.limiteOutorga ? 'outorga/dispensa e vazão conferidas'
        : 'outorga/dispensa ainda não conferida',
    ].join('; '),
    readyFor.janelaTarifaria && tariffSaved && readyFor.limiteOutorga ? null
      : !readyFor.janelaTarifaria ? 'conferir a conta de luz no checklist de campo'
        : !tariffSaved ? 'salvar os blocos reais da janela tarifária'
          : 'conferir a situação da outorga/dispensa');

  gate('rede', 'Rede no sítio',
    readyFor.escolhaRede ? 'pronto' : 'pendente',
    readyFor.escolhaRede
      ? 'RSSI medido — dá para escolher Wi-Fi × ESP-NOW × LoRa'
      : 'RSSI ainda não medido no quadro, reservatório e pomar',
    readyFor.escolhaRede ? null : 'medir o sinal Wi-Fi (RSSI) nos três pontos');

  const maintTotal = maintenance?.total ?? 0;
  const maintRegistered = maintenance?.registered ?? 0;
  const overdue = maintenance?.overdue ?? [];
  gate('manutencao', 'Rotina de manutenção',
    overdue.length ? 'atencao'
      : maintTotal > 0 && maintRegistered === maintTotal ? 'pronto' : 'pendente',
    overdue.length ? `manutenção vencida: ${overdue[0]}`
      : maintTotal > 0 && maintRegistered === maintTotal
        ? 'todas as verificações com registro e em dia'
        : `${maintRegistered}/${maintTotal} verificações com registro — sem registro, sem vencimento inventado`,
    overdue.length ? 'fazer a manutenção vencida e registrar'
      : maintTotal > 0 && maintRegistered === maintTotal ? null
        : 'registrar as verificações quando forem feitas');

  const ready = gates.filter((g) => g.status === 'pronto').length;
  const nextGate = gates.find((g) => g.status !== 'pronto') ?? null;
  const status = ready === gates.length ? 'dados-completos'
    : ready > 0 ? 'parcial' : 'aguardando-medicoes';
  return {
    status,
    headline: status === 'dados-completos'
      ? '✅ Dados completos para dimensionar — compra e instalação seguem decisão sua'
      : `🧭 Prontidão de dados: ${ready}/${gates.length} portões prontos`,
    ready,
    total: gates.length,
    percent: Math.round((ready / gates.length) * 100),
    gates,
    nextGate: nextGate && { id: nextGate.id, label: nextGate.label, next: nextGate.next },
    field: field ? { done: field.done, total: field.total, pending: field.pending } : null,
    note: 'prontidão só de dados (checklist, tarifa, vazão, manutenção) — não dimensiona, não compra e não autoriza ligar hardware; autenticação/papéis e compra/instalação são decisões separadas',
  };
}
