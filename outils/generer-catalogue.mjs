// Génère circuits.json à partir des fichiers .gpx du dossier gpx/.
// - Le numéro du circuit est lu au début du nom de fichier : "22 - Côte de Montrabé.gpx" -> n° 22.
// - Un fichier sans numéro est renommé avec le prochain numéro libre ("Mon circuit.gpx" -> "23 - Mon circuit.gpx").
// Usage : node outils/generer-catalogue.mjs   (depuis la racine du site)
import { readdirSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode, lirePoints, dist, stats, secteurDevine, numero } from './lib-gpx.mjs';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const dossier = join(racine, 'gpx');

// Aperçu simplifié : ~80 points [lat, lon] pour la miniature de la liste
function apercu(pts, n = 80) {
  if (pts.length <= n) return pts.map(p => [+p[0].toFixed(5), +p[1].toFixed(5)]);
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = pts[Math.round(i * (pts.length - 1) / (n - 1))];
    out.push([+p[0].toFixed(5), +p[1].toFixed(5)]);
  }
  return out;
}

// Tracé simplifié (Douglas-Peucker, tolérance ~15 m) pour la carte de tous les circuits (traces.json)
function simplifier(pts, tol = 15) {
  const kx = 111320 * Math.cos(43.6 * Math.PI / 180), ky = 110540;
  const xy = pts.map(p => [p[1] * kx, p[0] * ky]);
  const garde = new Uint8Array(pts.length); garde[0] = garde[pts.length - 1] = 1;
  const pile = [[0, pts.length - 1]];
  while (pile.length) {
    const [a, b] = pile.pop(); let max = 0, idx = -1;
    const [ax, ay] = xy[a], [bx, by] = xy[b], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = xy[i];
      let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
      if (d > max) { max = d; idx = i; }
    }
    if (max > tol) { garde[idx] = 1; pile.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => garde[i]).map(p => [+p[0].toFixed(5), +p[1].toFixed(5)]);
}

let fichiers = readdirSync(dossier).filter(f => f.toLowerCase().endsWith('.gpx'));

// Numérotation automatique des fichiers sans numéro
let maxNum = Math.max(0, ...fichiers.map(numero).filter(n => n != null));
for (const f of fichiers.filter(f => numero(f) == null).sort((a, b) => a.localeCompare(b, 'fr'))) {
  maxNum++;
  const nouveau = `${maxNum} - ${f.replace(/^[\s\-_]+/, '')}`;
  renameSync(join(dossier, f), join(dossier, nouveau));
  console.log(`Numéroté : "${f}" -> "${nouveau}"`);
}
fichiers = readdirSync(dossier).filter(f => f.toLowerCase().endsWith('.gpx'));

// Numéros en double (propositions préparées en même temps, qui ont toutes pris max+1) :
// le circuit arrivé le premier sur main garde son numéro, les suivants prennent les prochains
// numéros libres, dans leur ordre d'arrivée. Aucun numéro existant n'est décalé.
function arrivee(f) {
  try {
    const sortie = execFileSync('git', ['log', '--first-parent', '--follow', '-M', '--diff-filter=A', '--format=%ct', '--', `gpx/${f}`],
      { cwd: racine, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    return sortie.length ? +sortie[sortie.length - 1] : Infinity;
  } catch { return Infinity; }
}
const parNumero = new Map();
for (const f of fichiers) { const n = numero(f); if (n != null) parNumero.set(n, [...(parNumero.get(n) || []), f]); }
const enTrop = [];
for (const [n, liste] of [...parNumero].sort((a, b) => a[0] - b[0])) {
  if (liste.length < 2) continue;
  const tries = liste.map(f => [f, arrivee(f)]).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0], 'fr'));
  enTrop.push(...tries.slice(1).map(([f, t]) => ({ f, n, t })));
}
for (const { f, n } of enTrop.sort((a, b) => a.t - b.t || a.n - b.n)) {
  maxNum++;
  const nouveau = f.replace(/^\s*\d+/, String(maxNum));
  const xml = readFileSync(join(dossier, f), 'utf8').split(`<name>${n} - `).join(`<name>${maxNum} - `);
  writeFileSync(join(dossier, nouveau), xml);
  unlinkSync(join(dossier, f));
  console.log(`Renuméroté (n° ${n} déjà pris) : "${f}" -> "${nouveau}"`);
}
fichiers = readdirSync(dossier).filter(f => f.toLowerCase().endsWith('.gpx'));

const circuits = [], traces = {};
const vus = new Map();
for (const f of fichiers) {
  const num = numero(f);
  if (vus.has(num)) console.warn(`ATTENTION : le numéro ${num} est utilisé deux fois ("${vus.get(num)}" et "${f}")`);
  vus.set(num, f);
  const xml = readFileSync(join(dossier, f), 'utf8');
  const pts = lirePoints(xml);
  if (pts.length < 2) { console.warn(`Ignoré (aucun point lisible) : ${f}`); continue; }
  const s = stats(pts);
  // Le nom affiché vient du nom de fichier (plus fiable que le <name> des exports)
  const nom = f.replace(/\.gpx$/i, '').replace(/^\s*\d+\s*[-–_.)]*\s*/, '').trim() || `Circuit ${num}`;
  const descM = xml.match(/<desc>([\s\S]*?)<\/desc>/);
  const boucle = dist(pts[0], pts[pts.length - 1]) < 1000;
  // Un dénivelé indiqué dans la description du GPX (ex. « Dénivelé positif : 949 m ») est prioritaire sur le calcul
  // IBP index indiqué dans la description du GPX (ex. « IBP index (cyclisme) : 52 »)
  const ibpM = descM && decode(descM[1]).match(/IBP[^:\n]*:\s*(\d+)/i);
  const communesM = descM && decode(descM[1]).match(/Communes travers[ée]es\s*:\s*([^\n]*)/i);
  const secteurM = descM && decode(descM[1]).match(/Secteur\s*:\s*([^\n]*)/i);
  const secteur = secteurM ? secteurM[1].trim() : secteurDevine(pts);
  const dPlusIndique = descM && decode(descM[1]).match(/D[ée]nivel[ée] positif[^:\n]*:\s*(\d+)\s*m/i);
  circuits.push({
    numero: num,
    nom,
    fichier: 'gpx/' + f,
    distanceKm: +(s.d / 1000).toFixed(1),
    denivelePositif: dPlusIndique ? parseInt(dPlusIndique[1], 10) : Math.round(s.dPlus),
    secteur,
    ibp: ibpM ? parseInt(ibpM[1], 10) : null,
    altMin: s.min != null ? Math.round(s.min) : null,
    altMax: s.max != null ? Math.round(s.max) : null,
    boucle,
    // Les lignes techniques (dénivelé indiqué, source) restent dans le GPX mais ne sont pas affichées
    description: descM ? decode(descM[1]).split('\n').filter(l => !/^\s*(D[ée]nivel[ée] positif|Source|IBP[^:\n]*|Communes travers[ée]es|Secteur)\s*:/i.test(l)).join('\n').trim().slice(0, 1500) : '',
    // La liste des communes n'est pas affichée mais sert à la recherche
    communes: communesM ? communesM[1].trim() : '',
    depart: [+pts[0][0].toFixed(5), +pts[0][1].toFixed(5)],
    apercu: apercu(pts),
  });
  traces[num] = simplifier(pts);
}
circuits.sort((a, b) => a.numero - b.numero);
writeFileSync(join(racine, 'circuits.json'), JSON.stringify({ misAJour: new Date().toISOString(), circuits }));
writeFileSync(join(racine, 'traces.json'), JSON.stringify(traces));
for (const c of circuits) if (!c.secteur) console.warn(`Sans secteur : circuit ${c.numero} (${c.nom})`);
console.log(`${circuits.length} circuit(s) dans circuits.json et traces.json`);
