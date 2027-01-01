// Gives the scripts and stylesheet in index.html a version made from their contents, so a browser
// can never combine a new page with old cached files. Run "npm run stamp" after changing src/.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
export function stamped(html = readFileSync(at('index.html'), 'utf8')) {
  const files = readdirSync(at('src')).sort(), h = createHash('sha256');
  for (const f of files) h.update(f).update(readFileSync(at(`src/${f}`)));
  const v = h.digest('hex').slice(0, 10);
  const imports = Object.fromEntries(files.filter((f) => f.endsWith('.js') && f !== 'main.js').map((f) => [`./src/${f}`, `./src/${f}?v=${v}`]));
  // fetch all scripts side by side instead of one after the other
  const pre = [...Object.values(imports), './vendor/three.module.js', './vendor/three.core.js'].map((u) => `<link rel="modulepreload" href="${u.slice(2)}">`).join('');
  return html
    .replace(/<!-- preload -->.*?<!-- \/preload -->/s, `<!-- preload -->${pre}<!-- /preload -->`)
    .replace(/<script type="importmap">.*?<\/script>/s, `<script type="importmap">${JSON.stringify({ imports })}</script>`)
    .replace(/(src\/(?:main\.js|style\.css))(\?v=\w+)?"/g, `$1?v=${v}"`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(at('index.html'), stamped());
