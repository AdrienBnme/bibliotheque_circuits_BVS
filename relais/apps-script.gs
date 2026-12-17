/**
 * Relais des propositions de circuits — Google Apps Script (gratuit, dans le compte Google d'Adrien).
 * Reçoit le formulaire de proposer.html et crée une « pull request » sur GitHub :
 *   branche proposition/<id>, fichiers propositions/<id>/proposition.json (+ trace.gpx).
 * Le workflow « Préparer une proposition » fait ensuite tout le reste (numéro, D+, IBP, secteur, description, captures).
 *
 * Propriétés du script (Paramètres du projet › Propriétés du script) :
 *   GITHUB_TOKEN  jeton GitHub « fine-grained » limité au dépôt : Contents + Pull requests en lecture/écriture
 *   CODE_CLUB     code à donner aux adhérents (anti-spam)
 *   DEPOT         adrienbnme/bibliotheque_circuits_bvs
 * Déploiement : Déployer › Nouveau déploiement › Application Web, « Exécuter en tant que : moi »,
 * « Qui a accès : tout le monde ». L'adresse /exec obtenue va dans RELAIS (proposer.html).
 *
 * Le formulaire envoie du JSON en text/plain (pas de requête préalable CORS, que Apps Script ne gère pas) :
 *   { prenom, nom, mot, incontournable, code, site, gpx }   (gpx = texte du fichier GPX)
 */

var TAILLE_MAX = 5 * 1024 * 1024;

function doPost(e) {
  try {
    return repondre(traiter(JSON.parse((e && e.postData && e.postData.contents) || '{}')));
  } catch (err) {
    console.error(err && err.stack || err);
    var indice = String(err && err.message || err).replace(/Bearer\s+\S+/g, '').slice(0, 160);
    return repondre({ ok: false, erreur: 'Le serveur du club n\'a pas pu enregistrer la proposition. Réessaie plus tard. (Détail : ' + indice + ')' });
  }
}

// Ouvrir l'adresse /exec dans un navigateur affiche ce message : pratique pour vérifier le déploiement
function doGet() {
  return repondre({ ok: true, message: 'Relais des propositions de circuits BVS : en service.' });
}

function repondre(objet) {
  return ContentService.createTextOutput(JSON.stringify(objet)).setMimeType(ContentService.MimeType.JSON);
}

function champ(d, nom, max) {
  return String(d[nom] || '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max);
}

function traiter(d) {
  var props = PropertiesService.getScriptProperties();
  // Robot : le champ caché est rempli -> on fait semblant d'accepter
  if (champ(d, 'site', 100)) return { ok: true };

  var codeClub = String(props.getProperty('CODE_CLUB') || '').trim().toLowerCase();
  if (!codeClub || champ(d, 'code', 40).toLowerCase() !== codeClub) return { ok: false, erreur: 'Code du club incorrect.' };

  var prenom = champ(d, 'prenom', 40), nom = champ(d, 'nom', 60);
  var mot = champ(d, 'mot', 300), incontournable = champ(d, 'incontournable', 200);
  if (!prenom || !nom) return { ok: false, erreur: 'Prénom et nom du circuit obligatoires.' };

  var gpx = String(d.gpx || '');
  if (!gpx) return { ok: false, erreur: 'Ajoute le fichier GPX du circuit.' };
  if (gpx.length > TAILLE_MAX) return { ok: false, erreur: 'Fichier trop gros (5 Mo au plus).' };
  if (!/<gpx[\s>]/i.test(gpx.slice(0, 4000)) || !/<(trkpt|rtept)\b/i.test(gpx)) return { ok: false, erreur: 'Ce fichier n\'est pas un GPX avec une trace.' };

  var recu = new Date().toISOString();
  var slug = nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'circuit';
  var id = recu.slice(0, 10) + '-' + slug + '-' + Math.random().toString(36).slice(2, 6);
  var branche = 'proposition/' + id;
  var proposition = { prenom: prenom, nom: nom, mot: mot, incontournable: incontournable, recu: recu };

  var depot = props.getProperty('DEPOT'), jeton = props.getProperty('GITHUB_TOKEN');
  // Appel à l'API GitHub, avec 3 essais si GitHub est lent ou en erreur passagère (5xx, délai dépassé)
  function gh(chemin, methode, corps) {
    var derniere = '';
    for (var essai = 1; essai <= 3; essai++) {
      try {
        var rep = UrlFetchApp.fetch('https://api.github.com/repos/' + depot + chemin, {
          method: methode || 'get',
          contentType: 'application/json',
          headers: { Authorization: 'Bearer ' + jeton, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
          payload: corps ? JSON.stringify(corps) : undefined,
          muteHttpExceptions: true
        });
        var code = rep.getResponseCode();
        if (code >= 200 && code < 300) return JSON.parse(rep.getContentText());
        // Essai précédent arrivé malgré un délai dépassé (branche ou proposition déjà créée) : c'est bon
        if (essai > 1 && code === 422 && /already exists/i.test(rep.getContentText())) return {};
        derniere = 'GitHub ' + (methode || 'get') + ' ' + chemin + ' : ' + code + ' ' + rep.getContentText().slice(0, 200);
        if (code < 500 && code !== 429) break;   // erreur définitive (jeton, droits…) : inutile de réessayer
      } catch (err) {
        derniere = 'GitHub ' + (methode || 'get') + ' ' + chemin + ' : ' + err;
      }
      console.warn('Essai ' + essai + ' : ' + derniere);
      Utilities.sleep(2000 * essai);
    }
    throw new Error(derniere);
  }
  function base64(texte) { return Utilities.base64Encode(texte, Utilities.Charset.UTF_8); }

  var main = gh('/git/ref/heads/main');
  gh('/git/refs', 'post', { ref: 'refs/heads/' + branche, sha: main.object.sha });
  gh('/contents/propositions/' + id + '/proposition.json', 'put', {
    message: 'Proposition de ' + prenom + ' : ' + nom, branch: branche,
    content: base64(JSON.stringify(proposition, null, 2) + '\n')
  });
  gh('/contents/propositions/' + id + '/trace.gpx', 'put', { message: 'Trace GPX', branch: branche, content: base64(gpx) });
  gh('/pulls', 'post', {
    title: 'Proposition : ' + nom + ' (par ' + prenom + ')',
    head: branche, base: 'main',
    body: 'Circuit proposé par **' + prenom + '** depuis le formulaire du site, le ' + recu.slice(0, 10) + '.\n\n'
      + (mot ? '> ' + mot + '\n\n' : '') + (incontournable ? 'À ne pas manquer : ' + incontournable + '\n\n' : '')
      + 'Trace : fichier GPX joint.'
      + '\n\nLa préparation automatique (numéro, D+, IBP, secteur, description, captures) arrive dans quelques minutes en commentaire. **Merge** = publication sur le site ; **Close** = refus.'
  });
  return { ok: true };
}
