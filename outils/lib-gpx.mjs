// Fonctions communes aux outils (lecture des GPX, distances, secteur).

export const decode = s => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/&amp;/g, '&').trim();

export function lirePoints(xml) {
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

export function dist(a, b) {
  const R = 6371008.8, r = Math.PI / 180;
  const dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function stats(pts) {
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

// Secteur : ligne « Secteur : Tarn » (ou Lauragais, Sud) dans la description du GPX.
// Sans cette ligne, on le devine d'après la direction du tracé depuis Balma (nord/nord-est = Tarn, sud = Sud, est/sud-est = Lauragais).
export const BALMA = [43.611, 1.499];
export function secteurDevine(pts) {
  let sx = 0, sy = 0, loin = 0;
  for (const p of pts) {
    const x = (p[1] - BALMA[1]) * 81, y = (p[0] - BALMA[0]) * 111;
    sx += x; sy += y; loin = Math.max(loin, Math.hypot(x, y));
  }
  if (loin < 5) return null; // boucle dans Balma même
  const angle = Math.atan2(sy, sx) * 180 / Math.PI; // 0 = est, 90 = nord, -90 = sud
  return angle > 20 ? 'Tarn' : angle < -50 ? 'Sud' : 'Lauragais';
}

export const numero = f => { const m = f.match(/^\s*(\d+)/); return m ? parseInt(m[1], 10) : null; };
