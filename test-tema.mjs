// Tema claro/escuro/auto do painel: preferência salva, sistema respeitado,
// sem piscar na abertura e botões acessíveis (aria-pressed).
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8');

// Script no <head> decide o tema antes da pintura.
const head = html.slice(0, html.indexOf('</head>'));
assert.match(head, /localStorage\.getItem\('sition-theme'\)/);
assert.match(head, /prefers-color-scheme: dark/);
assert.match(head, /dataset\.theme = dark \? 'dark' : 'light'/);
assert.match(head, /name="color-scheme" content="dark light"/);

// Tema claro definido com contraste próprio, identidade preservada.
assert.match(html, /html\[data-theme="light"\]\{--text:#10231c/);
assert.match(html, /html\[data-theme="light"\] body\{background:/);
assert.match(html, /color-scheme:light/);
assert.match(html, /Inter/); // fonte da identidade segue
assert.match(html, /Siti<span>on<\/span>/); // só o "on" verde segue

// Botões Auto/Claro/Escuro acessíveis e persistência da escolha.
for (const pref of ['auto', 'light', 'dark']) {
  assert.match(html, new RegExp(`data-theme-pref="${pref}" aria-pressed="(true|false)" onclick="setTheme\\('${pref}'\\)"`));
}
assert.match(html, /role="group" aria-label="Tema do painel"/);
assert.match(html, /localStorage\.setItem\('sition-theme', pref\)/);
assert.match(html, /addEventListener\('change', applyTheme\)/); // auto acompanha o sistema
assert.match(html, /setAttribute\('aria-pressed'/);

// A linha vermelha de mínimo do gráfico não some no tema claro.
assert.match(html, /#historyChart line:not\(\[stroke="#f87171"\]\)/);

console.log('test-tema: tema auto/claro/escuro ok');
