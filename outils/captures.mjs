// Captures d'écran (téléphone + ordinateur) de la fiche de circuits, pour l'aperçu avant publication.
// Usage : node outils/captures.mjs <dossier-sortie> <numéro> [<numéro>…]
// À lancer depuis la racine du site, après « node outils/generer-catalogue.mjs ».
// Écrit <dossier-sortie>/<numéro>-telephone.png, <numéro>-ordinateur.png et liste-telephone.png.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // require : suit aussi NODE_PATH

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const [sortie, ...numeros] = process.argv.slice(2);
if (!sortie || !numeros.length) { console.error('usage : node outils/captures.mjs <dossier> <numéro>…'); process.exit(1); }
await mkdir(sortie, { recursive: true });

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.gpx': 'application/gpx+xml', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
const serveur = createServer(async (req, res) => {
  const chemin = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  try {
    const f = join(racine, chemin.endsWith('/') ? chemin + 'index.html' : chemin);
    if (!f.startsWith(racine)) throw new Error('hors du site');
    const data = await readFile(f);
    res.writeHead(200, { 'Content-Type': types[extname(f)] || 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
}).listen(0);
const base = `http://127.0.0.1:${serveur.address().port}/index.html`;

const navigateur = await chromium.launch();
const formats = {
  telephone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' },
  ordinateur: { viewport: { width: 1366, height: 860 }, deviceScaleFactor: 1 },
};
const attendre = async page => {
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1500);
};
for (const [nomFormat, contexteOpts] of Object.entries(formats)) {
  const ctx = await navigateur.newContext({ ...contexteOpts, locale: 'fr-FR', serviceWorkers: 'block' });
  // Pas de bandeau d'installation ni de vue carte mémorisée sur les captures
  await ctx.addInitScript(() => { try { localStorage.setItem('bvs-installe-ferme', '1'); localStorage.setItem('bvs-vue', 'liste'); } catch (e) {} });
  const page = await ctx.newPage();
  if (nomFormat === 'telephone') {
    // Bas de la liste (tri par numéro) : là où arrivent les nouveaux circuits
    await page.goto(base); await attendre(page);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(1500);
    await page.screenshot({ path: join(sortie, 'liste-telephone.png') });
  }
  for (const n of numeros) {
    await page.goto(`${base}#c${n}`); await attendre(page);
    await page.screenshot({ path: join(sortie, `${n}-${nomFormat}.png`) });
  }
  await ctx.close();
}
await navigateur.close();
serveur.close();
console.log(`Captures écrites dans ${sortie}`);
