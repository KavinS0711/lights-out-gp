// Bundles everything into one self-contained HTML file that opens with a double-click.
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const OUT = 'Lights Out GP.html';

async function make() {
  const js = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: 'es2021', write: false, legalComments: 'none', loader: { '.glb': 'binary' } });
  const css = await build({ entryPoints: ['src/style.css'], minify: true, write: false });
  const html = (await readFile('src/index.html', 'utf8'))
    .replace('/*CSS*/', () => css.outputFiles[0].text)
    .replace('/*JS*/', () => js.outputFiles[0].text.replaceAll('</script', '<\\/script'));
  await writeFile(OUT, html);
  return html;
}

const html = await make();
console.log(`Built "${OUT}" (${(html.length / 1024).toFixed(0)} KB)`);

if (process.argv.includes('--serve')) {
  createServer(async (req, res) => {
    if (req.url !== '/') { res.writeHead(404).end(); return; }
    try { const page = await make(); res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end(page); } catch (e) { res.writeHead(500).end(String(e)); }
  }).listen(5173, '127.0.0.1', () => console.log('http://localhost:5173 (rebuilds on every reload)'));
}
