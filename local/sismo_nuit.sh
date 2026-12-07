#!/bin/bash
# Veille de nuit de Sismo (rattrapage) sur le Mac mini : récolte élargie, puis la même chaîne que la passe du jour.
#
# - La récolte se fait dans GitHub Actions (machine jetable, sans secret, navigateur cloisonné), lancée à la main
#   avec une fenêtre élargie (par défaut 60 jours, 30 éléments par source, 300 au total).
# - Lectures, consolidation et synthèse : mêmes scripts et même cloisonnement que la passe du jour.
# - Crédits épuisés : chaque lecture attend une fois l'heure de reprise lue dans le message (à défaut 3 h 05, au plus tard 6 h 30) ; sinon les signaux non lus
#   seront reproposés aux passes suivantes.
# - Ne marque pas la passe du jour comme faite : la passe de 7 h 07 a lieu normalement (elle attend si la nuit tourne encore).
#
# Lancement : [SISMO_PARALLELES=4] bash local/sismo_nuit.sh [fenetre] [par_source] [total]

principal() {
  set -uo pipefail
  export PATH="$HOME/.local/node/bin:$HOME/.local/bin:/Library/Frameworks/Python.framework/Versions/3.14/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
  export LANG=fr_FR.UTF-8 TZ=Europe/Paris
  local BASE="$HOME/Library/Application Support/sismo"
  local DEPOT="$BASE/depot" ETAT="$BASE/etat" VENV="$BASE/venv" JOURNAUX="$HOME/Library/Logs/sismo"
  local REPO="Famickael/sismo" DATE FENETRE="${1:-60}" PAR_SOURCE="${2:-30}" TOTAL="${3:-300}"
  DATE=$(date +%Y-%m-%d)
  mkdir -p "$ETAT" "$JOURNAUX"
  exec >> "$JOURNAUX/$DATE-nuit.log" 2>&1
  echo "=== $(date '+%H:%M:%S') veille de nuit : fenêtre $FENETRE jours, $PAR_SOURCE par source, $TOTAL au total"

  mkdir "$ETAT/verrou" 2>/dev/null || { echo "Une passe est déjà en cours."; return 1; }
  trap "rmdir \"$ETAT/verrou\" 2>/dev/null" EXIT

  cd "$DEPOT" || { echo "ÉCHEC : dépôt local absent"; return 1; }
  git fetch -q origin main && git reset -q --hard && git checkout -q -f -B main origin/main && git reset -q --hard origin/main && git clean -qfd \
    || { echo "ÉCHEC : mise à jour du dépôt"; return 1; }
  # Relance de la version à jour du script (bash l'a lu avant la mise à jour du dépôt).
  if [ "${SISMO_A_JOUR:-non}" != "oui" ]; then
    rmdir "$ETAT/verrou" 2>/dev/null; trap - EXIT
    export SISMO_A_JOUR=oui
    exec /bin/bash "$DEPOT/local/sismo_nuit.sh" "$@"
  fi
  "$VENV/bin/pip" install -q -r requirements.txt || { echo "ÉCHEC : dépendances"; return 1; }
  rm -rf travail && mkdir travail

  # 1. Récolte élargie dans GitHub Actions.
  # Une récolte n'est acceptée que si elle vient du dépôt lui-même : lancée par l'horaire ou à la main, sur un
  # commit de main. Une pull request, qu'un inconnu peut ouvrir avec son propre recolte.yml, produit aussi une
  # passe « recolte.yml » réussie et un artefact « recolte » : elle ne doit jamais être prise pour la récolte du jour.
  recolte_de_confiance() {
    local infos
    infos=$(gh run view "$1" -R "$REPO" --json event,headSha -q '.event + " " + .headSha' 2>/dev/null) || return 1
    case "${infos%% *}" in schedule|workflow_dispatch) ;; *) return 1 ;; esac
    git fetch -q origin main 2>/dev/null  # main a pu avancer depuis le début de la passe
    git merge-base --is-ancestor "${infos##* }" origin/main 2>/dev/null
  }

  local DEBUT RUN i
  DEBUT=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  gh workflow run recolte.yml -R "$REPO" -f fenetre="$FENETRE" -f par_source="$PAR_SOURCE" -f total="$TOTAL" \
    || { echo "ÉCHEC : lancement de la récolte"; return 1; }
  for i in $(seq 30); do
    sleep 10
    RUN=$(gh run list -R "$REPO" -w recolte.yml -e workflow_dispatch -L 5 --json databaseId,createdAt \
          -q "[.[] | select(.createdAt >= \"$DEBUT\")] | last | .databaseId // empty")
    [ -n "$RUN" ] && break
  done
  [ -n "$RUN" ] || { echo "ÉCHEC : récolte introuvable"; return 1; }
  echo "Récolte GitHub Actions : passe $RUN"
  gh run watch "$RUN" -R "$REPO" --exit-status --interval 30 >/dev/null || { echo "ÉCHEC : récolte en erreur"; return 1; }
  recolte_de_confiance "$RUN" || { echo "ÉCHEC : récolte refusée, la passe $RUN ne vient pas de la branche main du dépôt"; return 1; }
  gh run download "$RUN" -R "$REPO" -n recolte -D travail >/dev/null && [ -f travail/recolte.json ] && [ -s travail/recolte.json ] \
    || { echo "ÉCHEC : artefact absent"; return 1; }
  "$VENV/bin/python" -c "import json;d=json.load(open('travail/recolte.json'));print(len(d['elements']),'éléments récoltés')"

  # 2 et 3. Lectures cloisonnées, avec attente de la remise à zéro des crédits.
  local JETON
  JETON=$(security find-generic-password -s sismo -a CLAUDE_CODE_OAUTH_TOKEN -w 2>/dev/null \
          || security find-generic-password -s veille-x -a CLAUDE_CODE_OAUTH_TOKEN -w 2>/dev/null) \
    || { echo "ÉCHEC : jeton Claude absent"; return 1; }
  export SISMO_ATTENDRE_CREDIT=oui
  # Les deux lectures tournent en même temps, chacune avec plusieurs lots en parallèle (SISMO_PARALLELES,
  # 4 par défaut) ; chaque lot reste dans son propre processus cloisonné, sans outil ni réseau.
  export SISMO_PARALLELES="${SISMO_PARALLELES:-4}"
  echo "--- $(date '+%H:%M') lectures 1 (Claude) et 2 (Codex) en parallèle, $SISMO_PARALLELES lots à la fois chacune"
  CLAUDE_CODE_OAUTH_TOKEN="$JETON" "$VENV/bin/python" scripts/lire.py claude > travail/lecture1.log 2>&1 &
  local P1=$!
  "$VENV/bin/python" scripts/lire.py codex > travail/lecture2.log 2>&1 &
  local P2=$!
  wait "$P1" || echo "Lecture 1 en échec."
  wait "$P2" || echo "Lecture 2 en échec."
  cat travail/lecture1.log travail/lecture2.log
  [ -s travail/lecture1.json ] || [ -s travail/lecture2.json ] || { echo "ÉCHEC : aucune lecture"; unset JETON; return 1; }

  # 4. Consolidation, synthèse, prémices.
  echo "--- $(date '+%H:%M') consolidation"
  "$VENV/bin/python" scripts/consolider.py || { echo "ÉCHEC : consolidation"; unset JETON; return 1; }
  CLAUDE_CODE_OAUTH_TOKEN="$JETON" "$VENV/bin/python" scripts/thematiques.py || echo "Thématiques en échec : la carte précédente est gardée."
  CLAUDE_CODE_OAUTH_TOKEN="$JETON" "$VENV/bin/python" scripts/pepites.py || echo "Pépites en échec : les précédentes sont gardées."
  CLAUDE_CODE_OAUTH_TOKEN="$JETON" "$VENV/bin/python" scripts/synthese.py || echo "Synthèse en échec : la précédente est gardée."
  if [ -f scripts/premices.py ]; then
    CLAUDE_CODE_OAUTH_TOKEN="$JETON" "$VENV/bin/python" scripts/premices.py || echo "Prémices en échec : les précédentes sont gardées."
  fi
  unset JETON

  git add docs/data docs/flux
  if ! git diff --cached --quiet; then
    git -c user.name="Sismo (passe automatique)" -c user.email="296390398+Famickael@users.noreply.github.com" commit -q -m "Veille de nuit du $DATE"
    for i in 1 2 3 4; do
      git push -q origin HEAD:main && break
      sleep $((i * 5)); git pull -q --rebase origin main
      [ "$i" = 4 ] && { echo "ÉCHEC : push impossible"; return 1; }
    done
  fi
  echo "=== $(date '+%H:%M:%S') veille de nuit terminée"
}

principal "$@"; exit $?
