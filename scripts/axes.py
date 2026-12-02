"""Révision hebdomadaire des axes de Sismo (le lundi). Règles : CLAUDE.md, section 2.

Un axe est un sujet (ensemble de clés de sujet rapprochées) qui franchit des seuils stables.
Statuts : surveille, emergent, etabli, archive. Chaque décision est inscrite dans l'historique.
"""
from __future__ import annotations

import datetime as dt

SEUIL_SIGNAUX = 5
SEUIL_ORIGINES = 3
LUNDIS_POUR_ETABLI = 4
SEMAINES_CONTRIBUTION = 2
JOURS_AVANT_ARCHIVAGE = 90
LACUNE_MAX = 3


def date_signal(s: dict) -> str:
    """Date qui place un signal dans le temps : sa publication si elle est connue et antérieure à la détection
    (un rattrapage ne doit pas faire croire que tout est paru le même jour), sinon sa détection."""
    pub = (s.get("origine") or {}).get("date_pub") or ""
    det = s["date_detection"]
    return pub if len(pub) == 10 and pub <= det else det


def semaine(date: str) -> str:
    a, s, _ = dt.date.fromisoformat(date).isocalendar()
    return f"{a}-S{s:02d}"


def lacune(jours_recolte: list[str], depuis: str, jusqua: str) -> bool:
    """Vrai si la récolte a manqué plus de LACUNE_MAX jours de suite dans la période."""
    jours = sorted(j for j in jours_recolte if depuis <= j <= jusqua)
    bornes = [depuis] + jours + [jusqua]
    return any((dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days > LACUNE_MAX + 1 for a, b in zip(bornes, bornes[1:]))


def reviser(axes: dict, signaux: list[dict], sujets: dict, aujourd_hui: str, jours_recolte: list[str]) -> dict:
    jour = dt.date.fromisoformat(aujourd_hui)
    l30 = (jour - dt.timedelta(days=30)).isoformat()
    l90 = (jour - dt.timedelta(days=90)).isoformat()
    tous = axes.get("axes", {})

    par_sujet: dict[str, list[dict]] = {}
    for s in signaux:
        par_sujet.setdefault(s["sujet_id"], []).append(s)

    for sid in set(par_sujet) | set(tous):
        liste = par_sujet.get(sid, [])
        s30 = [s for s in liste if date_signal(s) >= l30]
        o30 = {s["origine"]["domaine_editorial"] for s in s30}
        o90 = {s["origine"]["domaine_editorial"] for s in liste if date_signal(s) >= l90}
        au_seuil = len(s30) >= SEUIL_SIGNAUX and len(o30) >= SEUIL_ORIGINES
        a_surveiller = any(s.get("pepite") for s in s30) or len(o30) >= 2 or len(o90) >= 3
        ax = tous.get(sid)
        libelle = sujets.get(sid, {}).get("libelle", sid)
        ids30 = [s["id"] for s in s30][:12]

        def noter(decision: str, regle: str):
            ax["historique"].append({"date": aujourd_hui, "decision": decision, "regle": regle,
                                     "signaux": ids30, "n30": len(s30), "origines30": len(o30)})

        if ax is None:
            if not (au_seuil or a_surveiller):
                continue
            ax = tous[sid] = {"libelle": libelle, "statut": "surveille", "cree_le": aujourd_hui, "historique": [],
                              "lundis_au_seuil": 0, "premiere_revue_seuil": None, "semaines_contribution": [],
                              "sous_seuil_depuis": None}
            if not au_seuil:
                noter("surveille", "pépite, ou 2 origines en 30 jours, ou 3 origines en 90 jours")
        ax["libelle"] = libelle
        ax["n30"], ax["origines30"], ax["origines90"] = len(s30), len(o30), len(o90)

        if au_seuil:
            ax["sous_seuil_depuis"] = None
            ax["lundis_au_seuil"] += 1
            if ax["premiere_revue_seuil"] is None:
                ax["premiere_revue_seuil"] = aujourd_hui
            semaines = {semaine(s["date_detection"]) for s in s30 if s["date_detection"] > ax["premiere_revue_seuil"]}
            ax["semaines_contribution"] = sorted(set(ax["semaines_contribution"]) | semaines)
            if ax["statut"] in ("surveille", "archive"):
                ax["statut"] = "emergent"
                noter("emergent" if not any(h["decision"] == "archive" for h in ax["historique"]) else "reactive",
                      f"au moins {SEUIL_SIGNAUX} signaux et {SEUIL_ORIGINES} origines indépendantes en 30 jours")
            elif (ax["statut"] == "emergent" and ax["lundis_au_seuil"] >= LUNDIS_POUR_ETABLI
                  and len(ax["semaines_contribution"]) >= SEMAINES_CONTRIBUTION):
                ax["statut"] = "etabli"
                noter("etabli", f"{LUNDIS_POUR_ETABLI} lundis au seuil et contributions nouvelles sur {SEMAINES_CONTRIBUTION} semaines distinctes")
        else:
            ax["lundis_au_seuil"] = 0
            ax["premiere_revue_seuil"] = None
            if ax["statut"] in ("emergent", "etabli"):
                ax["sous_seuil_depuis"] = ax["sous_seuil_depuis"] or aujourd_hui
                ecoule = (jour - dt.date.fromisoformat(ax["sous_seuil_depuis"])).days
                if ecoule >= JOURS_AVANT_ARCHIVAGE:
                    if lacune(jours_recolte, ax["sous_seuil_depuis"], aujourd_hui):
                        if not ax["historique"] or ax["historique"][-1]["decision"] != "archivage_suspendu":
                            noter("archivage_suspendu", f"lacune de récolte de plus de {LACUNE_MAX} jours dans la période")
                    else:
                        ax["statut"] = "archive"
                        noter("archive", f"{JOURS_AVANT_ARCHIVAGE} jours continus sous le seuil")
            elif ax["statut"] == "surveille" and not a_surveiller and not liste:
                del tous[sid]

    return {"revise_le": aujourd_hui, "axes": tous}
