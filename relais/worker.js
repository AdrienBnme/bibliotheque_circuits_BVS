// Relais des propositions de circuits (Cloudflare Worker, offre gratuite).
// Reçoit le formulaire de proposer.html et crée une « pull request » sur GitHub :
//   branche proposition/<id>, fichiers propositions/<id>/proposition.json (+ trace.gpx).
// Le workflow « Préparer une proposition » fait ensuite tout le reste (numéro, D+, IBP, secteur, description, captures).
//
// Variables à définir dans Cloudflare (Settings › Variables and Secrets) :
//   GITHUB_TOKEN  (secret) jeton GitHub « fine-grained » limité à ce dépôt : Contents + Pull requests en lecture/écriture
//   CODE_CLUB     (secret) code à donner aux adhérents (anti-spam)
//   DEPOT         adrienbnme/bibliotheque_circuits_bvs
//   ORIGINE       https://adrienbnme.github.io

const TAILLE_MAX = 5 * 1024 * 1024;

export default {
  async fetch(req, env) {
    const cors = {
      'Access-Control-Allow-Origin': env.ORIGINE || '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };
    const reponse = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.method !== 'POST') return reponse({ ok: false, erreur: 'Méthode non autorisée.' }, 405);

    let form;
    try { form = await req.formData(); } catch { return reponse({ ok: false, erreur: 'Formulaire illisible.' }, 400); }
    const champ = (n, max) => String(form.get(n) || '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max);
    // Robot : le champ caché est rempli -> on fait semblant d'accepter
    if (champ('site', 100)) return reponse({ ok: true });

    const code = champ('code', 40).toLowerCase();
    if (!env.CODE_CLUB || code !== String(env.CODE_CLUB).trim().toLowerCase()) return reponse({ ok: false, erreur: 'Code du club incorrect.' }, 403);
    const prenom = champ('prenom', 40), nom = champ('nom', 60), lien = champ('lien', 300);
    const mot = champ('mot', 300), incontournable = champ('incontournable', 200);
    if (!prenom || !nom) return reponse({ ok: false, erreur: 'Prénom et nom du circuit obligatoires.' }, 400);

    const fichier = form.get('fichier');
    let gpx = null;
    if (fichier && typeof fichier === 'object' && fichier.size > 0) {
      if (fichier.size > TAILLE_MAX) return reponse({ ok: false, erreur: 'Fichier trop gros (5 Mo au plus).' }, 400);
      gpx = new Uint8Array(await fichier.arrayBuffer());
      const debut = new TextDecoder().decode(gpx.slice(0, 4000));
      const texte = new TextDecoder().decode(gpx);
      if (!/<gpx[\s>]/i.test(debut) || !/<(trkpt|rtept)\b/i.test(texte)) return reponse({ ok: false, erreur: 'Ce fichier n\'est pas un GPX avec une trace.' }, 400);
    } else if (!/^https:\/\/(www\.)?openrunner\.com\/[^\s]*\d{4,}/i.test(lien)) {
      return reponse({ ok: false, erreur: 'Ajoute un fichier GPX ou un lien Openrunner.' }, 400);
    }

    const recu = new Date().toISOString();
    const slug = nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'circuit';
    const id = `${recu.slice(0, 10)}-${slug}-${Math.random().toString(36).slice(2, 6)}`;
    const branche = `proposition/${id}`;
    const proposition = { prenom, nom, mot, incontournable, lien: gpx ? '' : lien, recu };

    const gh = async (chemin, methode = 'GET', corps) => {
      const r = await fetch(`https://api.github.com/repos/${env.DEPOT}${chemin}`, {
        method: methode,
        headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'relais-circuits-bvs', 'X-GitHub-Api-Version': '2022-11-28' },
        body: corps ? JSON.stringify(corps) : undefined,
      });
      if (!r.ok) throw new Error(`GitHub ${methode} ${chemin} : ${r.status} ${await r.text()}`);
      return r.json();
    };
    const base64 = octets => { let s = ''; for (let i = 0; i < octets.length; i += 0x8000) s += String.fromCharCode.apply(null, octets.subarray(i, i + 0x8000)); return btoa(s); };

    try {
      const main = await gh('/git/ref/heads/main');
      await gh('/git/refs', 'POST', { ref: `refs/heads/${branche}`, sha: main.object.sha });
      await gh(`/contents/propositions/${id}/proposition.json`, 'PUT', {
        message: `Proposition de ${prenom} : ${nom}`, branch: branche,
        content: base64(new TextEncoder().encode(JSON.stringify(proposition, null, 2) + '\n')),
      });
      if (gpx) await gh(`/contents/propositions/${id}/trace.gpx`, 'PUT', { message: 'Trace GPX', branch: branche, content: base64(gpx) });
      await gh('/pulls', 'POST', {
        title: `Proposition : ${nom} (par ${prenom})`,
        head: branche, base: 'main',
        body: `Circuit proposé par **${prenom}** depuis le formulaire du site, le ${recu.slice(0, 10)}.\n\n`
          + (mot ? `> ${mot}\n\n` : '') + (incontournable ? `À ne pas manquer : ${incontournable}\n\n` : '')
          + (gpx ? 'Trace : fichier GPX joint.' : `Trace : ${lien}`)
          + '\n\nLa préparation automatique (numéro, D+, IBP, secteur, description, captures) arrive dans quelques minutes en commentaire. **Merge** = publication sur le site ; **Close** = refus.',
      });
    } catch (e) {
      console.log(e.message);
      return reponse({ ok: false, erreur: 'Le serveur du club n\'a pas pu enregistrer la proposition. Réessaie plus tard.' }, 502);
    }
    return reponse({ ok: true });
  },
};
