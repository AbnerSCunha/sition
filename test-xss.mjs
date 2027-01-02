// XSS armazenado no painel: texto vindo da API (nome de zona/câmera,
// mensagem de evento/alerta, resumo do dia) é dado, nunca HTML nem código.
// esc() cobre & < > " ' — mas entidade em atributo onclick é decodificada
// pelo navegador antes do JS rodar, então label não entra em onclick:
// exclusão recebe só o id e busca o rótulo no mapa knownLabels.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8');
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

// esc() escapa os cinco caracteres perigosos.
const escSrc = html.match(/const esc = v =>[^\n]+/)[0];
const esc = eval(escSrc.replace('const esc =', ''));
assert.equal(esc(`<img src=x onerror="a('b')">&`), '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;'); n++;
assert.equal(esc(null), ''); n++;

// Nenhum onclick carrega label/texto livre — só id validado e constantes.
ok(!/onclick="[^"]*\$\{esc\(/.test(html), 'onclick com esc() (entidade decodifica antes do JS)');
ok(!/deleteZoneUi\('\$\{z\.id\}',/.test(html), 'deleteZoneUi sem label no atributo');
ok(!/deleteCameraUi\('\$\{c\.id\}',/.test(html), 'deleteCameraUi sem label no atributo');
ok(html.includes(`onclick="deleteZoneUi('\${z.id}')"`), 'excluir zona só com id');
ok(html.includes(`onclick="deleteCameraUi('\${c.id}')"`), 'excluir câmera só com id');
ok(/knownLabels\.get\('zone:' \+ id\)/.test(html), 'rótulo da zona vem do mapa');
ok(/knownLabels\.get\('cam:' \+ id\)/.test(html), 'rótulo da câmera vem do mapa');

// Cartões que montam innerHTML com texto da API passam por esc().
for (const frag of [
  '${esc(p.label)}', // bomba
  '${esc(label)}', // energia
  'esc(b.headline)', 'esc(a.text)', 'esc(a.action)', "esc(b.facts.join(' · '))", // resumo do dia
  'esc(s.alerts[0].message)', '${esc(a.message)}', '${esc(a.action)}', // alertas
  '${esc(zoneName(sc.zoneId))}', '${esc(sc.time)}', // programações
  '${esc(e.message)}', '${esc(e.source)}', // eventos
  '${esc(z.label)}', '${esc(c.label)}', // zonas e câmeras (já existiam)
]) ok(html.includes(frag), `escape presente: ${frag}`);

// E as formas cruas que vazavam não voltam.
for (const raw of ['${e.message}', '${a.message}', '${zoneName(sc.zoneId)}',
  "' + b.headline + '", "' + a.text + '", '${p.label}']) {
  ok(!html.includes(raw), `sem interpolação crua: ${raw}`);
}

console.log(`test-xss: ${n} verificações passando`);
