"""Consolidation des deux lectures et publication des données de Sismo. Aucune IA ici.

Entrées : travail/recolte.json, travail/lecture1.json (Claude), travail/lecture2.json (Codex, facultatif),
données publiées précédentes (docs/data/).
Sorties : docs/data/signaux.json, docs/data/axes.json (le lundi, ou s'il n'existe pas), docs/data/etat.json,
docs/data/vus.json, docs/data/archives/AAAA-MM.json.

Le script ne fait confiance à aucune lecture : chaque réponse est revalidée (format, listes fermées,
bornes, longueurs) ; les liens viennent toujours de la récolte, jamais d'une lecture.
Il ne fait pas davantage confiance à la récolte, écrite par la machine qui lit le web : identifiants, adresses,
dates et langues sont revalidés, le nom et le type de la source viennent de config/sources.json, et le journal
publié est réduit à des champs connus.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import sys
import unicodedata
import urllib.parse
from pathlib import Path

import jsonschema

sys.path.insert(0, str(Path(__file__).parent))
import axes as module_axes  # noqa: E402
import flux as module_flux  # noqa: E402
from domaines import domaine_racine  # noqa: E402

RACINE = Path(__file__).resolve().parent.parent
DONNEES = RACINE / "docs" / "data"
TRAVAIL = RACINE / "travail"
FENETRE_AFFICHAGE = 90
FENETRE_ECHO = 30
ECART_DIVERGENCE = 15
POIDS_IMPORTANCE = {"ampleur": 15, "profondeur": 30, "nouveaute": 20, "proximite": 15, "transferabilite": 20}
POIDS_FIABILITE = {"provenance": 20, "methode": 50, "transparence": 30}
PRUDENCE = ["effet_annonce", "deja_connu", "amelioration", "rupture"]
# Nature : en cas de désaccord, une innovation vue par une seule lecture est gardée (« nature discutée », la
# divergence reste signalée et les garde-fous s'appliquent) ; entre connaissance et contexte, la plus prudente l'emporte.
PRUDENCE_NATURE = ["connaissance", "contexte", "innovation"]
PRUDENCE_DEGRE = ["essaimage", "incremental", "radical"]
NOUVEAUTE_MIN_INNOVATION = 2  # sur 5 : en dessous, ce n'est pas nouveau, donc pas une innovation
LONGUEURS = {"titre_fr": 160, "resume_fr": 900, "affirmation": 400, "raison_pertinence": 300, "verdict_raison": 400,
             "pays": 60, "sujet_cle": 80, "sujet_libelle": 80}
MOTS_VIDES = {"de", "la", "le", "les", "des", "du", "et", "en", "pour", "a", "au", "aux", "un", "une", "the", "of", "and", "in", "for", "on"}


def lire_json(chemin: Path, defaut, tolerant: bool = True):
    """Fichier absent : `defaut`. Fichier illisible : `defaut` si `tolerant` (fichiers de travail, revalidés ensuite).
    Pour les données publiées (`tolerant=False`), l'erreur remonte : repartir d'un défaut vide les effacerait."""
    try:
        return json.loads(chemin.read_text())
    except FileNotFoundError:
        return defaut
    except ValueError:  # JSON ou encodage illisible
        if tolerant:
            return defaut
        raise


def ecrire_json(chemin: Path, donnees) -> None:
    """Écrit à côté puis remplace : une passe interrompue ne laisse pas de fichier tronqué."""
    chemin.parent.mkdir(parents=True, exist_ok=True)
    provisoire = chemin.with_name(chemin.name + ".tmp")
    try:
        provisoire.write_text(json.dumps(donnees, ensure_ascii=False, indent=1) + "\n")
        provisoire.replace(chemin)
    finally:
        provisoire.unlink(missing_ok=True)


def propre(texte: str, limite: int) -> str:
    texte = re.sub(r"[\u0000-\u001f​-‏ -‮⁠-⁯﻿<>]", " ", str(texte))
    return re.sub(r"\s+", " ", texte).strip()[:limite]


def score(notes: dict, poids: dict) -> int:
    return round(sum(max(0, min(5, int(notes.get(k, 0)))) / 5 * p for k, p in poids.items()))


def domaine_editorial(url: str) -> str:
    """Origine indépendante pour l'écho : le domaine du site, suffixes à deux niveaux compris (« org.uk », « on.ca »,
    « asso.fr »…), même règle que les domaines autorisés du navigateur."""
    return domaine_racine(url)


STATUTS_JOURNAL = ("ok", "vide", "echec", "desactive", "non_lu")
JOURNAL_MAX = 400


def date_valide(valeur) -> str:
    """La date AAAA-MM-JJ si elle existe au calendrier, sinon chaîne vide."""
    if isinstance(valeur, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", valeur):
        try:
            return dt.date.fromisoformat(valeur).isoformat()
        except ValueError:
            pass
    return ""


def adresse_web(url) -> bool:
    """Adresse http(s) bien formée, sans espace ni caractère actif, de longueur raisonnable."""
    if not isinstance(url, str) or not 0 < len(url) <= 2000 or re.search(r"[\s<>\"'`\\\x00-\x1f\x7f]", url):
        return False
    try:
        p = urllib.parse.urlsplit(url)
    except ValueError:
        return False
    return p.scheme in ("http", "https") and bool(p.hostname)


def entier(valeur, maximum: int = 100_000) -> int | None:
    return valeur if isinstance(valeur, int) and not isinstance(valeur, bool) and 0 <= valeur <= maximum else None


def valider_recolte(recolte, sources: dict[str, dict]) -> tuple[dict[str, dict], list[dict], bool, int]:
    """Relit travail/recolte.json sans rien croire sur parole. Rend (éléments par identifiant, journal, navigateur
    utilisé, nombre d'éléments rejetés). Un élément est rejeté si son identifiant ou son adresse est mal formé ou
    si sa source n'est pas dans config/sources.json ; le nom et le type de la source sont repris de la configuration."""
    if not isinstance(recolte, dict):
        return {}, [], False, 0
    bruts, rejetes = {}, 0
    elements = recolte.get("elements")
    for e in elements if isinstance(elements, list) else []:
        source = sources.get(e.get("source_id")) if isinstance(e, dict) and isinstance(e.get("source_id"), str) else None
        if (source is None or not isinstance(e.get("id"), str) or not re.fullmatch(r"[a-z0-9]{1,40}", e["id"]) or e["id"] in bruts
                or not adresse_web(e.get("url")) or not isinstance(e.get("titre"), str) or not propre(e["titre"], 300)):
            rejetes += 1
            continue
        langue = e.get("langue") if isinstance(e.get("langue"), str) else ""
        if not re.fullmatch(r"[A-Za-z]{2,5}(?:-[A-Za-z0-9]{2,8})?", langue):
            langue = source.get("langue", "") if isinstance(source.get("langue", ""), str) else ""
        bruts[e["id"]] = {
            "id": e["id"], "titre": e["titre"], "url": e["url"], "source_id": e["source_id"],
            "source_nom": propre(source.get("nom", e["source_id"]), 120), "type_source": propre(source.get("type", ""), 40),
            "langue": langue.lower(), "date_pub": date_valide(e.get("date_pub")),
            "auteurs": e["auteurs"] if isinstance(e.get("auteurs"), str) else "",
        }
    journal = []
    lignes = recolte.get("journal")
    for j in (lignes if isinstance(lignes, list) else [])[:JOURNAL_MAX]:
        if (not isinstance(j, dict) or not isinstance(j.get("source"), str) or j["source"] not in sources
                or not isinstance(j.get("statut"), str) or j["statut"] not in STATUTS_JOURNAL):
            continue
        ligne = {"source": j["source"], "statut": j["statut"]}
        for cle in ("n", "lus", "jours_vides"):
            if cle in j and entier(j[cle]) is not None:
                ligne[cle] = j[cle]
        if "erreur" in j:
            ligne["erreur"] = propre(j["erreur"], 200)
        if j.get("via") == "navigateur":
            ligne["via"] = "navigateur"
        if "date_controle" in j:
            ligne["date_controle"] = date_valide(j["date_controle"]) or None
        journal.append(ligne)
    return bruts, journal, recolte.get("navigateur") is True, rejetes


def jetons(cle: str) -> set[str]:
    cle = unicodedata.normalize("NFKD", cle.lower()).encode("ascii", "ignore").decode()
    return {m for m in re.split(r"[^a-z0-9]+", cle) if m and m not in MOTS_VIDES}


def valider_lectures(fichier: Path, schema_item: dict, ids_recolte: set[str], taxo: dict) -> tuple[dict, str, list]:
    """Rend {id: lecture valide}, le modèle déclaré et les anomalies."""
    brut = lire_json(fichier, {})
    if not isinstance(brut, dict) or not isinstance(brut.get("lectures", []), list):
        return {}, "", [{"anomalie": "fichier de lectures illisible : objet avec une liste « lectures » attendu"}]
    valides, anomalies = {}, []
    for lec in brut.get("lectures", []):
        try:
            jsonschema.validate(lec, schema_item)
        except jsonschema.ValidationError as exc:
            identifiant = lec.get("id", "?") if isinstance(lec, dict) else "?"
            anomalies.append({"id": str(identifiant)[:20], "anomalie": f"format : {exc.message[:120]}"})
            continue
        if lec["id"] not in ids_recolte:
            anomalies.append({"id": lec["id"][:20], "anomalie": "identifiant absent de la récolte"})
            continue
        for k, n in LONGUEURS.items():
            lec[k] = propre(lec[k], n)
        for mesure in ("importance", "fiabilite"):
            lec[mesure]["raison"] = propre(lec[mesure]["raison"], 400)
        for dim in ("champ", "domaine", "objet"):
            lec[dim] = [v for v in dict.fromkeys(lec[dim]) if v in taxo[dim]][:3]
        valides[lec["id"]] = lec
    erreurs = brut.get("erreurs", [])
    anomalies += [{"anomalie": str(e.get("erreur", ""))[:200]} for e in (erreurs if isinstance(erreurs, list) else []) if isinstance(e, dict)]
    return valides, propre(brut.get("modele", ""), 80), anomalies


TEXTES_INNOVATION = ("nouveaute", "valeur", "mise_en_oeuvre", "chez_nous", "question")


def nettoyer_innovation(bloc: dict) -> dict:
    bloc = {"chez_nous": "", "question": ""} | bloc
    return bloc | {k: propre(bloc[k], 200) for k in TEXTES_INNOVATION}


def ecart_innovation(nouveaute: float, verdict: str) -> tuple[str, str] | None:
    """Garde-fous d'entrée dans l'onglet Innovations : rend (nouvelle nature, motif) ou None."""
    if nouveaute < NOUVEAUTE_MIN_INNOVATION:
        return "connaissance", f"nouveauté {nouveaute:.1f}/5 : pratique déjà courante"
    if verdict == "deja_connu":
        return "connaissance", "déjà connu"
    if verdict == "effet_annonce":
        return "contexte", "effet d'annonce, sans changement concret"
    return None


def verifier_coherence(s: dict) -> list[str]:
    """Contrôles de cohérence d'un signal publié (utilisés par les tests et la requalification)."""
    pbs = []
    if s.get("nature") == "innovation":
        if not s.get("innovation"):
            pbs.append("innovation sans bloc")
        if s.get("verdict") == "sans_objet":
            pbs.append("innovation avec verdict sans objet")
    else:
        if s.get("innovation"):
            pbs.append("bloc innovation hors innovation")
        if s.get("verdict") != "sans_objet":
            pbs.append("verdict tranché hors innovation")
        if s.get("pepite"):
            pbs.append("pépite hors innovation")
    return pbs


def fusionner(brut: dict, l1: dict | None, l2: dict | None, aujourd_hui: str) -> dict | None:
    """Fusionne les lectures d'un signal (règles : CLAUDE.md, « Double lecture »). Rend None si le signal est écarté."""
    recues = {cle: x for cle, x in (("l1", l1), ("l2", l2)) if x}
    if not recues or any(x["injection_suspectee"] for x in recues.values()):
        return None
    # Une lecture qui juge le signal hors périmètre note tout à 0 : elle ne compte pas dans les notes,
    # sinon la moyenne et le minimum de fiabilité seraient faussés. Seules les lectures « utiles » décident.
    utiles = {cle: x for cle, x in recues.items() if x["pertinent"]}
    if not utiles:
        return None
    lectures = list(utiles.values())
    base = lectures[0]
    divergences = []
    if len(utiles) != len(recues):
        divergences.append("pertinence")

    imp = {cle: score(x["importance"], POIDS_IMPORTANCE) for cle, x in recues.items()}
    fia = {cle: score(x["fiabilite"], POIDS_FIABILITE) for cle, x in recues.items()}
    imp_u = [imp[cle] for cle in utiles]
    fia_u = [fia[cle] for cle in utiles]
    importance = round(sum(imp_u) / len(imp_u))
    fiabilite = round(sum(fia_u) / len(fia_u))
    if len(imp_u) == 2 and abs(imp_u[0] - imp_u[1]) > ECART_DIVERGENCE:
        divergences.append("importance")
    if len(fia_u) == 2 and abs(fia_u[0] - fia_u[1]) > ECART_DIVERGENCE:
        divergences.append("fiabilite")
        fiabilite = min(fia_u)
    nouveaute = sum(int(x["importance"].get("nouveaute", 0)) for x in lectures) / len(lectures)
    natures = {x.get("nature", "innovation") for x in lectures}
    # Décision du propriétaire (10 décembre 2026) : la règle de prudence écartait la moitié des innovations repérées.
    nature = "innovation" if "innovation" in natures else min(natures, key=PRUDENCE_NATURE.index)
    if len(natures) > 1:
        divergences.append("nature")
    innovation = None
    blocs = [x["innovation"] for x in lectures if x.get("innovation")]
    if nature == "innovation" and blocs:
        innovation = nettoyer_innovation(blocs[0])
        if len(blocs) == 2:  # un texte vide dans la première lecture est repris de la seconde
            secours = nettoyer_innovation(blocs[1])
            for champ in TEXTES_INNOVATION:
                innovation[champ] = innovation[champ] or secours[champ]
        for champ in ("maturite", "degre"):
            if len({b[champ] for b in blocs}) > 1:
                divergences.append(champ)
        prudence = ("idee", "experimentation", "deploye")
        innovation["maturite"] = min((b["maturite"] for b in blocs), key=prudence.index)
        degres = [b["degre"] for b in blocs] + (["incremental"] if len(blocs) != len(lectures) else [])
        innovation["degre"] = min(degres, key=PRUDENCE_DEGRE.index)
    # Le verdict d'innovation ne vaut que pour une innovation : sinon il est « sans objet ».
    verdicts = {cle: x["verdict"] for cle, x in utiles.items() if x.get("nature", "innovation") == "innovation"}
    if nature != "innovation":
        verdict = "sans_objet"
    else:
        # « À instruire » signifie « impossible de trancher » : si une lecture tranche, son verdict est retenu ;
        # si les deux tranchent différemment, le plus prudent l'emporte. La divergence reste signalée.
        tranches = [v for v in verdicts.values() if v in PRUDENCE]
        verdict = min(tranches, key=PRUDENCE.index) if tranches else "a_instruire"
        if len(set(verdicts.values())) > 1:
            divergences.append("verdict")
    ecart = ecart_innovation(nouveaute, verdict) if nature == "innovation" else None
    if ecart:
        nature, innovation, verdict = ecart[0], None, "sans_objet"
    methode = min(x["fiabilite"]["methode"] for x in lectures)

    def dims(nom):
        return list(dict.fromkeys(v for x in lectures for v in x[nom]))[:3]

    champs = dims("champ") or ["formation_adultes"]
    return {
        "id": brut["id"],
        "titre_fr": base["titre_fr"] or propre(brut["titre"], 160),
        "resume_fr": base["resume_fr"],
        "affirmation": base["affirmation"],
        "nature": nature,
        "innovation": innovation,
        "verdict": verdict,
        "verdict_raison": next((x["verdict_raison"] for x in lectures if x.get("nature", "innovation") == nature and (x["verdict"] == verdict or nature != "innovation")),
                               lectures[0]["verdict_raison"]),
        "importance": importance,
        "fiabilite": fiabilite,
        "methode": methode,
        "lectures": {
            cle: {
                "pertinent": x["pertinent"], "raison_pertinence": x["raison_pertinence"],
                "importance": imp[cle], "fiabilite": fia[cle], "nature": x.get("nature", "innovation"), "verdict": x["verdict"],
                "verdict_raison": x["verdict_raison"],
                "notes_importance": {k: x["importance"][k] for k in POIDS_IMPORTANCE},
                "raison_importance": x["importance"]["raison"],
                "notes_fiabilite": {k: x["fiabilite"][k] for k in POIDS_FIABILITE},
                "raison_fiabilite": x["fiabilite"]["raison"],
            } for cle, x in recues.items()
        },
        "nouveaute": round(nouveaute, 1),
        "nb_lectures": len(recues),
        "divergences": divergences,
        "champ": champs, "champ_principal": champs[0], "domaine": dims("domaine"), "objet": dims("objet"),
        "zone": base["zone"], "pays": base["pays"],
        "sujet_cle": base["sujet_cle"] or brut["id"], "sujet_libelle": base["sujet_libelle"] or base["titre_fr"][:60],
        "origine": {
            "titre": propre(brut["titre"], 300), "url": brut["url"], "source_nom": brut["source_nom"],
            "source_id": brut["source_id"], "type_source": brut["type_source"], "langue": brut["langue"],
            "date_pub": brut["date_pub"], "auteurs": propre(brut.get("auteurs", ""), 200),
            "domaine_editorial": domaine_editorial(brut["url"]),
        },
        "date_detection": aujourd_hui,
        "historique": [{"date": aujourd_hui, "evenement": "detection",
                        "detail": f"Lu par {len(lectures)} lecture(s) : nature {nature}, importance {importance}, fiabilité {fiabilite}, verdict {verdict}"
                                  + (f" ; divergences : {', '.join(divergences)}" if divergences else "")
                                  + (f" ; écarté des innovations ({ecart[1]})" if ecart else "")}],
    }


def rattacher_sujets(signaux: list[dict], sujets: dict, aujourd_hui: str) -> None:
    """Rapproche chaque nouveau signal d'un sujet existant (mots communs) ou crée un sujet."""
    connus: dict[str, set[str]] = {}  # jetons de chaque clé, calculés une seule fois pour tous les signaux

    def jetons_de(cle: str) -> set[str]:
        if cle not in connus:
            connus[cle] = jetons(cle)
        return connus[cle]

    for s in signaux:
        if s.get("sujet_id"):
            continue
        j = jetons_de(s["sujet_cle"])
        meilleur, proximite = None, 0.0
        for sid, suj in (sujets.items() if j else ()):
            for cle in suj["cles"]:
                jc = jetons_de(cle)
                if jc:
                    p = len(j & jc) / len(j | jc)
                    if p > proximite:
                        meilleur, proximite = sid, p
        if meilleur and proximite >= 0.5:
            sid = meilleur
            if s["sujet_cle"] not in sujets[sid]["cles"]:
                sujets[sid]["cles"].append(s["sujet_cle"])
        else:
            sid = "-".join(sorted(j))[:60] or s["id"]
            while sid in sujets and sujets[sid]["libelle"] != s["sujet_libelle"]:
                sid += "-b"
            sujets.setdefault(sid, {"libelle": s["sujet_libelle"], "cles": [s["sujet_cle"]], "cree_le": aujourd_hui})
        s["sujet_id"] = sid


def calculer_echo(signaux: list[dict], sujets: dict, aujourd_hui: str, premier_jour: str) -> None:
    jour = dt.date.fromisoformat(aujourd_hui)
    limite = (jour - dt.timedelta(days=FENETRE_ECHO)).isoformat()
    origines: dict[str, set] = {}
    for s in signaux:
        if module_axes.date_signal(s) >= limite:
            origines.setdefault(s["sujet_id"], set()).add(s["origine"]["domaine_editorial"])
    provisoire = (jour - dt.date.fromisoformat(premier_jour)).days < FENETRE_ECHO
    for s in signaux:
        echo = len(origines.get(s["sujet_id"], set())) or 1
        pepite = (s.get("nature", "innovation") == "innovation"
                  and s["importance"] >= 70 and s["fiabilite"] >= 70 and s["methode"] >= 3
                  and s["verdict"] in ("rupture", "amelioration") and echo <= 2)
        if "echo" in s and (echo != s["echo"] or pepite != s["pepite"]):
            morceaux = []
            if echo != s["echo"]:
                morceaux.append(f"écho {s['echo']} → {echo}")
            if pepite != s["pepite"]:
                morceaux.append("devient une pépite" if pepite else "n'est plus une pépite")
            s["historique"].append({"date": aujourd_hui, "evenement": "recalcul", "detail": " ; ".join(morceaux)})
        s["echo"], s["pepite"], s["echo_provisoire"] = echo, pepite, provisoire
    for sid, suj in sujets.items():
        suj["origines_30j"] = sorted(origines.get(sid, set()))


def archiver(signaux: list[dict]) -> None:
    """Archives mensuelles (mois de détection) : chaque signal y figure dans sa dernière version connue,
    requalifications et retraits compris. Un signal déjà archivé et absent d'ici reste tel quel."""
    par_mois: dict[str, list[dict]] = {}
    for s in signaux:
        par_mois.setdefault(s["date_detection"][:7], []).append(s)
    for mois, liste in par_mois.items():
        archive = DONNEES / "archives" / f"{mois}.json"
        deja = lire_json(archive, {"signaux": []}, tolerant=False)
        a_jour = {s["id"]: s for s in liste}
        ids = {s["id"] for s in deja["signaux"]}
        deja["signaux"] = [a_jour.get(s["id"], s) for s in deja["signaux"]] + [s for s in liste if s["id"] not in ids]
        ecrire_json(archive, deja)


def jour_valide(valeur: str) -> str:
    """Option --date : une vraie date AAAA-MM-JJ (elle sert de nom de fichier d'archive et de borne de calcul)."""
    if not date_valide(valeur):
        raise argparse.ArgumentTypeError("date attendue au format AAAA-MM-JJ")
    return valeur


def principal() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", default=dt.date.today().isoformat(), type=jour_valide)
    ap.add_argument("--reviser-axes", action="store_true", help="forcer la révision des axes")
    args = ap.parse_args()
    aujourd_hui = args.date

    taxo = lire_json(RACINE / "config" / "taxonomie.json", {}, tolerant=False)
    schema_item = lire_json(RACINE / "config" / "schema_lecture.json", {}, tolerant=False)["properties"]["lectures"]["items"]
    sources = {s["id"]: s for s in lire_json(RACINE / "config" / "sources.json", {"sources": []}, tolerant=False)["sources"]}
    bruts, journal, navigateur, rejetes = valider_recolte(lire_json(TRAVAIL / "recolte.json", {}), sources)
    l1, modele1, anomalies1 = valider_lectures(TRAVAIL / "lecture1.json", schema_item, set(bruts), taxo)
    l2, modele2, anomalies2 = valider_lectures(TRAVAIL / "lecture2.json", schema_item, set(bruts), taxo)

    publie = lire_json(DONNEES / "signaux.json", {"signaux": [], "sujets": {}}, tolerant=False)
    etat = lire_json(DONNEES / "etat.json", {}, tolerant=False)
    vus = lire_json(DONNEES / "vus.json", {"ids": {}}, tolerant=False)
    premier_jour = etat.get("premier_jour", aujourd_hui)

    # Traçabilité : quelle consigne (consigne + schéma) et quels modèles ont produit les lectures du jour.
    consigne = hashlib.sha256((RACINE / "prompts" / "lecture.md").read_bytes()
                              + (RACINE / "config" / "schema_lecture.json").read_bytes()).hexdigest()[:12]
    nouveaux, ecartes, injections = [], 0, []
    for i, brut in bruts.items():
        if i not in l1 and i not in l2:
            continue  # non lu : il sera reproposé à la prochaine récolte
        vus["ids"][i] = aujourd_hui
        if any(x.get("injection_suspectee") for x in (l1.get(i), l2.get(i)) if x):
            injections.append({"source": brut["source_nom"], "url": brut["url"]})
        s = fusionner(brut, l1.get(i), l2.get(i), aujourd_hui)
        if s:
            s["trace"] = {"consigne": consigne, "modeles": {k: m for k, m, lus in (("l1", modele1, l1), ("l2", modele2, l2)) if i in lus}}
            nouveaux.append(s)
        else:
            ecartes += 1

    limite = (dt.date.fromisoformat(aujourd_hui) - dt.timedelta(days=FENETRE_AFFICHAGE)).isoformat()
    ids_nouveaux = {n["id"] for n in nouveaux}
    gardes = [s for s in publie["signaux"] if s["id"] not in ids_nouveaux]
    anciens = [s for s in gardes if s["date_detection"] >= limite]
    retires = [s for s in gardes if s["date_detection"] < limite]
    for s in retires:
        s["historique"].append({"date": aujourd_hui, "evenement": "retrait",
                                "detail": f"Sorti de l'affichage après {FENETRE_AFFICHAGE} jours ; version finale archivée."})
    signaux = anciens + nouveaux
    sujets = publie.get("sujets", {})
    rattacher_sujets(signaux, sujets, aujourd_hui)
    for s in signaux:  # règle des domaines revue le 6 décembre 2026 : appliquée aussi aux signaux déjà publiés
        s["origine"]["domaine_editorial"] = domaine_editorial(s["origine"]["url"])
    calculer_echo(signaux, sujets, aujourd_hui, premier_jour)

    jours = sorted(set(etat.get("jours_recolte", [])) | ({aujourd_hui} if bruts else set()))[-200:]
    axes = lire_json(DONNEES / "axes.json", {"axes": {}, "revise_le": None}, tolerant=False)
    if args.reviser_axes or dt.date.fromisoformat(aujourd_hui).weekday() == 0 or not axes.get("revise_le"):
        axes = module_axes.reviser(axes, signaux, sujets, aujourd_hui, jours)
    actifs = {a: v for a, v in axes["axes"].items() if v["statut"] in ("emergent", "etabli")}
    for s in signaux:
        s["axe"] = s["sujet_id"] if s["sujet_id"] in actifs else ""

    signaux.sort(key=lambda s: (-s["importance"], -s["fiabilite"], s["id"]))
    utilises = {s["sujet_id"] for s in signaux} | set(axes["axes"])
    sujets = {k: v for k, v in sujets.items() if k in utilises}
    ecrire_json(DONNEES / "signaux.json", {"date": aujourd_hui, "signaux": signaux, "sujets": sujets})
    ecrire_json(DONNEES / "axes.json", axes)
    ecrire_json(DONNEES / "taxonomie.json", taxo)
    module_flux.ecrire_flux(signaux, aujourd_hui, RACINE / "docs" / "flux")

    archiver(signaux + retires)

    limite_vus = (dt.date.fromisoformat(aujourd_hui) - dt.timedelta(days=180)).isoformat()
    vus["ids"] = {k: v for k, v in vus["ids"].items() if v >= limite_vus}
    ecrire_json(DONNEES / "vus.json", vus)

    ecrire_json(DONNEES / "etat.json", {
        "maj": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "date": aujourd_hui,
        "premier_jour": premier_jour,
        "jours_recolte": jours,
        "recolte": {"elements": len(bruts), "rejetes": rejetes, "navigateur": navigateur,
                    "sources_ok": sum(1 for j in journal if j["statut"] == "ok"), "sources": len(journal),
                    "journal": journal},
        "lectures": {
            "l1": {"lecteur": "Claude (Anthropic)", "modele": modele1, "lus": len(l1), "anomalies": anomalies1[:20]},
            "l2": {"lecteur": "Codex (OpenAI)", "modele": modele2, "lus": len(l2), "anomalies": anomalies2[:20]},
        },
        "nouveaux": len(nouveaux), "ecartes": ecartes, "injections_suspectees": injections[:20],
        "total_affiches": len(signaux),
    })
    if rejetes:
        print(f"Récolte : {rejetes} élément(s) rejeté(s) (identifiant, adresse ou source non conformes).")
    print(f"Consolidation : {len(nouveaux)} nouveaux signaux, {ecartes} écartés, {len(injections)} injection(s) suspectée(s), "
          f"{len(signaux)} affichés, {len(actifs)} axe(s) actif(s)")
    return 0


if __name__ == "__main__":
    sys.exit(principal())
