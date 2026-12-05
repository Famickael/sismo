"""Robustesse : fichiers illisibles, écritures interrompues, passe complète de la consolidation dans un dossier d'essai."""
import json
import re
import shutil
import sys

import pytest

from test_sismo import RACINE, SCHEMA, TAXO, brut, lecture
import consolider as c


def test_lire_json_absent_illisible_et_donnees_publiees(tmp_path):
    f = tmp_path / "x.json"
    assert c.lire_json(f, {"defaut": 1}) == {"defaut": 1}
    assert c.lire_json(f, {"defaut": 1}, tolerant=False) == {"defaut": 1}  # absent : premier lancement
    f.write_text("{tronqué")
    assert c.lire_json(f, []) == []  # fichier de travail : traité comme absent
    with pytest.raises(ValueError):  # donnée publiée : ne jamais repartir de zéro en silence
        c.lire_json(f, [], tolerant=False)


def test_ecrire_json_remplace_sans_laisser_de_fichier_provisoire(tmp_path):
    f = tmp_path / "sous" / "x.json"
    c.ecrire_json(f, {"a": "é"})
    c.ecrire_json(f, {"a": "è"})
    assert json.loads(f.read_text()) == {"a": "è"} and f.read_text().endswith("\n")
    assert [p.name for p in f.parent.iterdir()] == ["x.json"]
    with pytest.raises(TypeError):  # écriture impossible : l'ancien contenu reste, rien ne traîne
        c.ecrire_json(f, {"a": object()})
    assert json.loads(f.read_text()) == {"a": "è"} and [p.name for p in f.parent.iterdir()] == ["x.json"]


@pytest.mark.parametrize("contenu", ['[1, 2]', '"texte"', '{"lectures": "pas une liste"}', '{"lectures": {"a1": {}}}'])
def test_validation_fichier_de_lectures_mal_forme(tmp_path, contenu):
    f = tmp_path / "l.json"
    f.write_text(contenu)
    valides, modele, anomalies = c.valider_lectures(f, SCHEMA, {"a1"}, TAXO)
    assert valides == {} and modele == "" and len(anomalies) == 1


def test_validation_erreurs_de_lots_mal_formees(tmp_path):
    f = tmp_path / "l.json"
    f.write_text(json.dumps({"lectures": [lecture()], "erreurs": [{"lot": 1, "erreur": "x" * 500}, "texte", {"erreur": 3}]}))
    valides, _, anomalies = c.valider_lectures(f, SCHEMA, {"a1"}, TAXO)
    assert list(valides) == ["a1"]
    assert [a["anomalie"] for a in anomalies] == ["x" * 200, "3"]


def test_rattachement_cle_sans_mot_utile_et_cles_repetees():
    signaux = [{"id": "s1", "sujet_cle": "de la", "sujet_libelle": "Vide"},
               {"id": "s2", "sujet_cle": "AFEST en TPE", "sujet_libelle": "AFEST"},
               {"id": "s3", "sujet_cle": "afest tpe", "sujet_libelle": "AFEST bis"},
               {"id": "s4", "sujet_cle": "AFEST en TPE", "sujet_libelle": "AFEST"}]
    sujets = {}
    c.rattacher_sujets(signaux, sujets, "2026-12-03")
    assert [s["sujet_id"] for s in signaux] == ["s1", "afest-tpe", "afest-tpe", "afest-tpe"]
    assert sujets["afest-tpe"]["cles"] == ["AFEST en TPE", "afest tpe"] and sujets["s1"]["cles"] == ["de la"]


def test_recolte_des_sources_journal_et_repli_navigateur(monkeypatch):
    import recolte as r

    def source(i, mode="rss", **plus):
        return {"id": i, "nom": i, "zone": "france", "type": "institution", "mode": mode, "url": f"https://{i}.fr/flux"} | plus

    def element(s, titre):
        return r.element(s, titre, f"https://{s['id']}.fr/{titre}", "texte", "2026-12-01")

    def faux_rss(s):
        if s["id"].startswith("panne"):
            raise OSError("x" * 500)
        return [] if s["id"] == "muette" else [element(s, "AFEST en TPE"), element(s, "Recette de cuisine")]

    monkeypatch.setattr(r, "lire_rss", faux_rss)
    monkeypatch.setattr(r, "lire_hal", lambda s: [element(s, "Thèse")])
    monkeypatch.setattr(r, "lire_openalex", lambda s, depuis: [element(s, depuis)])
    sources = [source("ok"), source("presse", type="presse"), source("libre", type="presse", sans_filtre=True), source("muette"),
               source("panne"), source("panne-repli", page="https://panne-repli.fr/actualites"), source("nav", mode="navigateur"),
               source("hal", mode="hal"), source("alex", mode="openalex"), source("inconnu", mode="gopher"),
               source("eteinte", actif=False, raison="vérification anti-robot"), source("eteinte-sans-motif", actif=False)]
    elements, journal, navigateur = r.recolter_sources(sources, "2026-11-25", {k: re.compile(v) for k, v in
                                                       {"inclure": "AFEST", "exclure_seul": "^$", "inclure_fort": "^$"}.items()})
    par_source = {j["source"]: j for j in journal}
    assert [e["source_id"] for e in elements] == ["ok", "ok", "presse", "libre", "libre", "hal", "alex"]
    assert elements[-1]["titre"] == "2026-11-25"  # OpenAlex reçoit bien la date de début
    assert par_source["presse"] == {"source": "presse", "statut": "ok", "n": 1, "lus": 2}  # pré-filtre des flux généralistes
    assert par_source["muette"]["statut"] == "vide" and "exploitable" in par_source["muette"]["erreur"]
    assert par_source["panne"] == {"source": "panne", "statut": "echec", "erreur": "x" * 200}
    assert par_source["inconnu"]["erreur"] == "mode inconnu : gopher"
    assert par_source["eteinte"] == {"source": "eteinte", "statut": "desactive", "erreur": "vérification anti-robot"}
    assert par_source["eteinte-sans-motif"]["erreur"] == ""  # un motif oublié n'arrête plus la récolte
    assert "nav" not in par_source  # lue plus tard, par le navigateur cloisonné
    assert [(s["id"], s["mode"], s["url"]) for s in navigateur] == [
        ("panne-repli", "navigateur", "https://panne-repli.fr/actualites"), ("nav", "navigateur", "https://nav.fr/flux")]


def test_recolte_etat_precedent_absent_ou_illisible(tmp_path, monkeypatch):
    import recolte as r
    monkeypatch.setattr(r, "RACINE", tmp_path)
    assert r.charger_etat() == {}
    (tmp_path / "docs" / "data").mkdir(parents=True)
    for contenu in ("{tronqué", "[1]"):
        (tmp_path / "docs" / "data" / "etat.json").write_text(contenu)
        assert r.charger_etat() == {}
    (tmp_path / "docs" / "data" / "etat.json").write_text('{"date": "2026-12-04"}')
    assert r.charger_etat() == {"date": "2026-12-04"}


def test_premices_seuil_d_importance_et_decompte_des_origines():
    import datetime as dt
    import premices as pm
    def s(i, imp, domaine, nature="innovation", verdict="amelioration"):
        return {"id": i, "sujet_id": "sujet", "importance": imp, "nature": nature, "verdict": verdict, "date_detection": "2026-12-01",
                "origine": {"domaine_editorial": domaine, "date_pub": ""}}
    jour = dt.date(2026, 12, 5)
    assert pm.candidats([s("a", 54, "a.fr"), s("b", 90, "b.fr", verdict="deja_connu"), s("c", 90, "c.fr", nature="contexte")], {}, {}, jour) == {}
    c1 = pm.candidats([s("a", 55, "a.fr"), s("b", 90, "a.fr", verdict="deja_connu"), s("c", 20, "c.fr", nature="contexte")], {}, {}, jour)
    assert (c1["sujet"]["n"], c1["sujet"]["origines"], [x["id"] for x in c1["sujet"]["signaux"]]) == (3, 2, ["b", "a", "c"])
    assert pm.candidats([s("a", 55, "a.fr")], {}, {"sujet": {"statut": "etabli"}}, jour) == {}


def test_lecture_claude_sortie_hors_format_et_cloisonnement(tmp_path, monkeypatch):
    import types
    import lire
    appels = []

    def faux_run(commande, **kw):
        appels.append((commande, kw))
        return types.SimpleNamespace(stdout=sorties.pop(0), stderr="trace", returncode=1)

    monkeypatch.setattr(lire.subprocess, "run", faux_run)
    monkeypatch.setenv("CLAUDE_CODE_OAUTH_TOKEN", "jeton-fictif")
    monkeypatch.setenv("SECRET_DU_POSTE", "ne-doit-pas-passer")
    # Message de quota en clair, JSON qui n'est pas un objet, sortie vide, erreur déclarée : jamais d'exception obscure.
    sorties = ["You've hit your usage limit · resets 3am", "[1, 2]", "", json.dumps({"is_error": True, "subtype": "error_max_turns", "result": "trop long"})]
    with pytest.raises(RuntimeError, match="sortie illisible") as exc:
        lire.lire_claude("texte", "{}", tmp_path)
    assert lire.LIMITE.search(str(exc.value))  # reconnu comme crédits épuisés : l'attente de nuit peut s'appliquer
    with pytest.raises(RuntimeError, match="sortie illisible"):
        lire.lire_claude("texte", "{}", tmp_path)
    with pytest.raises(RuntimeError, match="Claude : None trace"):
        lire.lire_claude("texte", "{}", tmp_path)
    with pytest.raises(RuntimeError, match="error_max_turns trop long"):
        lire.lire_claude("texte", "{}", tmp_path)
    sorties.append(json.dumps({"structured_output": {"lectures": []}, "modelUsage": {"modele-fictif": {}}}))
    assert lire.lire_claude("texte", "{}", tmp_path) == ({"lectures": []}, "modele-fictif")
    # Cloisonnement : aucun outil, aucun serveur MCP, aucun réglage, environnement vidé, dossier personnel dédié.
    commande, kw = appels[-1]
    assert commande[commande.index("--tools") + 1] == "" and commande[commande.index("--setting-sources") + 1] == ""
    assert "--strict-mcp-config" in commande and commande[commande.index("--mcp-config") + 1] == '{"mcpServers":{}}'
    assert set(kw["env"]) == {"HOME", "PATH", "LANG", "TZ", "CLAUDE_CODE_OAUTH_TOKEN"} and kw["env"]["HOME"] == str(tmp_path / "home")
    assert kw["cwd"] == tmp_path and kw["input"] == "texte"


@pytest.fixture
def depot(tmp_path, monkeypatch):
    """Copie minimale du dépôt : la consolidation n'écrit jamais dans les vraies données."""
    for chemin in ("config/taxonomie.json", "config/schema_lecture.json", "prompts/lecture.md"):
        (tmp_path / chemin).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(RACINE / chemin, tmp_path / chemin)
    # La récolte n'est acceptée que pour des sources connues : nom et type viennent de cette liste.
    (tmp_path / "config" / "sources.json").write_text(json.dumps({"sources": [
        {"id": "exemple", "nom": "Exemple", "zone": "france", "langue": "fr", "type": "institution", "mode": "rss", "url": "https://www.exemple.fr/flux"}]}))
    monkeypatch.setattr(c, "RACINE", tmp_path)
    monkeypatch.setattr(c, "DONNEES", tmp_path / "docs" / "data")
    monkeypatch.setattr(c, "TRAVAIL", tmp_path / "travail")
    return tmp_path


def passe(depot, monkeypatch, date, elements, l1, l2=None):
    bloc = {"nouveaute": "N", "valeur": "V", "mise_en_oeuvre": "M", "degre": "incremental", "maturite": "experimentation",
            "type": "methode", "chez_nous": "", "question": ""}
    (depot / "travail").mkdir(exist_ok=True)
    (depot / "travail" / "recolte.json").write_text(json.dumps({"elements": elements, "journal": [{"source": "exemple", "statut": "ok", "n": len(elements)}]}))
    for nom, lectures in (("lecture1.json", l1), ("lecture2.json", l2)):
        fichier = depot / "travail" / nom
        fichier.unlink(missing_ok=True)
        if lectures is not None:
            fichier.write_text(json.dumps({"modele": "fictif", "lectures": [x | {"innovation": bloc if x["nature"] == "innovation" else None} for x in lectures]}))
    monkeypatch.setattr(sys, "argv", ["consolider", "--date", date])
    assert c.principal() == 0
    return json.loads((depot / "docs" / "data" / "signaux.json").read_text())


def test_passe_complete_puis_retrait_et_archives(depot, monkeypatch):
    elements = [brut("a1"), brut("b2", url="https://autre.org/x"), brut("c3", url="https://exemple.fr/non-lu"), brut("d4", url="https://exemple.fr/hors")]
    publie = passe(depot, monkeypatch, "2026-09-01", elements,
                   [lecture("a1"), lecture("b2", nature="connaissance", verdict="sans_objet"), lecture("d4", pertinent=False)], [lecture("a1", imp=5)])
    donnees = depot / "docs" / "data"
    assert [s["id"] for s in publie["signaux"]] == ["a1", "b2"]
    a1 = publie["signaux"][0]
    assert a1["nb_lectures"] == 2 and a1["trace"]["modeles"] == {"l1": "fictif", "l2": "fictif"} and a1["innovation"]["chez_nous"] == ""
    assert a1["sujet_id"] == "afest-tpe" and a1["echo"] == 2 and c.verifier_coherence(a1) == []
    etat = json.loads((donnees / "etat.json").read_text())
    assert (etat["nouveaux"], etat["ecartes"], etat["total_affiches"], etat["premier_jour"]) == (2, 1, 2, "2026-09-01")
    assert set(json.loads((donnees / "vus.json").read_text())["ids"]) == {"a1", "b2", "d4"}  # c3, non lu, sera reproposé
    assert {p.name for p in (depot / "docs" / "flux").iterdir()} == {"innovations.xml", "connaissances.xml", "contexte.xml"}
    assert not list(donnees.rglob("*.tmp"))

    # Plus de 90 jours après : a1 et b2 sortent de l'affichage, leur version finale reste dans l'archive du mois de détection.
    publie = passe(depot, monkeypatch, "2026-12-05", [brut("e5", url="https://exemple.fr/neuf")], [lecture("e5")])
    assert [s["id"] for s in publie["signaux"]] == ["e5"]
    archive = json.loads((donnees / "archives" / "2026-09.json").read_text())["signaux"]
    assert [s["id"] for s in archive] == ["a1", "b2"] and all(s["historique"][-1]["evenement"] == "retrait" for s in archive)
    assert [s["id"] for s in json.loads((donnees / "archives" / "2026-12.json").read_text())["signaux"]] == ["e5"]
    assert json.loads((donnees / "etat.json").read_text())["premier_jour"] == "2026-09-01"


def test_donnees_publiees_illisibles_la_passe_s_arrete_sans_rien_ecraser(depot, monkeypatch):
    passe(depot, monkeypatch, "2026-12-04", [brut("a1")], [lecture("a1")])
    publie = depot / "docs" / "data" / "signaux.json"
    publie.write_text('{"signaux": [')  # fichier tronqué
    with pytest.raises(ValueError):
        passe(depot, monkeypatch, "2026-12-05", [brut("b2", url="https://exemple.fr/b")], [lecture("b2")])
    assert publie.read_text() == '{"signaux": ['
    assert "b2" not in json.loads((depot / "docs" / "data" / "vus.json").read_text())["ids"]
