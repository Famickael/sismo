#!/bin/bash
# Passe quotidienne de Sismo sur le Mac mini : lectures IA, consolidation, publication des données.
#
# Lancée par launchd (local/installer.sh) à 7 h 07, puis 9 h 07, 12 h 07 et 18 h 07 en rattrapage.
# Le premier lancement réussi du jour fait la passe ; les suivants s'arrêtent aussitôt.
#
# 1. Récupère la récolte du jour faite dans GitHub Actions (artefact « recolte »). À défaut, relance
#    la récolte dans GitHub Actions et l'attend. Le Mac mini ne lit jamais le web des sources lui-même :
#    sans récolte GitHub, pas de passe (le site garde les données précédentes, le rattrapage réessaie).
# 2. Lecture 1 : Claude (jeton d'abonnement lu dans le trousseau, environnement vidé, aucun outil).
# 3. Lecture 2 : Codex (connexion ChatGPT existante, bac à sable lecture seule, sans réseau, sans MCP).
# 4. Consolidation par script, synthèse, sites proposés, puis commit des données publiées (docs/data)
#    et de la liste des sources (config/sources.json).
#
# Variables utiles à la main : SISMO_FORCER=oui (ignore « déjà fait »), SISMO_ESSAI=oui (ni commit ni push).
# Trousseau : service « sismo » (sinon « veille-x »), compte CLAUDE_CODE_OAUTH_TOKEN.

principal() {
  set -uo pipefail
  export PATH="$HOME/.local/node/bin:$HOME/.local/bin:/Library/Frameworks/Python.framework/Versions/3.14/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
  export LANG=fr_FR.UTF-8 TZ=Europe/Paris
  local BASE="$HOME/Library/Application Support/sismo"
  local DEPOT="$BASE/depot" ETAT="$BASE/etat" VENV="$BASE/venv" JOURNAUX="$HOME/Library/Logs/sismo"
  local REPO="Famickael/sismo" DATE
  DATE=$(date +%Y-%m-%d)
  mkdir -p "$ETAT" "$JOURNAUX"
  exec >> "$JOURNAUX/$DATE.log" 2>&1
  echo "=== $(date '+%H:%M:%S') lancement"

  mkdir "$ETAT/verrou" 2>/dev/null || { echo "Passe déjà en cours."; return 0; }
  trap "rmdir \"$ETAT/verrou\" 2>/dev/null" EXIT
  if [ "${SISMO_FORCER:-non}" != "oui" ] && [ "$(cat "$ETAT/reussi" 2>/dev/null)" = "$DATE" ]; then
    echo "Passe du jour déjà faite."; return 0
  fi
  local TENTATIVES; TENTATIVES=$(( $(cat "$ETAT/tentatives-$DATE" 2>/dev/null || echo 0) + 1 ))
  echo "$TENTATIVES" > "$ETAT/tentatives-$DATE"
  find "$ETAT" -name 'tentatives-*' -mtime +7 -delete 2>/dev/null

  echec() {
    echo "ÉCHEC : $1"
    if [ "$TENTATIVES" -ge 2 ] && [ "${SISMO_ESSAI:-non}" != "oui" ]; then
      gh issue create -R "$REPO" --assignee Famickael --title "Passe Sismo en échec ($DATE)" \
        --body "La passe du $DATE a échoué $TENTATIVES fois. Dernière raison : $1. Journal sur le Mac mini : \`~/Library/Logs/sismo/$DATE.log\`." >/dev/null 2>&1 \
        || echo "Issue d'échec non créée."
    fi
    return 1
  }

  cd "$DEPOT" || { echec "dépôt local absent : lancer local/installer.sh"; return 1; }
  git fetch -q origin main && git reset -q --hard && git checkout -q -f -B main origin/main && git reset -q --hard origin/main && git clean -qfd -e travail \
    || { echec "mise à jour du dépôt impossible"; return 1; }
  # bash a lu ce script (fonction principal) avant la mise à jour du dépôt : sans relance, la passe tournerait
  # avec la version de la veille (le 7 décembre, l'ancienne récolte locale a encore tourné ainsi). Une seule relance.
  if [ "${SISMO_A_JOUR:-non}" != "oui" ]; then
    echo "$((TENTATIVES - 1))" > "$ETAT/tentatives-$DATE"
    rmdir "$ETAT/verrou" 2>/dev/null; trap - EXIT
    export SISMO_A_JOUR=oui
    exec /bin/bash "$DEPOT/local/sismo_local.sh"
  fi
  "$VENV/bin/pip" install -q -r requirements.txt || { echec "dépendances Python"; return 1; }
  rm -rf travail && mkdir travail

  # 1. Récolte du jour, toujours dans GitHub Actions (machine jetable, sans secret). Jamais ici.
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

  local RUN AUJ DEBUT i
  local DU_DEPOT='(.event == "schedule" or .event == "workflow_dispatch")'
  AUJ=$(date -u +%Y-%m-%d)
  RUN=$(gh run list -R "$REPO" -w recolte.yml -s success -L 30 --json databaseId,createdAt,event \
        -q "[.[] | select($DU_DEPOT and (.createdAt | startswith(\"$AUJ\")))] | first | .databaseId // empty" 2>/dev/null)
  if [ -z "$RUN" ]; then
    # Une récolte du jour est peut-être déjà en cours (relance d'une passe précédente) : on l'attend.
    RUN=$(gh run list -R "$REPO" -w recolte.yml -L 30 --json databaseId,createdAt,status,event \
          -q "[.[] | select($DU_DEPOT and (.createdAt | startswith(\"$AUJ\")) and .status != \"completed\")] | first | .databaseId // empty" 2>/dev/null)
    if [ -z "$RUN" ]; then
      echo "Pas de récolte GitHub Actions du jour : relance dans GitHub Actions."
      DEBUT=$(date -u +%Y-%m-%dT%H:%M:%SZ)
      gh workflow run recolte.yml -R "$REPO" || { echec "relance de la récolte impossible"; return 1; }
      for i in $(seq 30); do
        sleep 10
        RUN=$(gh run list -R "$REPO" -w recolte.yml -e workflow_dispatch -L 5 --json databaseId,createdAt \
              -q "[.[] | select(.createdAt >= \"$DEBUT\")] | last | .databaseId // empty" 2>/dev/null)
        [ -n "$RUN" ] && break
      done
      [ -n "$RUN" ] || { echec "récolte relancée introuvable"; return 1; }
    fi
    echo "Attente de la récolte GitHub Actions (passe $RUN)."
    gh run watch "$RUN" -R "$REPO" --exit-status --interval 30 >/dev/null || { echec "récolte GitHub Actions en erreur"; return 1; }
  fi
  recolte_de_confiance "$RUN" || { echec "récolte refusée : la passe $RUN ne vient pas de la branche main du dépôt"; return 1; }
  gh run download "$RUN" -R "$REPO" -n recolte -D travail >/dev/null 2>&1 && [ -f travail/recolte.json ] && [ -s travail/recolte.json ] \
    || { echec "artefact de récolte absent (passe $RUN)"; return 1; }
  echo "Récolte GitHub Actions du jour récupérée (passe $RUN)."

  # 2. Lecture 1 : Claude, jeton du trousseau seulement.
  local JETON
  JETON=$(security find-generic-password -s sismo -a CLAUDE_CODE_OAUTH_TOKEN -w 2>/dev/null \
          || security find-generic-password -s veille-x -a CLAUDE_CODE_OAUTH_TOKEN -w 2>/dev/null) \
    || { echec "jeton Claude absent du trousseau"; return 1; }
  CLAUDE_CODE_OAUTH_TOKEN="$JETON" "$VENV/bin/python" scripts/lire.py claude || echo "Lecture 1 en échec : on continue avec la lecture 2."

  # 3. Lecture 2 : Codex.
  "$VENV/bin/python" scripts/lire.py codex || echo "Lecture 2 en échec : signaux publiés avec une seule lecture."

  [ -s travail/lecture1.json ] || [ -s travail/lecture2.json ] || { echec "aucune lecture produite"; return 1; }

  # 4. Consolidation et publication des données.
  "$VENV/bin/python" scripts/consolider.py || { echec "consolidation"; unset JETON; return 1; }

  # 4 bis. Thématiques de travail et natures d'innovation, évolutives (Claude, sans outil) ; révision le lundi.
  CLAUDE_CODE_OAUTH_TOKEN="$JETON" "$VENV/bin/python" scripts/thematiques.py || echo "Thématiques en échec : la carte précédente est gardée."
  CLAUDE_CODE_OAUTH_TOKEN="$JETON" "$VENV/bin/python" scripts/pepites.py || echo "Pépites en échec : les précédentes sont gardées."

  # 5. Tendances par thématique (Claude, sans outil) ; en cas d'échec on garde la précédente.
  CLAUDE_CODE_OAUTH_TOKEN="$JETON" "$VENV/bin/python" scripts/synthese.py || echo "Synthèse en échec : la précédente est gardée."

  # 5 bis. Lecture prospective des prémices du sismographe (Claude, sans outil) ; en cas d'échec on garde la précédente.
  CLAUDE_CODE_OAUTH_TOKEN="$JETON" "$VENV/bin/python" scripts/premices.py || echo "Prémices en échec : les précédentes sont gardées."

  # 6. Sites proposés par les lecteurs : avis de Claude (sans outil), ajout éventuel à config/sources.json, réponse au ticket.
  CLAUDE_CODE_OAUTH_TOKEN="$JETON" "$VENV/bin/python" scripts/propositions.py traiter || echo "Propositions en échec : réessai à la prochaine passe."
  "$VENV/bin/python" scripts/propositions.py publier || echo "Liste publique des sources non mise à jour."
  unset JETON
  if [ "${SISMO_ESSAI:-non}" = "oui" ]; then echo "Essai : ni commit ni push."; return 0; fi
  git add docs/data docs/flux config/sources.json
  if ! git diff --cached --quiet; then
    git -c user.name="Sismo (passe automatique)" -c user.email="296390398+Famickael@users.noreply.github.com" commit -q -m "Passe du $DATE"
    local i; for i in 1 2 3 4; do
      git push -q origin HEAD:main && break
      sleep $((i * 5)); git pull -q --rebase origin main
      [ "$i" = 4 ] && { echec "push impossible"; return 1; }
    done
  fi
  echo "$DATE" > "$ETAT/reussi"
  echo "=== $(date '+%H:%M:%S') passe terminée"
}

principal "$@"; exit $?
