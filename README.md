# Sismo

Veille quotidienne sur l'innovation en psychosociologie de l'apprentissage, du travail et de l'accompagnement des adultes. Chaque signal est un carreau ; plus il est grand, plus le sujet est important. Nom de travail.

**Page** : https://famickael.github.io/sismo/

Le cahier des charges complet est dans [CLAUDE.md](CLAUDE.md). La page elle-même explique son fonctionnement (rail de gauche, « Fonctionnement » : principe, calculs, sources) et propose une visite guidée.

## Comment ça marche

| Étape | Où | Ce qui se passe |
|---|---|---|
| Récolte | GitHub Actions, chaque matin vers 5 h 23 | Flux RSS, API de la recherche (OpenAlex, HAL, arXiv), pré-filtre multilingue, navigateur cloisonné pour les sites qui bloquent la lecture automatique. Aucune IA, aucun secret. |
| Lecture 1 | Mac mini, 7 h 07 | Claude Sonnet traduit, résume, classe et note chaque signal, sans aucun outil. |
| Lecture 2 | Mac mini | Codex note de son côté, en bac à sable lecture seule, sans réseau. |
| Consolidation | Mac mini | Un script revérifie tout, calcule importance, fiabilité, écho, pépites, axes et historique, puis publie `docs/data/`. |
| Synthèse | Mac mini | Claude rédige une synthèse par thématique des signaux innovants des 30 derniers jours (`docs/data/syntheses.json`), revalidée par le script. |
| Sites proposés | GitHub Actions puis Mac mini | Le bouton « Améliorer la détection » ouvre un ticket ; la page proposée est lue sans secret, Claude juge sa pertinence, un site pertinent avec un flux est ajouté à `config/sources.json` et le ticket reçoit une réponse. |
| Page | GitHub Pages | Page statique qui lit `docs/data/`. |

Si la récolte GitHub manque, la passe la relance dans GitHub Actions et l'attend : le Mac mini ne lit jamais lui-même le web des sources. Si le Mac mini ne publie rien, la page garde les données de la veille et affiche sa date.

## Coûts

- GitHub Actions : gratuit et illimité sur les exécuteurs standards d'un dépôt public ([documentation GitHub](https://docs.github.com/en/billing/concepts/product-billing/github-actions)). Les workflows utilisent `ubuntu-latest`, jamais un exécuteur « larger ». GitHub Pages est gratuit pour un dépôt public.
- Claude : décompté de l'abonnement, par le jeton `CLAUDE_CODE_OAUTH_TOKEN` rangé dans le trousseau du Mac mini.
- Codex : décompté de l'abonnement ChatGPT déjà connecté sur le Mac mini. Aucune clé d'API.

## Installation sur le Mac mini (une fois)

```bash
bash ~/Documents/GitHub/sismo/local/installer.sh
```

Le jeton Claude est lu dans le trousseau, service `sismo`, sinon `veille-x` (celui de la veille X, déjà en place). Pour un jeton propre à Sismo :

```bash
security add-generic-password -U -s sismo -a CLAUDE_CODE_OAUTH_TOKEN -w
```

La commande demande la valeur (générée par `claude setup-token`), qui n'apparaît ni à l'écran ni dans l'historique. Le jeton est valable un an.

Lancer une passe à la main :

```bash
SISMO_FORCER=oui bash ~/Library/Application\ Support/sismo/depot/local/sismo_local.sh
```

Journaux : `~/Library/Logs/sismo/`. Après 2 échecs dans la journée, une issue « Passe Sismo en échec » est ouverte.

## Entretien

- GitHub désactive les tâches planifiées d'un dépôt public après 60 jours sans activité. Le commit quotidien des données suffit à l'éviter ; si la récolte s'arrête, la relancer depuis l'onglet Actions.
- Sources : `config/sources.json`. Pré-filtre : `config/mots_cles.json`. Taxonomie : `config/taxonomie.json`. Consigne des lectures : `prompts/lecture.md`.
- Tests : `python -m pytest tests` (aussi lancés par GitHub Actions à chaque modification des scripts).

## Second avis

La grille de scores, les règles des axes et les sources ont été relues par Codex le 2 décembre 2026 : [docs-avis/avis-codex.md](docs-avis/avis-codex.md). Ce qui a été retenu est intégré au cahier des charges (sections 2 à 4).

## Licence

Code : MIT (`LICENSE`). Données publiées (`docs/data/`, `docs/flux/`) : CC BY 4.0, voir `LICENSE-DONNEES.md`.
