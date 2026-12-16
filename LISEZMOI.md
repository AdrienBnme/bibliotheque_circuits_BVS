# Circuits BVS — bibliothèque de parcours de Balma Vélo Sprint

Un petit site web, sans base de données ni abonnement : les adhérents ouvrent un lien, font défiler les circuits numérotés, voient la carte et le profil, et téléchargent le GPX pour leur compteur (Garmin, Wahoo, Komoot, Strava…).

## Ce que voient les adhérents

- La liste de tous les circuits, chacun avec son **numéro**, sa distance, son dénivelé et une miniature du tracé.
- Une recherche : taper **22** puis Entrée ouvre directement le circuit n° 22.
- Des filtres par distance (< 60 km, 60–90 km, > 90 km) et un tri par numéro, distance ou dénivelé.
- Une fiche par circuit : carte, profil d'altitude, bouton **Télécharger le GPX**, bouton **Copier le lien** et point de départ dans Google Maps.
- Chaque circuit a son propre lien, par exemple `https://…/#c22`, à coller dans le message du club : « Samedi, circuit 22 ».

## Comment sont numérotés les circuits

Le numéro est lu au début du nom du fichier GPX :

| Nom du fichier | Numéro | Nom affiché |
|---|---|---|
| `22 - Côte de Montrabé.gpx` | 22 | Côte de Montrabé |
| `7 - Vallée de la Vendinelle.gpx` | 7 | Vallée de la Vendinelle |
| `Tour du Lauragais.gpx` (sans numéro) | prochain numéro libre | Tour du Lauragais |

Un fichier déposé **sans numéro** reçoit automatiquement le numéro suivant (le plus grand + 1) et il est renommé. Un numéro ne change jamais ensuite, donc « le 22 » reste « le 22 ».

La distance, le dénivelé et le tracé sont calculés automatiquement à partir du GPX.

## Mettre le site en ligne avec GitHub Pages (gratuit, recommandé)

1. Créer un compte gratuit sur <https://github.com> (ou utiliser le vôtre).
2. Créer un nouveau dépôt **public** nommé par exemple `circuits-bvs`.
3. Dans le dépôt : **Add file › Upload files**, puis glisser **tout le contenu** de ce dossier (y compris le dossier caché `.github`). Valider avec **Commit changes**.
   Si le dossier caché `.github` n'apparaît pas dans votre explorateur (fréquent sur Mac et Windows) : **Add file › Create new file**, taper le nom `.github/workflows/publier.yml`, coller le contenu du fichier `publier.yml` fourni, puis **Commit changes**.
4. **Settings › Pages** : dans « Build and deployment », choisir **Source : GitHub Actions**.
5. Onglet **Actions** : attendre la coche verte (1 à 2 minutes). Le site est en ligne à l'adresse `https://VOTRE-COMPTE.github.io/circuits-bvs/`.

### Ajouter des circuits ensuite

1. Ouvrir le dossier `gpx` du dépôt sur github.com.
2. **Add file › Upload files**, glisser vos fichiers `.gpx`, puis **Commit changes**.
3. Une à deux minutes plus tard, le site est à jour. C'est tout.

Pour retirer un circuit : ouvrir le fichier dans `gpx`, menu **…** › **Delete file**.
Pour renommer : modifier le nom du fichier (en gardant le numéro au début).

Les circuits 1 à 42 viennent des parcours publics du compte Openrunner « bvs-bureau » (récupérés le 16/12/2026). Il n'y a pas de n° 38 ; les n° 40 à 42 sont les parcours qui n'avaient pas de numéro sur Openrunner.

Le dénivelé affiché est celui d'Openrunner quand la description du GPX contient une ligne « Dénivelé positif : 949 m » ; sinon il est calculé à partir du GPX.

Description d'un circuit (balise `<desc>` du GPX), même modèle pour tous :
- une phrase d'accroche sympa ;
- `🛣️ Itinéraire : Balma - … - Balma` (villages repères) ;
- `⛰️ À ne pas manquer : …` (seulement s'il y a une difficulté marquante).

Lignes cachées, lues par le site mais non affichées : `Communes traversées : …` (sert à la recherche), `IBP index (cyclisme) : N`, `Dénivelé positif : N m`, `Source : …`.

Secteur : ligne cachée `Secteur : Tarn` (ou `Lauragais`, `Sud`) dans la description du GPX, utilisée par le filtre Secteur. Sans cette ligne, le secteur est deviné d'après la direction du tracé depuis Balma. Le générateur écrit aussi `traces.json` (tracés simplifiés) pour la vue Carte.

## Alternative sans GitHub : Netlify Drop

1. Installer Node.js, puis dans ce dossier lancer `node outils/generer-catalogue.mjs` (met à jour `circuits.json`).
2. Aller sur <https://app.netlify.com/drop> et glisser le dossier entier.

À chaque nouveau GPX, il faut relancer la commande puis glisser à nouveau le dossier : c'est pour cela que GitHub Pages est plus simple au quotidien.

## Bon à savoir

- Le site est public : toute personne qui a le lien peut voir les circuits.
- Le fond de carte vient d'OpenStreetMap ; la bibliothèque de carte (Leaflet) est incluse dans le dossier `vendor`.
- Les adhérents peuvent ajouter le site à l'écran d'accueil de leur téléphone (menu du navigateur › « Ajouter à l'écran d'accueil »).
