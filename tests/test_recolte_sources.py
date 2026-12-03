"""Contrats des sources et historique quotidien. Aucun accès réseau."""
import datetime as dt
import json
import sys
from pathlib import Path
from urllib.parse import urljoin

import pytest

RACINE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RACINE / "scripts"))
import navigateur
from recolte import compter_jours_vides

SOURCES = {s["id"]: s for s in json.loads((RACINE / "config/sources.json").read_text())["sources"]}


@pytest.mark.parametrize("source_id,article,exclu", [
    ("oci", "/etudes/besoins-en-formations/", "/branches/textile/"),
    ("die-bonn", "/de/institut/presse/newsroom/kickoff-mcaded/", "/de/institut/organisation-und-abteilungen/"),
    ("fsc-ccf", "/research/ai-gap-sme/", "/focus-areas/"),
    ("avise", "/actualites/contrats-impact-social", "/actualites?sort=newest"),
    ("federation-entreprises-insertion", "/bilan-carbone-de-la-mesure-a-la-strategie-dentreprise/", "/category/ressources/actualites/"),
    ("alliance-villes-emploi", "/actualites/journees-nationales-2026", "/toutes-les-actualites"),
    ("fej", "/publication/agir-pour-une-orientation-non-sexuee/", "/publications/"),
    ("france-competences", "/fiche/les-travaux-de-prospective/", "/actualites/"),
    ("france-travail-etudes", "/statistiques-analyses/entreprises/metiers/etude.html?type=article",
     "/statistiques-analyses/entreprises/metiers/etude.html?type=article&page=2"),
    ("afpa", "/actualites/realite-virtuelle-pour-la-formation", "/a-la-une"),
    ("cheops", "/actualites/evenements/2026/preventica-2026-avec-cap-emploi.html", "/actualites/evenements/"),
])
def test_motifs_articles(source_id, article, exclu):
    source = SOURCES[source_id]
    domaine = navigateur.domaine_racine(source["url"])

    def retenu(chemin):
        return navigateur.lien_retenu(urljoin(source["url"], chemin), "Un titre précis", source, domaine)

    assert retenu(article)
    assert not retenu(exclu)
    assert not retenu("https://autre-organisation.asso.fr" + article)


@pytest.mark.parametrize("libelle", [
    "", "Lire la suite", "Read more", " Future   Skills Centre ", "Centre des Compétences futures",
    "Future Skills Centre • Centre des Compétences futures",
])
def test_ecarter_libelle_generique_ou_nom_du_site(libelle):
    source = SOURCES["fsc-ccf"]
    assert not navigateur.lien_retenu("https://fsc-ccf.ca/research/ai-gap-sme/", libelle, source, "fsc-ccf.ca")


def test_titre_de_la_page_ouverte():
    source = SOURCES["fsc-ccf"]
    article = {"titre": "Étude de terrain", "titre_document": "Rapport sur les PME", "site": "Future Skills Centre"}
    assert navigateur.titre_article(article, "", source) == "Étude de terrain"
    article["titre"] = "Future Skills Centre"
    assert navigateur.titre_article(article, "Read more", source) == "Rapport sur les PME"
    article["titre_document"] = "Future Skills Centre • Centre des Compétences futures"
    assert navigateur.titre_article(article, "", source) == ""
    assert navigateur.titre_article(article, "Compétences dans les PME", source) == "Compétences dans les PME"


def test_jours_vides():
    def passe(jour, etat, *entrees):
        journal = [dict(source="exemple", **e) for e in entrees]
        compter_jours_vides(journal, etat, dt.date(2026, 12, jour))
        return {"recolte": {"journal": journal}}, {j["jours_vides"] for j in journal}

    vide = {"statut": "vide", "n": 0}
    echec = {"statut": "echec"}
    ok = {"statut": "ok", "n": 1}
    ancien = {"date": "2026-12-01", "recolte": {"journal": [{"source": "exemple", "statut": "ok", "n": 0}]}}
    etat, compte = passe(2, ancien, echec, vide)
    assert compte == {2}
    etat, compte = passe(2, etat, echec)
    assert compte == {2}
    etat, compte = passe(2, etat, echec, ok)
    assert compte == {0}
    etat, compte = passe(2, etat, vide)
    assert compte == {0}
    etat, compte = passe(3, etat, echec, {"statut": "non_lu"})
    assert compte == {1}
    etat, compte = passe(4, etat, {"statut": "non_lu"})
    assert compte == {1}
    assert etat["recolte"]["journal"][0]["date_controle"] == "2026-12-03"
    etat, compte = passe(5, etat, vide)
    assert compte == {1}
    assert passe(6, etat, {"statut": "desactive"})[1] == {0}
    assert passe(1, {}, echec)[1] == {1}
