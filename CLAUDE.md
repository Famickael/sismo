# Sismo : cahier des charges

Version 1 (2 décembre 2026), validée par le propriétaire. « Sismo » est un nom de travail. Lire ce fichier en entier avant toute modification.

## 1. Pourquoi

Repérer chaque jour ce qui transforme l'emploi, le travail, la formation et l'accompagnement des adultes, et aider à distinguer ce qui est vraiment innovant de ce qui ne l'est pas.

- Usages : nourrir des réponses à des appels d'offres et à des appels à projets, concevoir des dispositifs innovants, entretenir une culture professionnelle.
- Lecteurs : le propriétaire, des professionnels de la formation et de l'accompagnement des entreprises de proximité, et peut-être d'autres plus tard. Un lecteur extérieur doit comprendre pourquoi un signal est ou n'est pas innovant.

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

Règles de stabilité des axes (`scripts/axes.py`), révisées le 2 décembre 2026 après le second avis de Codex (`docs-avis/avis-codex.md`) :

| Décision | Règle |
|---|---|
| À surveiller | Une pépite, ou 2 origines indépendantes en 30 jours, ou 3 origines en 90 jours (thèmes lents). File de lecture, sans promotion automatique. |
| Axe émergent | Au moins 5 signaux distincts issus d'au moins 3 origines indépendantes sur 30 jours glissants, constaté à la révision du lundi. |
| Axe établi | Au seuil 4 lundis consécutifs, avec des contributions nouvelles dans au moins 2 semaines distinctes après la première révision (une vague unique ne suffit pas). |
| Archivé | 90 jours continus sous le seuil. Une lacune de récolte de plus de 3 jours dans la période suspend la décision. Un axe archivé est réactivé s'il repasse le seuil. |

- Les axes ne sont révisés que le lundi, jamais chaque jour.
- Une origine indépendante est un domaine éditorial (par exemple `theconversation.com` compte une fois pour toutes ses éditions). Depuis le 6 décembre 2026, les suffixes à deux niveaux sont reconnus (`ncvo.org.uk` et `autre.org.uk` sont deux origines ; même règle que le navigateur, `scripts/domaines.py`), y compris pour les signaux déjà publiés. OpenAlex, HAL et arXiv sont des voies de découverte : c'est le site de la publication qui compte.
- Chaque décision est inscrite dans l'historique de l'axe avec sa date, sa règle et les signaux en cause.
- Les fenêtres de 30 et 90 jours (écho, axes) se comptent sur la date de publication du signal quand elle est connue et antérieure à sa détection, sinon sur sa détection : un rattrapage ne doit pas faire croire que tout est paru le même jour.

## 3. Les scores

Trois mesures séparées, à ne jamais confondre. Elles portent sur une affirmation précise (ce qui change, pour qui, par rapport à quelle pratique, sur quelle preuve), pas sur le sujet en général.

| Mesure | Ce qu'elle mesure | Effet à l'écran |
|---|---|---|
| **Importance** (0 à 100) | L'enjeu : ampleur, profondeur du changement, nouveauté réelle, proximité du terrain étudié, transférabilité aux entreprises de proximité | Taille et rang du carreau d'actualité ; hauteur de l'oscillation au sismogramme |
| **Fiabilité** (0 à 100) | La qualité de la preuve : provenance, adéquation de la méthode, transparence | Jauge de cinq barres en bas du carreau |
| **Écho** (nombre) | Le nombre d'origines indépendantes qui traitent le même sujet sur 30 jours | Picto d'onde et chiffre en bas du carreau, à partir de 2 sources ; détail dans « En savoir plus sur la lecture » |

Un sujet peut être important et fiable avec une seule source : l'écho n'abaisse jamais la fiabilité, et l'accord des deux lectures IA sur un même texte n'est pas une corroboration.

### Importance (sous-critères notés de 0 à 5)

| Sous-critère | Poids |
|---|---|
| Ampleur | 15 |
| Profondeur : gestes, rôles, organisation, relation | 30 |
| Nouveauté réelle | 20 |
| Proximité du terrain étudié (France 5, Europe et Canada 4, reste du monde 1 à 2) | 15 |
| Transférabilité aux entreprises de proximité (TPE, alternance, branches) | 20 |

Codex proposait 10 pour la proximité et 25 pour la transférabilité ; la proximité est gardée à 15 à la demande du propriétaire (les sources européennes et canadiennes comptent davantage).

### Fiabilité (sous-critères notés de 0 à 5)

| Sous-critère | Poids |
|---|---|
| Provenance et responsabilité éditoriale | 20 |
| Adéquation de la méthode à l'affirmation | 50 |
| Transparence (protocole, contexte, résultats, limites) | 30 |

Score = somme(note / 5 × poids).

### Taille et pépite (v10, 3 décembre 2026, décision du propriétaire)

Usage visé : ouvrir Sismo et voir vite les actualités importantes (la taille) ; chercher une idée neuve (les pépites) ; apprendre sur une thématique (Tendances) ; avoir une vraie vision (Sismographe).

- **Taille = importance et potentiel d'innovation réunis** (calcul côté page, `potentielDe` dans docs/app.js) : 35 % importance + 20 % nouveauté (moyenne des lectures, sur 5) + 30 % intensité (rupture 1 ; amélioration 0,7 ; à instruire 0,5 ; connaissance 0,4 ; déjà connu 0,1 ; effet d'annonce 0) + 15 % transférabilité TPE (sur 5), × 0,7 pour une connaissance. Trois tailles sur une grille régulière (grand 2×2 à partir de 55 ou pépite, large 2×1 à partir de 47, simple). Sous 38 : faible impact, masqué par défaut (Filtres : « Inclure les actualités à faible impact »). 55 et fiabilité ≥ 40 : pic au sismographe. Raison : l'importance contenait déjà nouveauté et transférabilité, l'ancien potentiel recopiait l'importance (corrélation 0,97).
- **Pépite = sujet qui sort de l'ordinaire, même parmi les innovations** : angle neuf sur l'année, thématique qui émerge, approche singulière et transposable. Choisie par Claude (`scripts/pepites.py`, prompts/pepites.md), au plus 8, avec une phrase « angle » affichée dans la carte (« Pourquoi c'est une pépite »). Sortie docs/data/pepites.json. Quart d'anneau jaune, pas d'étiquette sur le carreau.
- Le champ `pepite` écrit par consolider.py (ancienne règle) ne sert plus qu'au statut « à surveiller » d'axes.py.

### Taille = notoriété, place = intérêt d'innovation, « Avant-garde » (v14, 3 décembre 2026, décision du propriétaire sur la maquette Figma, variante 1)

- **Place** (tri « Innovation », par défaut) : le score « importance et potentiel d'innovation » ci-dessus (`potentielDe().valeur`), les plus innovants à gauche. Il sert aussi au seuil de faible impact et aux pics du sismographe. **v17** : les lectures jugent moins importants les sujets déjà connus (corrélation place / notoriété −0,6), ce qui repoussait tous les grands carreaux à droite. Chaque taille (grand, large, simple) est donc classée à part, puis les trois files sont entremêlées en proportion (`melangerParNotoriete`) : tout à gauche, les meilleurs de chaque groupe.
- **Légende** : un picto, une définition (Notoriété, Fiabilité, En lien, Écho, Avant-garde) ; ne pas fusionner deux entrées.
- **Taille = notoriété** : 70 % nouveauté inversée (lectures), 20 % écho, 10 % verdict « déjà connu » (+ 4 % d'importance pour départager). Rangs sur l'année parmi les signaux affichés par défaut : grand 20 %, large 30 % suivants, simple le reste. Un signal d'avant-garde avait alors toujours un carreau simple (depuis la v19, il a au moins un carreau large). Légende : picto de trois carrés croissants, « Notoriété ». Limite : l'écho vaut 1 presque partout, la notoriété repose surtout sur la nouveauté.
- **« Avant-garde »** remplace le mot « pépite » à l'écran (le code et les données gardent `pepite`).
- **« Signaux »** remplace « actualités » dans toute l'interface : un résultat de recherche n'est pas une actualité.
- **Pastille d'en-tête** : « Mis à jour le 3 décembre · N nouveaux signaux » (signaux détectés ce jour-là).

### Trois onglets : Innovations, Connaissances, Contexte (v18, 3 décembre 2026, décision du propriétaire)

Pourquoi : des collègues ne comprenaient pas pourquoi certains signaux étaient « innovants » (ex. transparence salariale). « Innovation / Veille » a été refusé : tout l'outil est une veille. Les choix suivent la logique d'un **système de management de l'innovation** ; on ne cite pas de norme à l'écran, mais un « ? » à côté des onglets et un lien dans Fonctionnement mènent à une page explicative `docs/systeme-innovation.html`, page statique de Sismo créée le 3 décembre 2026 à la demande du propriétaire (`LIEN_SMI` dans `docs/app.js` ; vide = lien caché). Licences : code MIT (`LICENSE`), données CC BY 4.0 (`LICENSE-DONNEES.md`).

- **Innovation** : nouveau ou modifié, crée de la valeur pour quelqu'un, mis en œuvre quelque part ou au moins expérimenté. Une idée ou une proposition de recherche reste une innovation au stade « idée ». **Connaissance** : études, données, résultats. **Contexte** : règles, marché, politiques publiques et réponses à une obligation réglementaire.
- Bloc `innovation` des lectures et des signaux (sinon `null`) : `nouveaute`, `valeur`, `mise_en_oeuvre` (trois questions affichées dans la fiche et l'aperçu au survol), `degre` (incremental, radical), `maturite` (idee, experimentation, deploye), `type` (methode, dispositif, outil, organisation, metier). Fusion : maturité la plus prudente, radical seulement si les deux lectures le disent, divergences `maturite` / `degre` signalées. `verdict` est gardé pour compatibilité.
- **Place, onglet par onglet** (`partsDe` dans `docs/app.js`) : Innovations = 30 % maturité (1 ; 0,75 ; 0,35), 25 % degré (1 ; 0,5), 20 % nouveauté, 15 % importance, 10 % transférabilité, × 0,8 si fiabilité < 20 (la fiabilité pèse peu : les dispositifs de terrain sont rarement étudiés, le propriétaire veut les voir). Connaissances = 50 % importance, 30 % nouveauté, 20 % fiabilité. Contexte = 60 % importance, 20 % nouveauté, 20 % fiabilité. Innovation sans bloc (transition) : 40 % intensité du verdict, 30 % nouveauté, 15 % importance, 15 % transférabilité, × 0,65 si fiabilité < 40.
- Seuils calés par onglet ; faible impact = 15 % du bas pour les innovations (peu nombreuses), 35 % ailleurs. Plus d'interrupteur « Inclure les éléments de contexte ». Onglet retenu dans `localStorage` (`sismo-onglet`).
- Explications au survol : chaque onglet a une bulle de définition (même style que la légende) ; badges maturité, degré et type dans la fiche avec leur définition.
- Les signaux publiés avant le bloc ont été requalifiés par une lecture Claude (`scripts/requalifier_innovation.py`, inscrit dans l'historique). Partie lectures faite par Codex (mission #29), relue et testée.

### Revue croisée et v19 (3 décembre 2026, décisions du propriétaire)

Six relecteurs (management de l'innovation, conseillère naïve, innovation en insertion, UX/UI, veille, données) ont relu la v18. Décisions :
- **Idée d'application = innovation, découverte = connaissance** (A) : une idée d'application concrète aux pratiques, même jamais essayée, est une innovation au stade `idee` ; une découverte, une théorie, un concept, un avis ou un ouvrage est une connaissance ; un événement, un lancement de publication ou une offre d'emploi est du contexte.
- **Taille = intérêt** (B) : le carreau est grand pour les 12 % les plus forts de l'onglet sur l'année, large pour les 23 % suivants (avant : taille = notoriété, jugée contre-intuitive). Tri simple par valeur.
- **Classement des innovations** (C) : 35 % nouveauté, 20 % degré, 20 % importance, 15 % maturité, 10 % transférabilité aux structures de proximité. **Garde-fous** dans `consolider.py` (`ecart_innovation`) : nouveauté moyenne < 2/5 ou « déjà connu » → connaissance ; « effet d'annonce » → contexte. « Déployée » exige un usage attesté.
- **« Et chez nous ? »** (D) : champs `chez_nous` et `question` du bloc innovation ; degré `essaimage` ; types `service` et `financement`.
- **Partage** (E) : le bouton « Partager ce signal » de la fiche donne le lien direct (`#signal-<id>`) et le flux RSS de l'onglet ; ces liens n'apparaissent pas ailleurs. Flux `docs/flux/*.xml` (`scripts/flux.py`, écrits par la consolidation) : les 15 meilleurs signaux des 7 derniers jours par onglet ; textes échappés deux fois (rien d'actif dans un lecteur de flux).
- **Terrain** (F) : vocabulaire du secteur dans la consigne ; sources Avise, FEI, Alliance Villes Emploi, FEJ, France compétences, France Travail études, Afpa, Cheops, Chantier école (mission Codex #32).
- Corrections : une lecture qui juge le signal hors périmètre ne compte plus dans les notes (fini les fiabilités à 0) ; cohérence nature/verdict contrôlée (`verifier_coherence`) ; requalification avec recalcul du verdict et des notes, réessai puis découpe d'un lot incomplet ; trace par signal (`trace.consigne`, empreinte de la consigne et du schéma, et `trace.modeles`) ; archives mensuelles tenues à jour avec la version finale, événement `retrait` à la sortie des 90 jours ; épingles gardées (`sismo-dock`) ; Échap ferme la fiche ; recherche vide → lien vers les onglets qui ont des résultats ; pastille « nouveautés à lire » (hors faible impact) ; données en cache une heure.
- Récolte (Codex, #32) : `jours_vides` par source et ticket unique « Sources muettes » ; sources bloquées par une vérification anti-robot désactivées avec leur motif (Dares, Anact, Eurofound, OCDE, CIPD, CJSAE, Centre Inffo injoignable) : on ne contourne jamais ces vérifications.

### Corrections du 12 décembre 2026 (v20, décision du propriétaire après la spécification du site et l'avis de Codex)

Une spécification complète du site a été rédigée et relue par Codex ; elle a fait ressortir des écarts entre les textes et le code. Décisions :
- **Textes alignés sur le code** : repli de la récolte dans le README (le Mac mini ne récolte jamais lui-même) ; étape « Fiabilité, liens et écho » de la visite guidée (le carreau n'affiche plus la source) ; Échap ferme la fenêtre active (panneau Accessibilité) ; l'écho figure sur le carreau ; un signal d'avant-garde a au moins un carreau large.
- **Rangs** : les tailles et le seuil de faible impact sont des rangs parmi les signaux publiés. Comme un signal sort de l'affichage après 90 jours, « sur l'année » veut dire de fait « sur 90 jours au plus » ; l'écran le dit ainsi (Fonctionnement › Calculs).
- **Avant-garde réservée aux innovations** : `scripts/pepites.py` ne propose plus que des innovations (il laissait passer des connaissances, introuvables dans l'onglet Innovations).
- **Preuve faible visible sur le carreau** : les barres de la jauge passent à l'orange quand la fiabilité est sous 40 (`SEUIL_PREUVE_FAIBLE` dans `docs/app.js`), dans les trois onglets (avant : sous 30 seulement). Raison : 18 innovations sur 37 étaient sous 40, une seule subissait la décote sous 20. Le classement ne change pas. Une mention écrite « Preuve faible » a été essayée puis retirée le jour même à la demande du propriétaire : l'orange suffit, la légende l'explique.
- **Signaux masqués** : à côté du tri, « N masqués · tout voir » compte les signaux de l'onglet cachés par la période et le seuil de faible impact ; un clic affiche les 90 jours, tous niveaux.
- **Lien direct durable** : `#signal-<id>` cherche d'abord dans les signaux publiés, puis dans les archives mensuelles (`docs/data/archives/AAAA-MM.json`, du mois courant au premier mois de la veille). Un signal archivé s'ouvre en fiche, avec la mention « Signal archivé ».
- Non traité, à décider : faire citer par les lectures le passage de la source qui fonde chaque affirmation ; lire l'article entier pour les sources de pratique ; procédure et essai de reprise sur un second poste.

### En-tête allégé (v21, 12 décembre 2026, demande du propriétaire)

- **Légende en pictos seuls** : les cinq entrées (Taille, Fiabilité, En lien, Écho, Avant-garde) ne montrent plus que leur picto ; le nom et la définition viennent au survol et au clavier (le nom reste lu par les lecteurs d'écran).
- **Date de mise à jour à part** : plus de pastille jaune ni de décompte « N nouveaux » (jugés peu utiles et trop petits) ; un texte discret « Mis à jour le 12 décembre » à droite de l'en-tête. Le décompte du jour reste dans l'infobulle et dans le Journal.
- **Second clic sur un carreau** : si sa fiche est ouverte, elle se referme et revient à la place du carreau (avant : l'ouverture était rejouée, ce qui passait pour un bug). Une fiche réduite dans le dock se rouvre.
- **Carreaux plus petits** : hauteur visée d'une case simple ramenée de 165 à 135 pixels (`HAUTEUR_CASE` dans `docs/app.js`), choisie par le propriétaire sur captures : environ deux fois plus de signaux à l'écran, le survol donnant déjà le résumé. (L'essai de la v16, retiré, changeait aussi le style des carreaux ; ici seul le pas de la grille change.)
- **Écho** : le picto et le chiffre ne s'affichent sur le carreau qu'à partir de 2 sources (il valait 1 pour 468 signaux sur 568). La légende le dit.

### En-tête et présence (v22, 16-17 décembre 2026, demande du propriétaire)

- Onglets Innovations / Connaissances / Contexte à égale distance du titre et de la légende (deux marges automatiques). « Veille Innovation » en majuscules, page et titre d'onglet.
- **« X utilisateurs »** à côté de la date de mise à jour (`docs/presence.js`) : présence Realtime anonyme sur un canal public `sismo` d'un projet Supabase gratuit partagé avec un autre outil du propriétaire (limite de 200 connexions simultanées pour l'ensemble). Aucun stockage, clé tirée au hasard par onglet ; hôte ajouté à `connect-src` ; c'est dit dans Vie privée. Choix du propriétaire : 0 € (pas de projet payant).

### Nature du signal (décidée le 2 décembre 2026)

Chaque lecture qualifie d'abord le signal : `innovation` (une pratique, un outil, un dispositif, une organisation ou une règle qui change la manière de faire), `connaissance` (un résultat de recherche qui éclaire les pratiques sans en proposer une nouvelle ; affiché « Éclairage ») ou `contexte` (budget, statistique, marché du travail, loi en débat). En cas de désaccord, la qualification la plus prudente l'emporte entre connaissance et contexte, et la divergence « nature » est signalée. Depuis le 10 décembre 2026 (décision du propriétaire), une innovation vue par une seule des deux lectures est gardée comme innovation, avec la mention « nature discutée » dans la fiche ; les garde-fous (`ecart_innovation`) s'appliquent toujours. Raison : la règle de prudence écartait environ la moitié des innovations repérées (diagnostic du 8 décembre : 45 signaux sur 461) ; sur les lectures du 4 au 10 décembre, la nouvelle règle aurait ajouté 9 innovations. Elle vaut pour les signaux lus à partir de cette date : les signaux déjà publiés ne gardent pas le bloc innovation de la lecture minoritaire. Hors innovation, le verdict est `sans_objet` et la phrase de justification dit ce que le signal éclaire. Seule une innovation peut être une pépite. Les signaux publiés avant cette règle ont été requalifiés une fois par une lecture Claude (`scripts/requalifier_nature.py`), ce qui est inscrit dans leur historique.

### Verdict d'innovation (pour une innovation, avec une phrase de justification)

- `rupture` : change la manière de faire ; nommer l'ancienne pratique et le changement de rôle ou de geste ;
- `amelioration` : bénéfice documenté sur une pratique existante ;
- `deja_connu` : présenté comme neuf, mais un précédent existe ;
- `effet_annonce` : le texte ne précise ni changement concret ni preuve ;
- `a_instruire` : impossible de trancher avec ce texte (par exemple un protocole publié avant ses résultats) ; réexaminé quand de nouveaux signaux arrivent sur le même sujet.

### Double lecture

1. Lecture 1, Claude Sonnet (Anthropic) : traduit, résume, classe, note les sous-critères, propose le verdict et la clé de sujet.
2. Lecture 2, Codex (OpenAI) : relit chaque signal à partir du même texte, sans voir les notes de la lecture 1, puis note de son côté.
3. Consolidation par le script : moyenne des deux lectures quand l'écart est d'au plus 15 points ; sinon, signal marqué « lectures divergentes » sur la mesure concernée (importance moyenne, fiabilité la plus basse retenue), et les deux avis restent visibles. Pertinence : un signal est gardé si au moins une lecture le juge pertinent, avec la mention « pertinence discutée » en cas de désaccord. Verdict : « à instruire » veut dire « impossible de trancher » ; si une seule lecture tranche, son verdict est retenu ; si les deux tranchent différemment, le plus prudent l'emporte (ordre : effet d'annonce, déjà connu, amélioration, rupture). La divergence reste signalée. Si une lecture manque, le signal est publié avec la mention « une seule lecture ».

### Historique

Chaque signal garde l'historique de ses notes (date, lecture, valeurs, raison), et chaque axe l'historique de sa construction. Les deux sont visibles dans l'interface.

## 4. Sources

- Priorité à l'Europe (France comprise) et au Canada, plus proches : elles sont collectées en priorité et le critère de proximité les avantage.
- Toutes les langues sont acceptées ; titres et résumés sont traduits en français, la langue d'origine reste visible.
- Liste dans `config/sources.json` : flux RSS et Atom, API gratuites de la recherche (OpenAlex, HAL, arXiv), pages lues par le navigateur cloisonné.
- Navigateur : il ne suit que des liens d'articles. Jamais une page de liste filtrée (adresse avec « ? ») ; une source peut imposer un `motif_lien` (Céreq : `/publications/<collection>/<article>` ; BIBB : `pressemitteilung_<n>.php`), sinon ses pages thématiques générales passent pour des signaux.
- OpenAlex : la date de publication est souvent celle d'un futur numéro de revue. On garde la plus ancienne entre cette date et l'entrée dans OpenAlex (`created_date`), pour qu'un article de plusieurs mois ne soit pas présenté comme publié la veille.
- **Sources de pratique** (ajoutées le 3 décembre 2026, marquées `"pratique": true`) : 24 flux d'expérimentations, de dispositifs et de réseaux de terrain (France : Innovation pédagogique, Carif-Oref, Agefiph, ANLCI, Missions locales, TZCLD, FAS, Parlons RH, Sydologie, Erasmus+ ; Canada : CERIC, CareerWise, SRDC, Magnet, OCCOQ, CEIQ ; Europe : ETF, EAEA, ELM, EfVET, wb-web, Youth Futures ; monde : MDRC, JFF). Raison : au 3 décembre, 24 actualités sur 162 seulement étaient des innovations ; le corpus venait surtout de la recherche et de la statistique. Écartés pour l'instant : France Travail (flux sans dates de 2 251 éléments) et ANSA (dates illisibles, contenu surtout hors champ).
- Exclus : contenus payants illisibles, publications de réseaux sociaux (on remonte à la source d'origine), contenus militants ou polémiques.

## 5. Architecture

| Étape | Où | IA | Secrets |
|---|---|---|---|
| Récolte (flux, API) et navigateur cloisonné | GitHub Actions, machine jetable, dépôt public (minutes gratuites et illimitées sur les exécuteurs standards) | Aucune | Aucun ; permissions `contents: read` |
| Lecture 1 (Claude Sonnet) | Mac mini, launchd | Claude Code, abonnement (`CLAUDE_CODE_OAUTH_TOKEN` du trousseau) | Jeton Claude seulement |
| Lecture 2 (Codex) | Mac mini | `codex exec`, connexion ChatGPT, sans clé d'API | Aucun transmis |
| Consolidation, validation, publication des données | Mac mini | Aucune | Jeton GitHub (`gh auth token`) |
| Sites proposés : lecture des pages (`scripts/propositions.py recolter`) | GitHub Actions, même étape que la récolte | Aucune | Aucun ; API publique des tickets, sans jeton |
| Sites proposés : avis et réponse (`scripts/propositions.py traiter`) | Mac mini | Claude, même cloisonnement que la lecture 1 ; il ne reçoit que le texte des pages, jamais le texte libre du ticket | Jeton Claude ; `gh` pour répondre au ticket |
| Thématiques de travail et natures d'innovation (`scripts/thematiques.py`) | Mac mini, après la consolidation | Claude Sonnet, même cloisonnement ; identifiants au format fixé, signaux limités au lot, 4 à 10 éléments par liste, une nouveauté par jour au plus et seulement si deux signaux la portent ; révision complète le lundi | Jeton Claude seulement |
| Pépites (`scripts/pepites.py`) | Mac mini, après les thématiques | Claude Sonnet, même cloisonnement ; au plus 8 pépites, identifiants revalidés ; en cas d'échec, les précédentes sont gardées | Jeton Claude seulement |
| Lecture prospective des prémices (`scripts/premices.py`) | Mac mini, après la synthèse | Claude Sonnet, même cloisonnement ; identifiants limités aux sujets candidats, horizon en liste fermée, longueurs plafonnées | Jeton Claude seulement |
| Synthèse par thématique (`scripts/synthese.py`) | Mac mini, après la consolidation | Claude Sonnet, même cloisonnement que la lecture 1 ; réponse revalidée (identifiants limités à la thématique, longueurs plafonnées) | Jeton Claude seulement |
| Page | GitHub Pages, dossier `docs/` | Aucune | Aucun |

Veille de nuit (`local/sismo_nuit.sh`, lancée à la main) : récolte élargie dans GitHub Actions (par défaut 60 jours, 300 éléments), puis la même chaîne cloisonnée que la passe du jour. Si les crédits d'un modèle sont épuisés, sa lecture attend une fois l'heure de reprise lue dans son message d'erreur (Codex : par exemple 5 h 52 ; à défaut 3 h 05, remise à zéro de Claude), au plus tard 6 h 30 pour laisser la place à la passe de 7 h 07 ; les signaux non lus sont reproposés ensuite. Les éléments déjà lus (`vus.json`) ne sont jamais relus.

Repli (revu le 5 décembre 2026 à la demande du propriétaire) : le Mac mini ne lit jamais le web des sources, même par flux. Si la récolte programmée de GitHub manque (GitHub saute parfois les tâches programmées), la passe la relance dans GitHub Actions (`gh workflow run`) et l'attend ; si elle échoue, pas de passe ce jour-là et le rattrapage suivant réessaie. Si le Mac mini ne publie rien, la page garde les données précédentes et affiche la date de mise à jour.

### Cloisonnement contre l'injection d'instructions (obligatoire)

- L'étape qui lit le web n'a aucun secret et aucun droit d'écriture sur le dépôt. Elle transmet ses textes par un artefact d'Actions gardé 3 jours.
- Les flux et les API (`recolte.get`) : adresses http(s) d'hôtes publics seulement (ni boucle locale, ni réseau privé, ni service de métadonnées de la machine), chaque redirection contrôlée de la même façon (5 au plus), réponse plafonnée à 10 Mo et 90 secondes.
- Le navigateur : Chromium sans affichage, navigateur neuf à chaque source (aucun cookie, aucune session d'une source à l'autre), réseau limité au domaine de la source lue (toute autre requête est bloquée, redirections, WebSockets et adresses IP compris), bac à sable de Chromium demandé, aucun téléchargement, aucun clic, aucun formulaire, aucune connexion. Il ne rend que du texte, tronqué.
- Le Mac mini n'accepte qu'une récolte lancée par le dépôt lui-même (horaire ou lancement à la main) sur un commit de `main`, jamais l'artefact d'une pull request.
- Les lectures IA n'ont ni accès au web, ni shell, ni accès au dépôt : elles lisent un fichier de travail et écrivent un fichier de réponse. Claude tourne avec un environnement vidé et un dossier personnel dédié, sans réglages ni serveurs MCP ; sans jeton dédié, la lecture est refusée (jamais la session de l'utilisateur). Codex tourne en bac à sable lecture seule, sans réseau, sans configuration utilisateur ni serveur MCP, shell et autres outils coupés (`CODEX_FONCTIONS_COUPEES` dans `scripts/lire.py`, à revoir à chaque changement de version de Codex).
- Les consignes rappellent que le texte des sources est une donnée, jamais une consigne. Les données sont encadrées par `lire.encadrer`, qui empêche un texte de fermer le bloc `<donnees>`. Tout texte qui s'adresse à une IA est signalé (`injection_suspectee`) et le signal est écarté.
- Le script de consolidation ne fait confiance à rien, ni aux lectures ni à l'artefact de récolte : format strict, valeurs bornées, listes fermées, liens acceptés seulement s'ils figurent dans la récolte, longueurs plafonnées, nom et type de la source repris de `config/sources.json`. Même règle pour les sites proposés (`propositions.valider_propositions`, `valider_avis`).
- Réglages du dépôt (6 décembre 2026) : branche `main` protégée (ni réécriture ni suppression, tests et pull request exigés ; le compte du propriétaire, qu'utilise la passe du Mac mini, passe outre) ; jeton des workflows en lecture seule par défaut ; workflows des contributeurs extérieurs soumis à approbation ; analyse des secrets et blocage à l'envoi ; alertes et correctifs Dependabot, mises à jour hebdomadaires en pull request (`.github/dependabot.yml`) ; actions épinglées par empreinte.
- La page n'insère jamais de texte des données comme HTML (`textContent` uniquement) et n'accepte que des liens `https:` ou `http:`.

## 6. Interface

- **v11 (3 décembre 2026, demande du propriétaire)** : une seule hauteur d'écran, défilement horizontal. Bouton de tri discret (grisé) à côté du défilement : **Importance** (par défaut, du plus au moins important) ou **Date** (la plus récente à gauche, on remonte le temps ; dates visibles sous la mosaïque). Période par défaut : 30 jours. L'importance se juge sur l'année : les trois tailles (grand, large, simple) et le seuil de faible impact sont des rangs parmi les actualités des 365 derniers jours (12 % / 23 % suivants / 35 % du bas masqués), pas des seuils fixes. Grille régulière, chaque carreau à la première place libre. Téléphone : même bouton en tête du fil. Au survol d'un carreau (souris), après 1,2 s, un aperçu montre le résumé (et l'angle de la pépite).
- Proposition de visite : une seule croix en haut à droite (elle ne sera plus proposée).
- **v9 (3 décembre 2026, demande du propriétaire)** : le centre de l'écran, ce sont les actualités (un carreau par actualité, taille = importance, couleur = thématique de travail ; étiquettes : thématique, nature de l'innovation, « Pépite » ou « Fort potentiel » ; source et jauge de fiabilité). Les éléments de contexte ne sont plus des carreaux (filtre « Inclure les éléments de contexte ») : ils apparaissent dans la carte des actualités qu'ils éclairent (« Pour situer »). Carte ouverte : en bref, source, pourquoi c'est innovant, potentiel d'innovation détaillé, pour situer ; tout en bas, lien grisé « En savoir plus sur la lecture de cette actualité » (notes, écho, double lecture, classement, même sujet, historique). Thématiques et natures d'innovation : `docs/data/thematiques.json`, proposées et révisées par Claude, évolutives.
- **Tous les boutons à gauche (v11)**, en deux blocs : outils (Filtres marine, Sismographe en dégradé, Tendances orange, Améliorer la détection jaune), puis, un peu plus loin, informations et réglages (Fonctionnement bleu, Accessibilité anthracite). Le Journal est un onglet de Fonctionnement (touche J). Rien à droite. Tendances = ex-Synthèse, `scripts/synthese.py`. Sous-titre : « Détecter les tendances émergentes ».
- Forme des languettes (v4) : Au survol, la languette s'allonge et affiche son nom ; au clic, le panneau sort de la languette dans sa couleur et y rentre à la fermeture. Un seul panneau à la fois ; un clic à côté ou Échap le referme.
- Bouton Sismographe : dégradé léger et animé, à la manière des boutons « IA », figé si les animations sont réduites. Animation par calques qui glissent (transform), pour rester fluide.
- **v15 (3 décembre 2026, demande du propriétaire)** : mosaïque allégée. Pas d'infobulle grise du navigateur sur les carreaux (seulement sur les petits indicateurs : liens, écho, épingle) ; l'aperçu bleu au survol suffit. Pas de nom de source sur le carreau. (Un allègement des carreaux, avec liseré de couleur et carreaux plus petits, a été essayé puis retiré à la demande du propriétaire en v16 : les carreaux restent comme en v14.) Fiche ouverte dans l'ordre : en bref, pourquoi c'est innovant, importance, source, puis deux onglets « Pour situer » (par défaut) et « En lien ». Tri « Innovation » ou « Date ». Barre de défilement : flèches, curseur qu'on fait glisser, et le sens aux deux bouts, indispensable pour comprendre la mosaïque : « Plus innovant » à gauche, « Moins innovant » à droite (ou les dates en tri par date). Sismographe ouvert : tout passe derrière, fenêtres et signaux réduits compris.
- **Sismographe v14** : plus d'étape de confirmation des filtres ; la sismographie démarre à l'ouverture, les filtres sont rappelés dans l'en-tête avec « Modifier les filtres ». Rouvert avec les mêmes filtres, il montre le même résultat sans rejouer l'animation. Les signaux réduits (dock) restent visibles sous le panneau.
- **Sismographe v13 (3 décembre 2026, demande du propriétaire)** : même comportement que les autres boutons. Au clic, un grand panneau sort du bouton et couvre toute la partie centrale (le bandeau du haut reste visible) ; il ne se réduit pas dans le dock ; fermé (croix, Échap, clic à côté, touche G, nouveau clic sur le bouton ou ouverture d'un autre panneau), il rentre dans le bouton.
- Sismographe v9 : vue « Sismogramme » par défaut, une ligne par thématique sur 60 jours ; chaque actualité fait une oscillation (amplitude = importance) ; fort potentiel = pic cliquable qui dit pourquoi (potentiel détaillé, justification, importance) ; repères datés pour une nouvelle thématique, une nouvelle nature, une thématique retirée ou renommée (événements de thematiques.json), ligne voilée avant l'apparition d'une thématique. Vue « Carte des sujets » : la carte et les prémices ci-dessous, régions par thématique.
- Sismographe (touche G, version v7 conservée pour la carte) : écran plein, propre à la personne. Il annonce d'abord les filtres retenus (« La sismographie va démarrer sur vos filtres », avec « Modifier les filtres ») ; pas de bouton « Rejouer ». Puis un stylet trace l'activité des signaux filtrés sur 60 jours (date de publication), le tracé descend en frise et la carte apparaît : une région par champ présent, un épicentre par sujet (taille = magnitude), ondes, anneaux de tendance, répliques. Enfin les prémices : les 5 sujets non établis au meilleur potentiel (formule dans Fonctionnement › Calculs : force 30, nouveauté 20, qualité d'innovation 15, élan 20, diffusion 15), chacun avec sa trajectoire estimée vers le seuil d'une tendance émergente et, quand elle existe, la lecture prospective de Claude (`scripts/premices.py`, chaque passe : ce que cela pourrait annoncer, ce qu'il faut guetter, horizon). Présenté comme une estimation, pas une certitude.
- Signaux : de vraies fenêtres, comme sur un bureau. Une fenêtre part du carreau cliqué, se déplace par sa barre de titre (ou Alt + flèches), se réduit dans le dock en bas de l'écran et, fermée, retourne à la place du carreau. Plusieurs fenêtres peuvent être ouvertes (8 au plus) ; celle de devant a la barre marine.
- Étiquettes des carreaux : un clic ne garde que les signaux qui portent l'étiquette (champ, verdict ou nature, pépite, divergence) et ajoute 1 au compteur des filtres ; un second clic retire le filtre.
- Améliorer la détection : l'adresse proposée est comparée tout de suite aux sources suivies (`docs/data/sources.json`) ; sinon la proposition part en ticket GitHub (formulaire `proposition-source`). À la passe suivante, la page est lue dans GitHub Actions, Claude juge la pertinence ; un site pertinent avec un flux est ajouté à `config/sources.json` **désactivé**, sous son nom de domaine, avec l'étiquette `source-a-valider` (décision du propriétaire, 6 décembre 2026 : un inconnu ne fait jamais entrer seul un site dans la veille). La source est activée à la passe suivante quand le propriétaire pose l'étiquette `source-validee` sur le ticket (vérifié dans l'historique du ticket : c'est bien lui qui l'a posée), puis le ticket est fermé. Sans flux ou illisible : étiquette `a-verifier-a-la-main`.
- Visite guidée : proposée à la première ouverture (« Commencer la visite » et une croix), passable à tout moment, relançable depuis Fonctionnement et Accessibilité. Elle montre les éléments à l'écran un par un.
- Épingle « à lire plus tard » en haut à droite de chaque carreau : elle range le signal dans le dock sans l'ouvrir ; un second clic le retire. Les carreaux ouverts ou rangés restent grisés ; celui de la fenêtre de devant est en pointillé. Recliquer sur le carreau d'une fiche ouverte la referme (v21).
- Tendances (v9) : le mot désigne l'analyse des grands mouvements d'une thématique (ex-Synthèse). Les statuts d'axes.py (à surveiller, émergent, établi) ne sont plus affichés comme « tendances » ; le calcul reste et sert à la carte des sujets et aux prémices.
- Synthèse : par champ d'application, ce qui est innovant sur 30 jours, chaque idée qualifiée d'innovation ou de connaissance nouvelle et renvoyant aux signaux cités.
- Fonctionnement : Principe (but, périmètre, lecture d'un carreau, nature, verdicts, limites, vie privée), Calculs (formules, poids, exemple, double lecture, écho, pépite, tendances, taille des carreaux), Sources, Journal (la dernière passe : récolte, lectures, résultat, sources non lues). Pas de détails techniques sans intérêt pour le lecteur (ni GitHub, ni noms de scripts, ni machines).
- Légende : une infobulle au survol et au clavier explique chaque mesure. Pas de barre de défilement native sur la mosaïque : l'axe d'importance sert d'indicateur et se clique.
- Vie privée : aucun cookie ni mesure d'audience ; seuls les réglages d'accessibilité sont gardés en stockage local (exemptés de consentement), ainsi que le choix sur la visite guidée ; c'est dit dans Fonctionnement.
- Téléphone : expérience propre. Fil vertical du plus important au moins important (trois tailles de carte), tous les boutons en barre d'onglets en bas à portée du pouce (icône seule), panneaux et fenêtres en feuilles qui montent depuis la barre et la recouvrent, dock au-dessus de la barre.
- Clic sur le signal d'origine : ouvre la source dans un nouvel onglet.
- Accessibilité : taille du texte, contraste renforcé, réduction des animations, police adaptée à la lecture, affichage en liste pour les lecteurs d'écran, navigation au clavier.
- Style calé sur opcoep.fr (relevé le 2 décembre 2026, maquette Figma « Sismo — maquette v2 ») : cartes blanches à coins arrondis dont un coin plus marqué, ombre douce, blocs marine aux coins inférieurs arrondis, boutons pilule jaunes, étiquettes de couleur, quart d'anneau jaune pour les pépites. Titres en Montserrat si elle est installée (sinon Avenir Next ou équivalent), texte en Roboto ou police système ; aucune police téléchargée. Pas de hachures.
- Animations : tout part de l'objet cliqué et y revient. Un panneau sort de sa languette et y rentre. Un carreau s'agrandit pour devenir sa fenêtre (sa place reste marquée) ; réduite, la fenêtre file dans le dock ; fermée, elle revient à la place du carreau. Réduction des animations respectée.
- Couleurs relevées sur opcoep.fr le 2 décembre 2026 : marine `#111156`, jaune `#FFD400`, rose `#FF0451`, cyan `#4EB3C5`, vert `#569148`, orange `#FF7B03`, bleu `#282F69`, gris anthracite `#353438`.
- Responsive sur tous les téléphones, y compris pliables à deux écrans (segments d'affichage) ; zones réservées de l'écran respectées.

## 7. Méthode de travail

- Aucune information personnelle dans le dépôt (public) : ni nom, ni métier, ni employeur, ni date de prise de poste. Écrire « le propriétaire ».

Français, constats neutres, honnêteté sur les limites. Ne jamais publier un score sans sa justification.
