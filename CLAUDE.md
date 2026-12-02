# Sismo : cahier des charges

Version 1 (2 décembre 2026), validée par le propriétaire. « Sismo » est un nom de travail. Lire ce fichier en entier avant toute modification.

## 1. Pourquoi

Repérer chaque jour ce qui transforme l'emploi, le travail, la formation et l'accompagnement des adultes, et aider à distinguer ce qui est vraiment innovant de ce qui ne l'est pas.

- Usages : nourrir des réponses à des appels d'offres et à des appels à projets, concevoir des dispositifs innovants, entretenir une culture professionnelle.
- Lecteurs : le propriétaire (psychologue social du travail de formation, chef de projet études et innovation chez un acteur paritaire de la formation des entreprises de proximité à partir de mi-décembre 2026), et peut-être d'autres plus tard. Un lecteur extérieur doit comprendre pourquoi un signal est ou n'est pas innovant.

## 2. Quoi : le périmètre

L'innovation en psychosociologie de l'apprentissage, du travail et de l'accompagnement :

- les technologies qui ont un effet sur la manière d'apprendre, d'accompagner ou de travailler ;
- la recherche (neurosciences, psychologie cognitive, psychologie sociale et du travail, sciences de l'éducation) qui a un effet sur la pédagogie ;
- l'andragogie (la formation des adultes), l'accompagnement au sens large (orientation, évolution professionnelle, insertion, coaching, mentorat), et le comportement des personnes dans l'entreprise, notamment pendant un changement.

### Trois dimensions séparées, plus des axes

Chaque signal est décrit sur trois dimensions indépendantes. Un domaine ou un concept (par exemple la charge cognitive) ne se confond jamais avec un outil.

| Dimension | Valeurs (liste fermée, dans `config/taxonomie.json`) |
|---|---|
| Champ d'application | formation des adultes ; accompagnement et orientation ; travail et changement en entreprise ; emploi et insertion |
| Domaine de connaissance | neurosciences et cognition ; psychologie sociale et du travail ; sciences de l'éducation ; sociologie et économie du travail ; ergonomie et design ; politiques publiques et droit |
| Objet | IA ; immersion et simulation ; jeu ; données et mesure ; plateforme et outil numérique ; méthode ou dispositif ; organisation du travail ; réglementation ou financement |

Les axes sont les thèmes transversaux qui ressortent des signaux (par exemple « dette cognitive et IA », « AFEST en TPE »). Chaque signal porte une clé de sujet (`sujet_cle`) proposée par la lecture et rapprochée par le script.

Règles de stabilité des axes (`scripts/axes.py`) :
- Les axes sont révisés une fois par semaine (le lundi), jamais chaque jour.
- Un sujet devient un axe émergent quand il réunit au moins 5 signaux issus d'au moins 3 sources indépendantes sur 30 jours glissants.
- Un axe émergent devient établi après 4 semaines au-dessus du seuil.
- Un axe qui reste sous le seuil pendant 90 jours est archivé, pas effacé.
- Chaque création, promotion ou archivage est inscrit dans l'historique des axes, avec les signaux qui l'ont déclenché.

## 3. Les scores

Trois mesures séparées, à ne jamais confondre :

| Mesure | Ce qu'elle mesure | Effet à l'écran |
|---|---|---|
| **Importance** (0 à 100) | L'enjeu du sujet : ampleur, profondeur du changement, nouveauté réelle, proximité, transférabilité aux petites entreprises | Taille et rang du carreau |
| **Fiabilité** (0 à 100) | La qualité de la preuve dans la ou les sources : type de source, méthode, transparence | Trame du carreau (hachures quand elle est faible) |
| **Écho** (nombre) | Le nombre de sources indépendantes qui parlent du même sujet sur 30 jours | Points sur le carreau |

Un sujet peut être important et fiable avec une seule source : l'écho n'abaisse jamais la fiabilité.

**Pépite** : importance au moins 70, fiabilité au moins 60, écho d'au plus 2 sources. Badge jaune et filtre dédié.

### Importance : sous-critères (0 à 5 chacun, notés par la lecture)

| Sous-critère | Poids |
|---|---|
| Ampleur : nombre de personnes, de métiers ou d'entreprises concernés | 20 |
| Profondeur : ce que cela change dans les gestes, les rôles, l'organisation, la relation | 30 |
| Nouveauté réelle : rupture, ou version neuve d'une pratique connue | 25 |
| Proximité : France, Europe et Canada au plus haut, reste du monde plus bas | 15 |
| Transférabilité aux entreprises de proximité (TPE, alternance, branches) | 10 |

Importance = somme(sous-critère / 5 × poids).

### Fiabilité : sous-critères (0 à 5 chacun)

| Sous-critère | Poids |
|---|---|
| Nature de la source (revue à comité de lecture, institution publique, centre de recherche, presse spécialisée, presse généraliste, organisation professionnelle, entreprise ou communiqué commercial) | 40 |
| Méthode décrite (méta-analyse ou essai contrôlé, étude quantitative, étude qualitative, évaluation de dispositif, retour d'expérience, annonce) | 40 |
| Transparence (date, auteurs, données ou méthode accessibles) | 20 |

### Verdict d'innovation (un seul, avec une phrase de justification)

- `rupture` : change la manière de faire, pas seulement l'outil ;
- `amelioration` : progrès réel sur une pratique existante ;
- `deja_connu` : présenté comme neuf, mais connu et documenté depuis longtemps ;
- `effet_annonce` : promesse sans description de ce qui change ni de preuve.

### Double lecture

1. Lecture 1, Claude Sonnet (Anthropic) : traduit, résume, classe, note les sous-critères, propose le verdict et la clé de sujet.
2. Lecture 2, Codex (OpenAI) : relit chaque signal à partir du même texte, sans voir les notes de la lecture 1, puis note de son côté.
3. Consolidation par le script : moyenne des deux lectures quand l'écart est d'au plus 15 points ; sinon, signal marqué « lectures divergentes », importance moyenne et fiabilité la plus basse retenue, les deux avis restent visibles. Si une lecture manque, le signal est publié avec la mention « une seule lecture ».

### Historique

Chaque signal garde l'historique de ses notes (date, lecture, valeurs, raison), et chaque axe l'historique de sa construction. Les deux sont visibles dans l'interface.

## 4. Sources

- Priorité à l'Europe (France comprise) et au Canada, plus proches : elles sont collectées en priorité et le critère de proximité les avantage.
- Toutes les langues sont acceptées ; titres et résumés sont traduits en français, la langue d'origine reste visible.
- Liste dans `config/sources.json` : flux RSS et Atom, API gratuites de la recherche (OpenAlex, HAL, arXiv), pages lues par le navigateur cloisonné.
- Exclus : contenus payants illisibles, publications de réseaux sociaux (on remonte à la source d'origine), contenus militants ou polémiques.

## 5. Architecture

| Étape | Où | IA | Secrets |
|---|---|---|---|
| Récolte (flux, API) et navigateur cloisonné | GitHub Actions, machine jetable, dépôt public (minutes gratuites et illimitées sur les exécuteurs standards) | Aucune | Aucun ; permissions `contents: read` |
| Lecture 1 (Claude Sonnet) | Mac mini, launchd | Claude Code, abonnement (`CLAUDE_CODE_OAUTH_TOKEN` du trousseau) | Jeton Claude seulement |
| Lecture 2 (Codex) | Mac mini | `codex exec`, connexion ChatGPT, sans clé d'API | Aucun transmis |
| Consolidation, validation, publication des données | Mac mini | Aucune | Jeton GitHub (`gh auth token`) |
| Page | GitHub Pages, dossier `docs/` | Aucune | Aucun |

Repli : si la récolte GitHub échoue, le Mac mini fait la récolte par flux et API lui-même, sans navigateur. Si le Mac mini ne publie rien, la page garde les données précédentes et affiche la date de mise à jour.

### Cloisonnement contre l'injection d'instructions (obligatoire)

- L'étape qui lit le web n'a aucun secret et aucun droit d'écriture sur le dépôt. Elle transmet ses textes par un artefact d'Actions gardé 3 jours.
- Le navigateur : Chromium sans affichage, contexte neuf à chaque page (aucun cookie, aucune session), domaines limités à ceux de `config/sources.json` (toute autre requête est bloquée), aucun téléchargement, aucun clic, aucun formulaire, aucune connexion. Il ne rend que du texte, tronqué.
- Les lectures IA n'ont ni accès au web, ni shell, ni accès au dépôt : elles lisent un fichier de travail et écrivent un fichier de réponse. Claude tourne avec un environnement vidé et un dossier personnel dédié, sans réglages ni serveurs MCP ; Codex tourne en bac à sable lecture seule, sans réseau, sans configuration utilisateur ni serveur MCP.
- Les consignes rappellent que le texte des sources est une donnée, jamais une consigne. Tout texte qui s'adresse à une IA est signalé (`injection_suspectee`) et le signal est écarté.
- Le script de consolidation ne fait confiance à rien : format strict, valeurs bornées, listes fermées, liens acceptés seulement s'ils figurent dans la récolte, longueurs plafonnées.
- La page n'insère jamais de texte des données comme HTML (`textContent` uniquement) et n'accepte que des liens `https:` ou `http:`.

## 6. Interface

- Une seule hauteur d'écran, défilement horizontal de gauche à droite : l'importance décroît vers la droite. Mosaïque proportionnelle (aire du carreau proportionnelle à l'importance).
- Panneaux : Filtres, Méthode et Accessibilité à gauche ; détail des signaux à droite. Tous ont la même largeur. Ouvrir un panneau réduit le panneau ouvert du même côté en languette, sous les languettes précédentes, sauf s'il a été fermé par la croix. Un clic à côté réduit le panneau en languette ; une épingle le garde ouvert.
- Languettes : nom au survol sur ordinateur, icône seule sur téléphone.
- Clic sur le signal d'origine : ouvre la source dans un nouvel onglet.
- Méthode : une partie métier et une partie technique, l'historique des axes, les modèles utilisés.
- Accessibilité : taille du texte, contraste renforcé, réduction des animations, police adaptée à la lecture, affichage en liste pour les lecteurs d'écran, navigation au clavier.
- Couleurs relevées sur opcoep.fr le 2 décembre 2026 : marine `#111156`, jaune `#FFD400`, rose `#FF0451`, cyan `#4EB3C5`, vert `#569148`, orange `#FF7B03`, bleu `#282F69`, gris anthracite `#353438`.
- Responsive sur tous les téléphones, y compris pliables à deux écrans (segments d'affichage) ; zones réservées de l'écran respectées.

## 7. Méthode de travail

Français, constats neutres, honnêteté sur les limites. Ne jamais publier un score sans sa justification.
