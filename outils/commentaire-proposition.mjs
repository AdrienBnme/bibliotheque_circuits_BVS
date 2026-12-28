// Écrit le commentaire d'aperçu d'une proposition (Markdown) sur la sortie standard.
// Usage : node outils/commentaire-proposition.mjs <resume.json> <url-des-captures> <numéro>…
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { decode, lirePoints, dist, numero } from './lib-gpx.mjs';
const Recouvrement = createRequire(import.meta.url)('../recouvrement.js');
const { niveau } = createRequire(import.meta.url)('../difficulte.js');

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const [fichierResume, urlCaptures, ...numeros] = process.argv.slice(2);
const resume = existsSync(fichierResume) ? JSON.parse(readFileSync(fichierResume, 'utf8')) : [];
// Rien à signaler (ni circuit ajouté, ni erreur) : pas de commentaire
if (!numeros.length && !resume.length) process.exit(0);
const lignes = ['## 🚴 Aperçu avant publication', ''];

for (const r of resume.filter(r => r.erreur)) lignes.push(`❌ **La proposition ${r.id} n'a pas pu être préparée** : ${r.erreur}`, '');
for (const r of resume.filter(r => r.renumerote)) lignes.push(`🔢 Le n° ${r.ancien} a été pris entre-temps par un autre circuit : celui-ci devient le **n° ${r.numero}**.`, '');

const fichiers = readdirSync(join(racine, 'gpx'));
// Circuits déjà sur le site (hors circuits ajoutés par cette proposition), pour repérer les doublons (≥ 80 % de tracé commun)
const existants = fichiers.filter(f => /\.gpx$/i.test(f) && !numeros.map(Number).includes(numero(f)))
  .map(f => ({ numero: numero(f), nom: f.replace(/\.gpx$/i, '').replace(/^\s*\d+\s*-\s*/, ''), pts: lirePoints(readFileSync(join(racine, 'gpx', f), 'utf8')) }));
for (const n of numeros) {
  const f = fichiers.find(x => numero(x) === Number(n));
  if (!f) continue;
  const xml = readFileSync(join(racine, 'gpx', f), 'utf8');
  const desc = decode((xml.match(/<desc>([\s\S]*?)<\/desc>/) || [, ''])[1]);
  const val = re => (desc.match(re) || [])[1];
  const pts = lirePoints(xml);
  const km = pts.reduce((s, q, k) => k ? s + dist(pts[k - 1], q) : 0, 0) / 1000;
  const visible = desc.split('\n').filter(l => !/^\s*(D[ée]nivel[ée] positif|Source|IBP[^:\n]*|Communes travers[ée]es|Secteur)\s*:/i.test(l)).join('\n').trim();
  const valIbp = val(/IBP[^:\n]*:\s*(\d+)/i), niv = valIbp ? niveau(Number(valIbp)) : null;
  const alertes = (resume.find(r => r.numero === Number(n) && r.alertes) || {}).alertes || [];
  lignes.push(`### Circuit n° ${n} – ${f.replace(/\.gpx$/i, '').replace(/^\s*\d+\s*-\s*/, '')}`, '',
    '| Distance | D+ (gpx.studio) | IBP | Difficulté | Secteur |', '|---|---|---|---|---|',
    `| ${km.toFixed(1).replace('.', ',')} km | ${val(/D[ée]nivel[ée] positif[^:\n]*:\s*(\d+)/i) || '?'} m | ${valIbp || '?'} | ${niv ? `${niv.pastille} ${niv.nom}` : '?'} | ${val(/Secteur\s*:\s*([^\n]+)/i) || '?'} |`, '',
    '**Description affichée :**', '', ...visible.split('\n').map(l => '> ' + l), '',
    ...(val(/Source\s*:\s*([^\n]+)/i) ? [`<sub>Source : ${val(/Source\s*:\s*([^\n]+)/i)}</sub>`, ''] : []),
    ...alertes.map(a => `⚠️ ${a}`), ...(alertes.length ? [''] : []),
    ...Recouvrement.doublons(pts, existants, 0.8).flatMap(d => [`🔁 **Doublon probable** : ${Math.round(d.recouvrement * 100)} % du tracé en commun avec le n° ${d.numero} – ${d.nom}.`, '']),
    `<img src="${urlCaptures}/${n}-telephone.png" width="300" alt="Téléphone"> <img src="${urlCaptures}/${n}-ordinateur.png" width="520" alt="Ordinateur">`, '');
}
if (numeros.length) lignes.push(`<details><summary>Bas de la liste sur téléphone</summary><img src="${urlCaptures}/liste-telephone.png" width="300"></details>`, '');
lignes.push('---',
  '**Merge pull request** = le circuit est publié sur le site (1 à 2 minutes). **Close pull request** = refus, rien n\'est publié.',
  'Pour corriger la description avant de publier : onglet **Files changed**, menu **…** du fichier GPX › **Edit file**, modifier les lignes après `<desc>`, puis **Commit changes** : l\'aperçu est refait tout seul.');
console.log(lignes.join('\n'));
