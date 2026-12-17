// Détection des doublons : part du tracé d'un circuit qui suit (à 50 m près) le tracé d'un autre.
// Utilisé par le formulaire proposer.html (navigateur) et par outils/commentaire-proposition.mjs (Node).
// JavaScript ES2017 sans syntaxe récente, pour les vieux téléphones (iOS 11+).
(function (racine) {
  var PAS = 50, TOLERANCE = 50, CELLULE = 100;
  var KX = 111320 * Math.cos(43.6 * Math.PI / 180), KY = 110540;

  function dist(a, b) {
    var R = 6371008.8, r = Math.PI / 180;
    var dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
    var h = Math.pow(Math.sin(dLat / 2), 2) + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.pow(Math.sin(dLon / 2), 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  // Un point tous les PAS mètres le long du tracé (marche aussi pour un tracé simplifié aux points espacés)
  function echantillonner(pts) {
    var out = [], reste = 0;
    if (!pts.length) return out;
    out.push([pts[0][0], pts[0][1]]);
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i], d = dist(a, b), t = PAS - reste;
      while (t <= d) {
        out.push([a[0] + (b[0] - a[0]) * t / d, a[1] + (b[1] - a[1]) * t / d]);
        t += PAS;
      }
      reste = d - (t - PAS);
    }
    return out;
  }

  function cle(p) { return Math.floor(p[1] * KX / CELLULE) + ',' + Math.floor(p[0] * KY / CELLULE); }

  // Prépare un circuit pour les comparaisons : échantillons + grille de recherche
  function preparer(pts) {
    if (pts && pts.ech) return pts;   // déjà préparé
    var ech = echantillonner(pts), grille = {};
    for (var i = 0; i < ech.length; i++) { var k = cle(ech[i]); (grille[k] || (grille[k] = [])).push(ech[i]); }
    return { ech: ech, grille: grille };
  }

  function proche(c, p) {
    var x = Math.floor(p[1] * KX / CELLULE), y = Math.floor(p[0] * KY / CELLULE);
    for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) {
      var l = c.grille[(x + dx) + ',' + (y + dy)];
      if (l) for (var j = 0; j < l.length; j++) {
        var ex = (l[j][1] - p[1]) * KX, ey = (l[j][0] - p[0]) * KY;   // distance à plat : assez précise à 50 m près
        if (ex * ex + ey * ey <= TOLERANCE * TOLERANCE) return true;
      }
    }
    return false;
  }

  // Part (0 à 1) du circuit a qui suit le circuit b ; s'arrête dès qu'elle ne peut plus atteindre « mini »
  function part(a, b, mini) {
    var total = a.ech.length, n = 0, manques = 0, maxManques = total * (1 - (mini || 0));
    if (!total) return 0;
    for (var i = 0; i < total; i++) {
      if (proche(b, a.ech[i])) n++;
      else if (++manques > maxManques) return 0;
    }
    return n / total;
  }

  // Recouvrement de deux circuits = la plus petite des deux parts (un circuit court inclus dans un long n'est pas un doublon)
  function recouvrement(a, b, mini) {
    var pa = part(a, b, mini);
    return pa ? Math.min(pa, part(b, a, mini)) : 0;
  }

  // Circuits existants qui ressemblent à « nouveau » (seuil 0,8 par défaut), du plus proche au moins proche.
  // existants : [{ numero, nom, pts }]
  function doublons(nouveauPts, existants, seuil) {
    seuil = seuil == null ? 0.8 : seuil;
    var n = preparer(nouveauPts), res = [];
    for (var i = 0; i < existants.length; i++) {
      var e = existants[i];
      // Filtre rapide : avec un recouvrement de 80 %, les longueurs ne peuvent pas trop différer
      var lg = e.longueur || (e.longueur = echantillonner(e.pts).length);
      if (Math.min(lg, n.ech.length) < seuil * Math.max(lg, n.ech.length) * 0.95) continue;
      var r = recouvrement(n, e.prep || (e.prep = preparer(e.pts)), seuil);
      if (r >= seuil) res.push({ numero: e.numero, nom: e.nom, recouvrement: r });
    }
    res.sort(function (x, y) { return y.recouvrement - x.recouvrement; });
    return res;
  }

  var api = { echantillonner: echantillonner, preparer: preparer, recouvrement: recouvrement, doublons: doublons };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else racine.Recouvrement = api;
})(this);
