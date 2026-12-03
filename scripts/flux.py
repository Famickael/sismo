"""Flux RSS de Sismo : pour chaque onglet, les 15 meilleurs signaux des 7 derniers jours. Aucune IA ici.

Le classement reprend celui du site (docs/app.js, partsDe) : dans l'onglet Innovations, la nouveauté,
le degré, l'importance, la maturité et la transférabilité ; ailleurs, l'importance, la nouveauté et la fiabilité.
Les liens mènent à la fiche du signal sur Sismo (#signal-…), pas directement à la source.
"""
from __future__ import annotations

import datetime as dt
import html
from email.utils import format_datetime
from pathlib import Path
from xml.sax.saxutils import escape

SITE = "https://famickael.github.io/sismo/"
JOURS = 7
MAX = 15
ONGLETS = {
    "innovation": ("innovations", "Innovations", "Les nouvelles façons de faire repérées cette semaine, avec ce qu'il faut pour s'en inspirer."),
    "connaissance": ("connaissances", "Connaissances", "Les études, données et concepts les plus importants de la semaine."),
    "contexte": ("contexte", "Contexte", "Ce qui a changé autour de nous cette semaine : règles, marché, politiques, financements."),
}
MATURITE = {"idee": 0.35, "experimentation": 0.75, "deploye": 1}
DEGRE = {"incremental": 0.5, "radical": 1, "essaimage": 0.5}


def note(s: dict, cle: str, defaut: float) -> float:
    if cle == "nouveaute" and isinstance(s.get("nouveaute"), (int, float)):
        return float(s["nouveaute"])
    v = [x.get("notes_importance", {}).get(cle) for x in s.get("lectures", {}).values() if x.get("pertinent", True)]
    v = [n for n in v if isinstance(n, (int, float))]
    return sum(v) / len(v) if v else defaut


def valeur(s: dict) -> float:
    imp, fia = s["importance"] / 100, s["fiabilite"] / 100
    nouv = min(5, note(s, "nouveaute", s["importance"] / 20)) / 5
    b = s.get("innovation") if s.get("nature") == "innovation" else None
    if b:
        transf = min(5, note(s, "transferabilite", 2.5)) / 5
        v = 35 * nouv + 20 * DEGRE.get(b["degre"], 0.5) + 20 * imp + 15 * MATURITE.get(b["maturite"], 0.35) + 10 * transf
        return v * (0.8 if s["fiabilite"] < 20 else 1)
    if s.get("nature") == "connaissance":
        return 50 * imp + 30 * nouv + 20 * fia
    return 60 * imp + 20 * nouv + 20 * fia


def description(s: dict) -> str:
    lignes = [s["resume_fr"]]
    b = s.get("innovation") if s.get("nature") == "innovation" else None
    if b:
        for lib, cle in (("Nouveau", "nouveaute"), ("Pour qui", "valeur"), ("Où", "mise_en_oeuvre"), ("Et chez nous ?", "chez_nous")):
            if b.get(cle):
                lignes.append(f"{lib} : {b[cle]}")
        if b.get("question"):
            lignes.append(b["question"])
    lignes.append(f"Source : {s['origine']['source_nom']}")
    # Le lecteur de flux interprète la description comme du HTML : chaque texte est échappé, rien n'est actif.
    return "<br>".join(html.escape(x) for x in lignes)


def ecrire_flux(signaux: list[dict], aujourd_hui: str, dossier: Path) -> None:
    dossier.mkdir(parents=True, exist_ok=True)
    limite = (dt.date.fromisoformat(aujourd_hui) - dt.timedelta(days=JOURS)).isoformat()
    for nature, (fichier, titre, sous_titre) in ONGLETS.items():
        retenus = sorted((s for s in signaux if s.get("nature", "innovation") == nature and s["date_detection"] > limite),
                         key=lambda s: (-valeur(s), s["id"]))[:MAX]
        items = []
        for s in retenus:
            jour = dt.datetime.fromisoformat(s["date_detection"]).replace(hour=7, tzinfo=dt.timezone.utc)
            lien = f"{SITE}#signal-{s['id']}"
            items.append(
                "  <item>\n"
                f"   <title>{escape(s['titre_fr'])}</title>\n"
                f"   <link>{escape(lien)}</link>\n"
                f"   <guid isPermaLink=\"false\">sismo-{escape(s['id'])}</guid>\n"
                f"   <pubDate>{format_datetime(jour)}</pubDate>\n"
                f"   <description>{escape(description(s))}</description>\n"
                "  </item>\n")
        maintenant = dt.datetime.fromisoformat(aujourd_hui).replace(hour=7, tzinfo=dt.timezone.utc)
        (dossier / f"{fichier}.xml").write_text(
            '<?xml version="1.0" encoding="utf-8"?>\n<rss version="2.0">\n <channel>\n'
            f"  <title>Sismo · {titre}</title>\n  <link>{SITE}</link>\n"
            f"  <description>{escape(sous_titre)} Les {MAX} meilleurs signaux des {JOURS} derniers jours.</description>\n"
            f"  <language>fr</language>\n  <lastBuildDate>{format_datetime(maintenant)}</lastBuildDate>\n"
            + "".join(items) + " </channel>\n</rss>\n")
