import assert from 'node:assert/strict';
import { tankAutonomy } from './lib/autonomia.mjs';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const tank = { levelPercent: 62, capacityLiters: 5000 };
const plan = { items: [
  { status: 'fora-da-janela', estimatedLiters: 300 },
  { status: 'prevista', estimatedLiters: 160 },
  { status: 'segurada', estimatedLiters: 999 },
] };

// 62% de 5.000 L = 3.100 L; reserva 15% = 750 L; úteis 2.350 L.
let a = tankAutonomy({ tank, plan, plannedNext7Liters: 1380 });
ok(a.currentLiters === 3100 && a.reserveLiters === 750 && a.usableLiters === 2350, 'litros atuais/reserva/úteis');
ok(a.next48Liters === 460, 'segurada não conta nas 48h');
ok(a.covers48h === true && a.after48Liters === 1890, 'cobre 48h e sobra 1.890 L úteis');
ok(a.dailyPlannedLiters === 197.1 && a.autonomyDays === 11.9, 'autonomia pelo planejado semanal');
ok(a.status === 'confortavel', 'status confortável');

// Nível na reserva: nada útil, crítico mesmo sem rega.
a = tankAutonomy({ tank: { levelPercent: 15, capacityLiters: 5000 }, plan: { items: [] }, plannedNext7Liters: 0 });
ok(a.usableLiters === 0 && a.status === 'critico', '15% = crítico, zero útil');
ok(a.autonomyDays === null && a.dailyPlannedLiters === null, 'sem consumo planejado não inventa dias');

// Pouca água para as próximas 48h.
a = tankAutonomy({ tank: { levelPercent: 20, capacityLiters: 5000 }, plan, plannedNext7Liters: 1380 });
ok(a.usableLiters === 250 && a.covers48h === false && a.after48Liters === -210, 'não cobre 48h, falta 210 L');
ok(a.status === 'insuficiente-48h', 'status insuficiente-48h');

// Cobre 48h mas menos de 3 dias de autonomia = atenção.
a = tankAutonomy({ tank: { levelPercent: 30, capacityLiters: 5000 }, plan: { items: [] }, plannedNext7Liters: 2100 });
ok(a.autonomyDays === 2.5 && a.status === 'atencao', '2,5 dias = atenção');

// Rega prevista sem vazão: litro desconhecido, cobertura não afirmada.
a = tankAutonomy({ tank, plan: { items: [{ status: 'prevista', estimatedLiters: null }] }, plannedNext7Liters: null });
ok(a.next48Liters === null && a.covers48h === null && a.after48Liters === null, 'sem vazão não inventa litro');
ok(a.status === 'sem-consumo-planejado', 'sem base de consumo, status honesto');

// Entradas inválidas não quebram nem geram número absurdo.
a = tankAutonomy({ tank: { levelPercent: 140, capacityLiters: 5000 } });
ok(a.currentLiters === 5000, 'nível acima de 100 é limitado');
a = tankAutonomy({});
ok(a.currentLiters === 0 && a.status === 'critico', 'sem dados = crítico, não conforto');

console.log(`test-autonomia: ${n} verificações passando`);
