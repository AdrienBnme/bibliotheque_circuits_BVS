// Transforme les propositions des adhérents (dossier propositions/<id>/) en circuits prêts à publier (gpx/<N> - <Nom>.gpx).
// Lancé par le workflow « Préparer une proposition » sur chaque proposition (pull request) ; peut aussi se lancer à la main :
//   node outils/preparer-propositions.mjs [--base liste-fichiers-de-main.txt] [--resume resume.json]
//
// Pour chaque proposition :
//  - trace : fichier GPX envoyé, ou parcours Openrunner public (lien) récupéré par l'API Openrunner ;
//  - altitudes manquantes : complétées avec l'API altimétrique de l'IGN ;
//  - numéro : le plus grand numéro existant + 1 ;
//  - D+ : moteur de gpx.studio (outils/denivele-gpxstudio, à compiler avec cargo +beta) ;
//  - IBP index (cyclisme) : API ibpindex.com (clé dans la variable IBP_API_KEY) ;
//  - secteur : deviné d'après la direction depuis Balma ;
//  - description au modèle du club (accroche, 🛣️ Itinéraire, ⛰️ À ne pas manquer) + lignes cachées.
// Le GPX écrit ne garde que lat/lon/altitude (ni heures, ni fréquence cardiaque).
//
// Avec --base : vérifie aussi que les circuits ajoutés n'ont pas un numéro déjà pris sur main
// (deux propositions ouvertes en même temps) et les renumérote si besoin.
import { readdirSync, readFileSync, writeFileSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { decode, lirePoints, dist, secteurDevine, numero } from './lib-gpx.mjs';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const dossierGpx = join(racine, 'gpx');
const dossierProps = join(racine, 'propositions');
const cacheCommunes = process.env.CACHE_COMMUNES || join(racine, '.cache-communes');
const binDenivele = process.env.DENIVELE_BIN || join(racine, 'outils/denivele-gpxstudio/target/release/denivele-gpxstudio');
const DEPARTEMENTS = ['31-haute-garonne', '81-tarn', '11-aude', '82-tarn-et-garonne', '09-ariege', '32-gers'];

const args = process.argv.slice(2);
const opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };

const echap = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nettoieNom = s => String(s || '').replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

// ---------- Lecture de la trace ----------

// Polyligne encodée (Google) ; dim = 2 pour lat/lon, 1 pour les altitudes Openrunner
function decodePolyligne(str, dim, facteur) {
  const out = [], cur = new Array(dim).fill(0);
  let i = 0;
  while (i < str.length) {
    const pt = [];
    for (let d = 0; d < dim; d++) {
      let res = 0, shift = 0, b;
      do { b = str.charCodeAt(i++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      cur[d] += (res & 1) ? ~(res >> 1) : (res >> 1);
      pt.push(cur[d] / facteur);
    }
    out.push(dim === 1 ? pt[0] : pt);
  }
  return out;
}

async function depuisOpenrunner(lien) {
  const id = (String(lien).match(/openrunner\.com\/[^?#]*?(\d{4,})/) || [])[1];
  if (!id) throw new Error(`lien Openrunner non reconnu : ${lien}`);
  const rep = await fetch(`https://api.openrunner.com/api/v2/routes/${id}`, { headers: { Accept: 'application/json' } });
  if (!rep.ok) throw new Error(`Openrunner a répondu ${rep.status} (parcours privé ou supprimé ?)`);
  const j = await rep.json(), r = j.data || j;
  const latlon = decodePolyligne(r.shape.full_encoded, 2, 1e5);
  const pts = latlon.map(p => [p[0], p[1], null]);
  const el = r.elevation || {};
  if (el.full_encoded) {
    const alts = decodePolyligne(el.full_encoded, 1, 1), pas = el.interval || 100;
    let cumul = 0;
    for (let k = 0; k < pts.length; k++) {
      if (k) cumul += dist(pts[k - 1], pts[k]);
      const x = cumul / pas, a = Math.min(Math.floor(x), alts.length - 1), b = Math.min(a + 1, alts.length - 1);
      pts[k][2] = alts[a] + (alts[b] - alts[a]) * (x - a);
    }
  }
  return { pts, nomOrigine: r.name, lien: `https://www.openrunner.com/route-details/${id}` };
}

// Altitudes manquantes : API altimétrique IGN (gratuite, sans clé), un point tous les ~50 m puis interpolation
async function completerAltitudes(pts) {
  if (pts.every(p => p[2] != null && Number.isFinite(p[2]))) return;
  const idx = [0]; let acc = 0;
  for (let k = 1; k < pts.length; k++) { acc += dist(pts[k - 1], pts[k]); if (acc >= 50 || k === pts.length - 1) { idx.push(k); acc = 0; } }
  const alt = [];
  for (let d = 0; d < idx.length; d += 200) {
    const lot = idx.slice(d, d + 200);
    const url = 'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json?resource=ign_rge_alti_wld&zonly=true&delimiter=|'
      + '&lon=' + lot.map(k => pts[k][1].toFixed(5)).join('|') + '&lat=' + lot.map(k => pts[k][0].toFixed(5)).join('|');
    const rep = await fetch(url);
    if (!rep.ok) throw new Error(`API altimétrie IGN : ${rep.status}`);
    alt.push(...(await rep.json()).elevations.map(Number));
  }
  for (let s = 0; s < idx.length - 1; s++) {
    const a = idx[s], b = idx[s + 1];
    for (let k = a; k <= b; k++) pts[k][2] = alt[s] + (alt[s + 1] - alt[s]) * (b > a ? (k - a) / (b - a) : 0);
  }
}

// ---------- Communes traversées ----------

let communes = null;
async function chargerCommunes() {
  if (communes) return communes;
  mkdirSync(cacheCommunes, { recursive: true });
  communes = [];
  for (const dep of DEPARTEMENTS) {
    const f = join(cacheCommunes, `communes-${dep}.geojson`);
    if (!existsSync(f)) {
      const rep = await fetch(`https://raw.githubusercontent.com/gregoiredavid/france-geojson/master/departements/${dep}/communes-${dep}.geojson`);
      if (!rep.ok) throw new Error(`contours des communes ${dep} : ${rep.status}`);
      writeFileSync(f, await rep.text());
    }
    for (const ft of JSON.parse(readFileSync(f, 'utf8')).features) {
      const polys = ft.geometry.type === 'Polygon' ? [ft.geometry.coordinates] : ft.geometry.coordinates;
      let x0 = 180, x1 = -180, y0 = 90, y1 = -90;
      for (const p of polys) for (const [x, y] of p[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      communes.push({ nom: ft.properties.nom, polys, bb: [x0, y0, x1, y1] });
    }
  }
  return communes;
}

function dansAnneau(x, y, anneau) {
  let dedans = false;
  for (let i = 0, j = anneau.length - 1; i < anneau.length; j = i++) {
    const [xi, yi] = anneau[i], [xj, yj] = anneau[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}
function communeDe(lat, lon, liste) {
  for (const c of liste) {
    if (lon < c.bb[0] || lon > c.bb[2] || lat < c.bb[1] || lat > c.bb[3]) continue;
    for (const p of c.polys) if (dansAnneau(lon, lat, p[0]) && !p.slice(1).some(t => dansAnneau(lon, lat, t))) return c.nom;
  }
  return null;
}

// Communes dans l'ordre de passage, avec la longueur de trace dans chacune
async function communesTraversees(pts) {
  const liste = await chargerCommunes();
  const ordre = [], longueur = new Map();
  let prec = null, derniere = null;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k];
    if (prec && dist(prec, p) < 30 && k !== pts.length - 1) { if (derniere) longueur.set(derniere, longueur.get(derniere) + dist(prec, p)); continue; }
    const nom = communeDe(p[0], p[1], liste);
    if (nom) {
      if (!longueur.has(nom)) { longueur.set(nom, 0); ordre.push(nom); }
      if (prec) longueur.set(nom, longueur.get(nom) + dist(prec, p));
    }
    derniere = nom; prec = p;
  }
  return { ordre, longueur };
}

// ---------- Description ----------

// Passage le plus raide sur une longueur donnée (altitudes lissées sur ~100 m) : { pente, gain, sommet, cumSommet }
function plusRaide(pts, longueur) {
  const cum = [0];
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + dist(pts[k - 1], pts[k]));
  const liss = pts.map((_, k) => {
    let s = 0, n = 0;
    for (let j = k; j >= 0 && cum[k] - cum[j] <= 50; j--) { s += pts[j][2]; n++; }
    for (let j = k + 1; j < pts.length && cum[j] - cum[k] <= 50; j++) { s += pts[j][2]; n++; }
    return s / n;
  });
  let meilleur = null, i = 0;
  for (let k = 1; k < pts.length; k++) {
    while (cum[k] - cum[i + 1] >= longueur) i++;
    if (cum[k] - cum[i] < longueur) continue;
    const pente = (liss[k] - liss[i]) / (cum[k] - cum[i]) * 100;
    if (!meilleur || pente > meilleur.pente) meilleur = { pente, gain: liss[k] - liss[i], sommet: pts[k], cumSommet: cum[k] };
  }
  return meilleur;
}

// « À ne pas manquer » automatique : la montée la plus dure sur 1 km (≥ 5 %) et le mur le plus raide sur 300 m (≥ 10 %)
function aNePasManquer(pts, communeDuPoint) {
  const pct = v => `${Math.round(v)} %`;
  const montee = plusRaide(pts, 1000), mur = plusRaide(pts, 300), items = [];
  const cMontee = montee && (communeDuPoint(montee.sommet) || 'du parcours');
  const cMur = mur && (communeDuPoint(mur.sommet) || 'du parcours');
  if (montee && montee.pente >= 5) items.push(`la côte de ${cMontee} (${pct(montee.pente)} sur 1 km)`);
  if (mur && mur.pente >= 10) {
    if (items.length && (cMur === cMontee || Math.abs(mur.cumSommet - montee.cumSommet) < 1500)) items[0] = items[0].replace(/\)$/, `, avec un passage à ${pct(mur.pente)})`);
    else items.push(`le mur de ${cMur} (${pct(mur.pente)} sur 300 m)`);
  }
  return items.join(', puis ');
}

function itineraire(ordre, longueur) {
  // Villages repères : communes où la trace fait au moins 1,5 km (au plus 12, réparties sur le parcours)
  let reperes = ordre.filter(n => n !== 'Balma' && n !== 'Toulouse' && longueur.get(n) >= 1500);
  if (reperes.length > 12) reperes = Array.from({ length: 12 }, (_, i) => reperes[Math.round(i * (reperes.length - 1) / 11)]);
  return reperes;
}

// ---------- Écriture ----------

function ecrireGpx(nomComplet, desc, pts) {
  const lignes = pts.map(p => `<trkpt lat="${p[0].toFixed(5)}" lon="${p[1].toFixed(5)}"><ele>${p[2].toFixed(1)}</ele></trkpt>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Circuits BVS (proposition d'un adhérent)" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><name>${echap(nomComplet)}</name></metadata>
<trk><name>${echap(nomComplet)}</name><desc>${echap(desc)}</desc><trkseg>
${lignes.join('\n')}
</trkseg></trk>
</gpx>
`;
}

function denivelePlus(fichier) {
  try { return parseInt(execFileSync(binDenivele, [fichier], { encoding: 'utf8' }).trim(), 10); }
  catch (e) { return null; }
}

// Jusqu'à 3 essais : sans IBP, le circuit n'aurait pas de couleur de difficulté
async function ibp(fichier) {
  for (let essai = 1; ; essai++) {
    try { return await demanderIbp(fichier); }
    catch (e) { if (essai === 3) throw e; await new Promise(ok => setTimeout(ok, essai * 3000)); }
  }
}
async function demanderIbp(fichier) {
  const cle = (process.env.IBP_API_KEY || '').trim();
  if (!cle) return null;
  const form = new FormData();
  form.append('key', cle);
  form.append('file', new Blob([readFileSync(fichier)]), 'trace.gpx');
  const rep = await fetch('https://www.ibpindex.com/api/', { method: 'POST', body: form });
  const brut = Buffer.from(await rep.arrayBuffer());
  let j;
  try { j = JSON.parse(brut.toString('utf8')); } catch { j = JSON.parse(brut.toString('latin1')); }
  const v = j && j.bicycle && j.bicycle.ibp;
  if (v == null || !Number.isFinite(parseInt(v, 10))) throw new Error('réponse IBP sans valeur');
  return parseInt(v, 10);
}

// Circuit ajouté dont l'IBP manque (service indisponible la première fois, ou GPX ajouté à la main) : on le complète
async function completerIbp(listeMain) {
  const main = readFileSync(listeMain, 'utf8').split('\n').map(l => l.replace(/^gpx\//, '').trim());
  for (const f of readdirSync(dossierGpx).filter(f => /\.gpx$/i.test(f) && !main.includes(f))) {
    const chemin = join(dossierGpx, f), xml = readFileSync(chemin, 'utf8');
    const desc = (xml.match(/<desc>([\s\S]*?)<\/desc>/) || [])[1];
    if (desc == null || /IBP[^:\n]*:\s*\d+/i.test(desc)) continue;
    try {
      const v = await ibp(chemin);
      if (v == null) continue;
      writeFileSync(chemin, xml.replace('</desc>', () => `\nIBP index (cyclisme) : ${v}</desc>`));
      console.log(`IBP complété : ${f} -> ${v}`);
    } catch (e) { console.error(`IBP de ${f} : ${e.message}`); }
  }
}

function maxNumero(noms) { return Math.max(0, ...noms.map(numero).filter(n => n != null)); }

async function preparer(id, resume) {
  const dossier = join(dossierProps, id);
  const p = JSON.parse(readFileSync(join(dossier, 'proposition.json'), 'utf8'));
  const alertes = [];
  let pts, lien = p.lien || null, nomOrigine = null;
  const gpxEnvoye = readdirSync(dossier).find(f => /\.gpx$/i.test(f));
  if (gpxEnvoye) pts = lirePoints(readFileSync(join(dossier, gpxEnvoye), 'utf8'));
  else if (lien) ({ pts, nomOrigine, lien } = await depuisOpenrunner(lien));
  else throw new Error('ni fichier GPX ni lien');
  if (!pts || pts.length < 2) throw new Error('aucun point lisible dans la trace');
  try { await completerAltitudes(pts); }
  catch (e) { alertes.push(`Altitudes manquantes non complétées (${e.message}) : D+ et IBP à vérifier.`); pts.forEach(q => { if (q[2] == null) q[2] = 0; }); }

  const nom = nettoieNom(p.nom) || nettoieNom(nomOrigine) || 'Circuit proposé';
  const num = maxNumero(readdirSync(dossierGpx)) + 1;
  const nomComplet = `${num} - ${nom}`;
  const km = pts.reduce((s, q, k) => k ? s + dist(pts[k - 1], q) : 0, 0) / 1000;
  if (dist(pts[0], [43.611, 1.499]) > 3000) alertes.push('Le départ n\'est pas à Balma.');
  if (dist(pts[0], pts[pts.length - 1]) > 1000) alertes.push('Ce n\'est pas une boucle (arrivée à plus de 1 km du départ).');

  const { ordre, longueur } = await communesTraversees(pts);
  const reperes = itineraire(ordre, longueur);
  const depart = communeDe(pts[0][0], pts[0][1], communes) || 'Balma';
  const arrivee = communeDe(pts[pts.length - 1][0], pts[pts.length - 1][1], communes) || depart;
  const secteur = secteurDevine(pts);

  const mot = String(p.mot || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const accroche = mot
    ? mot.replace(/[\s🚴]+$/u, '') + ' 🚴'
    : `Un circuit de ${Math.round(km)} km${secteur ? ` côté ${secteur}` : ''}, proposé par ${p.prenom || 'un adhérent'} : bonne balade ! 🚴`;
  const incontournable = String(p.incontournable || '').replace(/\s+/g, ' ').trim().slice(0, 200)
    || aNePasManquer(pts, q => communeDe(q[0], q[1], communes));
  const desc = [
    accroche, '',
    `🛣️ Itinéraire : ${[depart, ...reperes.filter(r => r !== depart), arrivee].filter((r, i, a) => i === 0 || r !== a[i - 1]).join(' - ')}`,
    ...(incontournable ? ['', `⛰️ À ne pas manquer : ${incontournable.replace(/\.$/, '')}.`] : []),
    `Communes traversées : ${ordre.filter(n => n !== 'Balma').join(', ')}.`,
    ...(secteur ? [`Secteur : ${secteur}`] : []),
  ];

  const sortie = join(dossierGpx, `${nomComplet}.gpx`);
  writeFileSync(sortie, ecrireGpx(nomComplet, desc.join('\n'), pts));
  const dplus = denivelePlus(sortie);
  if (dplus == null) alertes.push('D+ gpx.studio non calculé (moteur absent).');
  let valIbp = null;
  try { valIbp = await ibp(sortie); } catch (e) { /* signalé ci-dessous */ }
  if (valIbp == null) alertes.push('IBP non calculé (clé IBP_API_KEY absente ou service indisponible) : pas de couleur de difficulté. Pour réessayer : Actions › Préparer une proposition › Run workflow, avec le numéro de cette pull request.');
  const source = `Source : proposé par ${p.prenom || 'un adhérent'} le ${String(p.recu || new Date().toISOString()).slice(0, 10)}${lien ? ` (${lien})` : ''}`;
  desc.push(...(valIbp != null ? [`IBP index (cyclisme) : ${valIbp}`] : []), ...(dplus != null ? [`Dénivelé positif : ${dplus} m (calculé avec gpx.studio)`] : []), source);
  writeFileSync(sortie, ecrireGpx(nomComplet, desc.join('\n'), pts));
  rmSync(dossier, { recursive: true, force: true });

  resume.push({ id, numero: num, nom, fichier: `gpx/${nomComplet}.gpx`, prenom: p.prenom || '', km: +km.toFixed(1), dplus, ibp: valIbp, secteur, description: desc.slice(0, desc.findIndex(l => l.startsWith('Communes traversées'))).join('\n'), alertes });
  console.log(`Proposition ${id} -> ${nomComplet}.gpx (${km.toFixed(1)} km, D+ ${dplus}, IBP ${valIbp}, ${secteur})`);
}

// Renumérote un circuit ajouté dont le numéro a été pris entre-temps sur main
function verifierNumeros(listeMain, resume) {
  const main = readFileSync(listeMain, 'utf8').split('\n').map(l => l.replace(/^gpx\//, '').trim()).filter(f => /\.gpx$/i.test(f));
  const ici = readdirSync(dossierGpx).filter(f => /\.gpx$/i.test(f));
  for (const f of ici) {
    if (main.includes(f)) continue;
    const n = numero(f);
    // Numéro pris seulement si un autre fichier venant de main le porte encore (un circuit renommé garde son numéro)
    if (n == null || !ici.some(g => g !== f && numero(g) === n && main.includes(g))) continue;
    const nouveau = maxNumero([...main, ...readdirSync(dossierGpx)]) + 1;
    const nomNouveau = f.replace(/^\s*\d+/, String(nouveau));
    const xml = readFileSync(join(dossierGpx, f), 'utf8').split(`<name>${n} - `).join(`<name>${nouveau} - `);
    writeFileSync(join(dossierGpx, nomNouveau), xml);
    rmSync(join(dossierGpx, f));
    resume.push({ renumerote: true, ancien: n, numero: nouveau, fichier: `gpx/${nomNouveau}` });
    console.log(`Renuméroté : ${f} -> ${nomNouveau} (le n° ${n} est déjà pris sur main)`);
  }
}

const resume = [];
if (opt('--base')) { verifierNumeros(opt('--base'), resume); await completerIbp(opt('--base')); }
if (existsSync(dossierProps)) {
  for (const id of readdirSync(dossierProps).filter(d => existsSync(join(dossierProps, d, 'proposition.json'))).sort()) {
    try { await preparer(id, resume); }
    catch (e) { console.error(`Proposition ${id} : ${e.message}`); resume.push({ id, erreur: e.message }); }
  }
  if (!readdirSync(dossierProps).length) rmSync(dossierProps, { recursive: true, force: true });
}
if (opt('--resume')) writeFileSync(opt('--resume'), JSON.stringify(resume, null, 2));
