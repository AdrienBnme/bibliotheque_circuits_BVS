// Génère circuits.json à partir des fichiers .gpx du dossier gpx/.
// - Le numéro du circuit est lu au début du nom de fichier : "22 - Côte de Montrabé.gpx" -> n° 22.
// - Un fichier sans numéro est renommé avec le prochain numéro libre ("Mon circuit.gpx" -> "23 - Mon circuit.gpx").
// Usage : node outils/generer-catalogue.mjs   (depuis la racine du site)
import { readdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const dossier = join(racine, 'gpx');

const decode = s => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/&amp;/g, '&').trim();

function lirePoints(xml) {
  const pts = [];
  const re = /<(trkpt|rtept)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g;
  let m;
  while ((m = re.exec(xml))) {
    const lat = parseFloat((m[2].match(/lat\s*=\s*["']([^"']+)/) || [])[1]);
    const lon = parseFloat((m[2].match(/lon\s*=\s*["']([^"']+)/) || [])[1]);
    const e = m[4] && m[4].match(/<ele>([^<]+)<\/ele>/);
    if (Number.isFinite(lat) && Number.isFinite(lon)) pts.push([lat, lon, e ? parseFloat(e[1]) : null]);
  }
  // S'il y a des traces (trkpt), on ignore les éventuelles routes (rtept) en double
  if (/<trkpt\b/.test(xml) && /<rtept\b/.test(xml)) {
    return lirePoints(xml.replace(/<rte\b[\s\S]*?<\/rte>/g, ''));
  }
  return pts;
}

function dist(a, b) {
  const R = 6371008.8, r = Math.PI / 180;
  const dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function stats(pts) {
  let d = 0, dPlus = 0, dMoins = 0, ref = null, min = Infinity, max = -Infinity;
  const cumul = [0];
  for (let i = 1; i < pts.length; i++) { d += dist(pts[i - 1], pts[i]); cumul.push(d); }
  for (const p of pts) {
    if (p[2] == null || !Number.isFinite(p[2])) continue;
    min = Math.min(min, p[2]); max = Math.max(max, p[2]);
    if (ref == null) { ref = p[2]; continue; }
    const delta = p[2] - ref;
    if (delta >= 5) { dPlus += delta; ref = p[2]; }       // seuil pour filtrer le bruit GPS
    else if (delta <= -5) { dMoins -= delta; ref = p[2]; }
  }
  return { d, dPlus, dMoins, cumul, min: Number.isFinite(min) ? min : null, max: Number.isFinite(max) ? max : null };
}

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

let fichiers = readdirSync(dossier).filter(f => f.toLowerCase().endsWith('.gpx'));
const numero = f => { const m = f.match(/^\s*(\d+)/); return m ? parseInt(m[1], 10) : null; };

// Numérotation automatique des fichiers sans numéro
let maxNum = Math.max(0, ...fichiers.map(numero).filter(n => n != null));
for (const f of fichiers.filter(f => numero(f) == null).sort((a, b) => a.localeCompare(b, 'fr'))) {
  maxNum++;
  const nouveau = `${maxNum} - ${f.replace(/^[\s\-_]+/, '')}`;
  renameSync(join(dossier, f), join(dossier, nouveau));
  console.log(`Numéroté : "${f}" -> "${nouveau}"`);
}
fichiers = readdirSync(dossier).filter(f => f.toLowerCase().endsWith('.gpx'));

const circuits = [];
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
  const dPlusIndique = descM && decode(descM[1]).match(/D[ée]nivel[ée] positif[^:\n]*:\s*(\d+)\s*m/i);
  circuits.push({
    numero: num,
    nom,
    fichier: 'gpx/' + f,
    distanceKm: +(s.d / 1000).toFixed(1),
    denivelePositif: dPlusIndique ? parseInt(dPlusIndique[1], 10) : Math.round(s.dPlus),
    ibp: ibpM ? parseInt(ibpM[1], 10) : null,
    altMin: s.min != null ? Math.round(s.min) : null,
    altMax: s.max != null ? Math.round(s.max) : null,
    boucle,
    // Les lignes techniques (dénivelé indiqué, source) restent dans le GPX mais ne sont pas affichées
    description: descM ? decode(descM[1]).split('\n').filter(l => !/^\s*(D[ée]nivel[ée] positif|Source|IBP[^:\n]*|Communes travers[ée]es)\s*:/i.test(l)).join('\n').trim().slice(0, 1500) : '',
    // La liste des communes n'est pas affichée mais sert à la recherche
    communes: communesM ? communesM[1].trim() : '',
    depart: [+pts[0][0].toFixed(5), +pts[0][1].toFixed(5)],
    apercu: apercu(pts),
  });
}
circuits.sort((a, b) => a.numero - b.numero);
writeFileSync(join(racine, 'circuits.json'), JSON.stringify({ misAJour: new Date().toISOString(), circuits }));
console.log(`${circuits.length} circuit(s) dans circuits.json`);
