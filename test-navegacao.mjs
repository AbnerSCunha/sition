// Navegação por seções (pedido do Abner 2026-12-28): lateral no computador,
// barra inferior no celular, nenhum cartão removido.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8');

for (const page of ['controle', 'agenda', 'agua', 'seguranca', 'sistema']) {
  assert.ok(html.includes(`data-page="${page}"`), `página ${page} existe`);
  assert.ok(html.includes(`data-nav="${page}"`), `item de navegação ${page} existe`);
}
assert.ok(html.includes('class="grid page active" id="page-controle"'),
  'controle direto é a seção inicial');
assert.ok(html.includes('aria-label="Seções do painel"'), 'nav rotulada');
assert.ok(html.includes('aria-current'), 'seção atual anunciada');
assert.ok(html.includes('position:fixed') && html.includes('bottom:10px'),
  'celular: barra inferior fixa');
assert.ok(html.includes('id="alertsSummary"'), 'resumo de alertas no controle');

// Nenhum cartão some na reorganização (17 originais + resumo de alertas
// + câmeras, placeholder da pesquisa 10).
const cards = (html.match(/<section class="card/g) || []).length;
assert.equal(cards, 23, `23 cartões (17 + resumo + câmeras + firmware + checklist de campo + captação do poço + manutenção preventiva), achei ${cards}`);
for (const title of ['Clima no sítio', 'Reservatório', 'Bombas', 'Solo e vazão',
  'Setores do pomar', 'Programações', 'Modo de operação', 'Simulador de cenários',
  'Detecção de vazamento', 'Contatores e proteções', 'Alertas', 'Energia e custo',
  'Água da semana', 'Proteções ativas', 'Histórico', 'Backup e exportação',
  'Últimos acontecimentos', 'Câmeras', 'Checklist de campo', 'Manutenção preventiva']) {
  assert.ok(html.includes(title), `cartão "${title}" presente`);
}
console.log('test-navegacao: ok');
