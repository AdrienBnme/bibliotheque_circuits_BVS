// Niveau de difficulté d'un circuit selon son IBP, couleurs comme les pistes de ski.
// Utilisé par le site (index.html) et par l'aperçu des propositions (outils/commentaire-proposition.mjs).
// Seuils choisis pour les circuits du club, pas un barème officiel : pour les changer, modifier seulement « max ».
(function (racine) {
  var NIVEAUX = [
    { nom: 'Facile', classe: 'niv-vert', pastille: '🟢', max: 40 },
    { nom: 'Moyen', classe: 'niv-bleu', pastille: '🔵', max: 50 },
    { nom: 'Difficile', classe: 'niv-rouge', pastille: '🔴', max: 65 },
    { nom: 'Très difficile', classe: 'niv-noir', pastille: '⚫', max: Infinity }
  ];
  // Premier niveau dont le maximum (non compris) dépasse l'IBP ; null si l'IBP est inconnu
  function niveau(ibp) {
    if (ibp == null || isNaN(ibp)) return null;
    for (var i = 0; i < NIVEAUX.length; i++) if (ibp < NIVEAUX[i].max) return NIVEAUX[i];
    return null;
  }
  var api = { niveau: niveau };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else racine.Difficulte = api;
})(typeof window !== 'undefined' ? window : this);
