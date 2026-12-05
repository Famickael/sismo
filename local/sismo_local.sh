#!/bin/bash
# Passe quotidienne de Sismo sur le Mac mini : lectures IA, consolidation, publication des données.
#
# Lancée par launchd (local/installer.sh) à 7 h 07, puis 9 h 07, 12 h 07 et 18 h 07 en rattrapage.
# Le premier lancement réussi du jour fait la passe ; les suivants s'arrêtent aussitôt.
#
# 1. Récupère la récolte du jour faite dans GitHub Actions (artefact « recolte »). À défaut,
#    récolte ici par flux et API seulement, jamais avec le navigateur.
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
  git fetch -q origin main && git checkout -q -B main origin/main && git reset -q --hard origin/main && git clean -qfd -e travail \
    || { echec "mise à jour du dépôt impossible"; return 1; }
  "$VENV/bin/pip" install -q -r requirements.txt || { echec "dépendances Python"; return 1; }
  rm -rf travail && mkdir travail

  # 1. Récolte du jour (GitHub Actions), sinon repli local sans navigateur.
  local RUN
  RUN=$(gh run list -R "$REPO" -w recolte.yml -s success -L 1 --json databaseId,createdAt \
        -q ".[] | select(.createdAt | startswith(\"$(date -u +%Y-%m-%d)\")) | .databaseId" 2>/dev/null)
  if [ -n "$RUN" ] && gh run download "$RUN" -R "$REPO" -n recolte -D travail >/dev/null 2>&1 && [ -s travail/recolte.json ]; then
    echo "Récolte GitHub Actions du jour récupérée (passe $RUN)."
  else
    echo "Pas de récolte GitHub Actions du jour : récolte locale sans navigateur."
    "$VENV/bin/python" scripts/recolte.py || { echec "récolte locale"; return 1; }
  fi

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
