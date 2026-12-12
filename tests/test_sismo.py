"""Tests des scripts de Sismo : sans IA, sans réseau, sans secret."""
import copy
import json
import sys
from pathlib import Path

import jsonschema
import pytest

RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RACINE / "scripts"))

import axes  # noqa: E402
import consolider as c  # noqa: E402
import recolte as r  # noqa: E402
import synthese as sy  # noqa: E402
import propositions as pr  # noqa: E402

TAXO = json.loads((RACINE / "config" / "taxonomie.json").read_text())
SCHEMA = json.loads((RACINE / "config" / "schema_lecture.json").read_text())["properties"]["lectures"]["items"]


def brut(i="a1", url="https://www.exemple.fr/article", source="exemple"):
    return {"id": i, "source_id": source, "source_nom": "Exemple", "zone": "france", "langue": "fr", "type_source": "institution",
            "titre": "Titre original", "url": url, "date_pub": "2026-12-01", "auteurs": "", "texte": "Texte", "mode": "rss"}


def lecture(i="a1", imp=4, fia=4, verdict="amelioration", pertinent=True, injection=False, sujet="afest-tpe", nature="innovation"):
    return {"id": i, "pertinent": pertinent, "raison_pertinence": "ok", "injection_suspectee": injection,
            "titre_fr": "Titre", "resume_fr": "Résumé.", "affirmation": "Affirmation.",
            "champ": ["formation_adultes"], "domaine": ["sciences_education"], "objet": ["methode_dispositif"],
            "pays": "France", "zone": "france", "sujet_cle": sujet, "sujet_libelle": "AFEST en TPE",
            "importance": {k: imp for k in c.POIDS_IMPORTANCE} | {"raison": "r"},
            "fiabilite": {k: fia for k in c.POIDS_FIABILITE} | {"raison": "r"},
            "nature": nature, "verdict": verdict, "verdict_raison": "v"}


def test_poids_font_100():
    assert sum(c.POIDS_IMPORTANCE.values()) == 100
    assert sum(c.POIDS_FIABILITE.values()) == 100


def test_score():
    assert c.score({k: 5 for k in c.POIDS_IMPORTANCE}, c.POIDS_IMPORTANCE) == 100
    assert c.score({"provenance": 5, "methode": 0, "transparence": 5}, c.POIDS_FIABILITE) == 50
    assert c.score({"provenance": 9, "methode": -3, "transparence": 0}, c.POIDS_FIABILITE) == 20  # bornes


def test_lecture_exemple_conforme_au_schema():
    jsonschema.validate(lecture(), SCHEMA)


def test_schema_refuse_valeur_hors_liste_et_champ_en_trop():
    mauvaise = lecture() | {"verdict": "genial"}
    with pytest.raises(jsonschema.ValidationError):
        jsonschema.validate(mauvaise, SCHEMA)
    with pytest.raises(jsonschema.ValidationError):
        jsonschema.validate(lecture() | {"url": "https://malveillant.example"}, SCHEMA)


def test_fusion_moyenne_et_lien_de_la_recolte():
    l2 = lecture(imp=4, fia=4)
    l2["fiabilite"]["transparence"] = 3  # 80 contre 74 : écart sous le seuil, moyenne
    s = c.fusionner(brut(), lecture(imp=4, fia=4), l2, "2026-12-02")
    assert s["importance"] == 80 and s["fiabilite"] == 77 and s["divergences"] == []
    assert s["origine"]["url"] == "https://www.exemple.fr/article"
    assert s["origine"]["domaine_editorial"] == "exemple.fr"


def test_divergence_fiabilite_garde_la_plus_basse():
    s = c.fusionner(brut(), lecture(fia=5), lecture(fia=2), "2026-12-02")
    assert "fiabilite" in s["divergences"] and s["fiabilite"] == 40


def test_injection_ecarte_le_signal():
    assert c.fusionner(brut(), lecture(), lecture(injection=True), "2026-12-02") is None


def test_pertinence_discutee_et_non_pertinent():
    s = c.fusionner(brut(), lecture(), lecture(pertinent=False), "2026-12-02")
    assert "pertinence" in s["divergences"]
    assert c.fusionner(brut(), lecture(pertinent=False), lecture(pertinent=False), "2026-12-02") is None


def test_verdict_le_plus_prudent():
    s = c.fusionner(brut(), lecture(verdict="rupture"), lecture(verdict="amelioration"), "2026-12-02")
    assert s["verdict"] == "amelioration" and "verdict" in s["divergences"]
    s = c.fusionner(brut(), lecture(verdict="amelioration"), lecture(verdict="a_instruire"), "2026-12-02")
    assert s["verdict"] == "amelioration"
    s = c.fusionner(brut(), lecture(verdict="a_instruire"), lecture(verdict="a_instruire"), "2026-12-02")
    assert s["verdict"] == "a_instruire"
    # « Déjà connu » n'est pas une innovation : le signal passe en connaissance.
    s = c.fusionner(brut(), lecture(verdict="deja_connu"), lecture(verdict="a_instruire"), "2026-12-02")
    assert s["nature"] == "connaissance" and s["verdict"] == "sans_objet" and s["innovation"] is None


def test_nature_hors_innovation_rend_le_verdict_sans_objet():
    s = c.fusionner(brut(), lecture(nature="connaissance", verdict="sans_objet"), lecture(nature="connaissance", verdict="sans_objet"), "2026-12-02")
    assert s["nature"] == "connaissance" and s["verdict"] == "sans_objet" and "verdict" not in s["divergences"]
    # Désaccord : l'innovation vue par une seule lecture est gardée (nature discutée), avec le verdict de cette lecture.
    for autre in ("connaissance", "contexte"):
        s = c.fusionner(brut(), lecture(nature="innovation", verdict="rupture"), lecture(nature=autre, verdict="sans_objet"), "2026-12-02")
        assert s["nature"] == "innovation" and s["verdict"] == "rupture" and "nature" in s["divergences"]
        assert "verdict" not in s["divergences"]
    # Les garde-fous s'appliquent toujours : nouveauté moyenne trop faible, le signal reste une connaissance.
    s = c.fusionner(brut(), lecture(imp=2, nature="innovation"), lecture(imp=1, nature="contexte", verdict="sans_objet"), "2026-12-02")
    assert s["nature"] == "connaissance" and "nature" in s["divergences"]
    # Entre connaissance et contexte, la plus prudente l'emporte.
    s = c.fusionner(brut(), lecture(nature="contexte", verdict="sans_objet"), lecture(nature="connaissance", verdict="sans_objet"), "2026-12-02")
    assert s["nature"] == "connaissance" and "nature" in s["divergences"]
    # Deux innovations : règle habituelle du verdict.
    s = c.fusionner(brut(), lecture(verdict="rupture"), lecture(verdict="amelioration"), "2026-12-02")
    assert s["nature"] == "innovation" and s["verdict"] == "amelioration"


def test_schema_exige_la_nature():
    lec = lecture()
    del lec["nature"]
    with pytest.raises(jsonschema.ValidationError):
        jsonschema.validate(lec, SCHEMA)


def test_une_seule_lecture():
    s = c.fusionner(brut(), lecture(), None, "2026-12-02")
    assert s["nb_lectures"] == 1 and list(s["lectures"]) == ["l1"]


def test_validation_rejette_identifiant_inconnu(tmp_path):
    f = tmp_path / "l.json"
    f.write_text(json.dumps({"modele": "m", "lectures": [lecture("inconnu"), lecture("a1")]}))
    valides, _, anomalies = c.valider_lectures(f, SCHEMA, {"a1"}, TAXO)
    assert list(valides) == ["a1"] and anomalies


def test_validation_tronque_et_nettoie(tmp_path):
    longue = lecture() | {"titre_fr": "<script>x</script>" + "a" * 500}
    f = tmp_path / "l.json"
    f.write_text(json.dumps({"lectures": [longue]}))
    valides, _, _ = c.valider_lectures(f, SCHEMA, {"a1"}, TAXO)
    t = valides["a1"]["titre_fr"]
    assert len(t) <= 160 and "<" not in t and ">" not in t


def signal(i, sujet_cle, domaine_url, date="2026-12-02", imp=4, fia=4, verdict="amelioration"):
    s = c.fusionner(brut(i, url=f"https://{domaine_url}/{i}"), lecture(i, imp=imp, fia=fia, verdict=verdict, sujet=sujet_cle), None, date)
    return s


def test_rattachement_sujets_et_echo():
    sigs = [signal("1", "afest-tpe", "a.fr"), signal("2", "afest-en-tpe", "b.fr"), signal("3", "dette-cognitive-ia", "c.fr")]
    sujets = {}
    c.rattacher_sujets(sigs, sujets, "2026-12-02")
    assert sigs[0]["sujet_id"] == sigs[1]["sujet_id"] != sigs[2]["sujet_id"]
    c.calculer_echo(sigs, sujets, "2026-12-02", "2026-12-02")
    assert sigs[0]["echo"] == 2 and sigs[2]["echo"] == 1 and sigs[0]["echo_provisoire"]


def test_pepite():
    forts = [signal("1", "afest-tpe", "a.fr", imp=4, fia=4)]  # 80 / 80, méthode 4
    faibles = [signal("2", "autre-sujet", "b.fr", imp=4, fia=3)]  # fiabilité 60
    tous = forts + faibles
    sujets = {}
    c.rattacher_sujets(tous, sujets, "2026-12-02")
    c.calculer_echo(tous, sujets, "2026-12-02", "2026-11-01")
    assert forts[0]["pepite"] and not faibles[0]["pepite"]
    trop_repris = [signal(str(i), "afest-tpe", f"d{i}.fr") for i in range(3)]
    c.rattacher_sujets(trop_repris, {}, "2026-12-02")
    c.calculer_echo(trop_repris, {}, "2026-12-02", "2026-11-01")
    assert not trop_repris[0]["pepite"]


def test_axe_emergent_puis_etabli_et_vague_unique():
    sigs = [signal(str(i), "afest-tpe", f"o{i % 3}.fr", date="2026-11-30") for i in range(5)]
    sujets = {}
    c.rattacher_sujets(sigs, sujets, "2026-11-30")
    sid = sigs[0]["sujet_id"]
    a = axes.reviser({"axes": {}}, sigs, sujets, "2026-11-30", ["2026-11-30"])
    assert a["axes"][sid]["statut"] == "emergent"
    # Vague unique : 4 lundis au seuil sans contribution nouvelle → reste émergent.
    for lundi in ("2026-12-07", "2026-12-14", "2026-12-21"):
        a = axes.reviser(a, sigs, sujets, lundi, [])
    assert a["axes"][sid]["statut"] == "emergent"
    # Contributions nouvelles sur deux semaines distinctes → établi.
    plus = sigs + [signal("n1", "afest-tpe", "o1.fr", date="2026-12-03"), signal("n2", "afest-tpe", "o2.fr", date="2026-12-10")]
    c.rattacher_sujets(plus, sujets, "2026-12-10")
    a2 = axes.reviser({"axes": {}}, plus, sujets, "2026-11-30", [])
    for lundi in ("2026-12-07", "2026-12-14", "2026-12-21"):
        a2 = axes.reviser(a2, plus, sujets, lundi, [])
    assert a2["axes"][sid]["statut"] == "etabli"
    assert [h["decision"] for h in a2["axes"][sid]["historique"]] == ["emergent", "etabli"]


def test_archivage_suspendu_si_lacune():
    ax = {"axes": {"x": {"libelle": "X", "statut": "emergent", "cree_le": "2026-01-01", "historique": [], "lundis_au_seuil": 0,
                         "premiere_revue_seuil": None, "semaines_contribution": [], "sous_seuil_depuis": "2026-08-01"}}}
    a = axes.reviser(copy.deepcopy(ax), [], {}, "2026-11-02", ["2026-08-01", "2026-09-15", "2026-11-02"])
    assert a["axes"]["x"]["statut"] == "emergent" and a["axes"]["x"]["historique"][-1]["decision"] == "archivage_suspendu"
    jours = [f"2026-{m:02d}-{d:02d}" for m in range(8, 12) for d in range(1, 31, 2)]
    a = axes.reviser(copy.deepcopy(ax), [], {}, "2026-11-02", jours + ["2026-11-02"])
    assert a["axes"]["x"]["statut"] == "archive"


def test_url_propre_refuse_autres_protocoles_et_retire_le_suivi():
    assert r.url_propre("javascript:alert(1)") == ""
    assert r.url_propre("https://a.fr/p?utm_source=x&id=3#frag") == "https://a.fr/p?id=3"


def test_prefiltre():
    f = r.charger_filtre()
    assert r.pertinent({"titre": "Workplace learning for adult apprentices", "texte": ""}, f)
    assert not r.pertinent({"titre": "Parenting styles and children behaviour in primary school", "texte": ""}, f)
    assert r.pertinent({"titre": "Lycée professionnel et alternance en entreprise", "texte": ""}, f)


def test_navigateur_domaines_autorises():
    import navigateur as n
    racine = n.domaine_racine("https://www.cereq.fr/publications")
    assert n.autorise("https://www.cereq.fr/x", racine) and not n.autorise("https://pisteur.example/x", racine)
    assert n.domaine_racine("https://dares.travail-emploi.gouv.fr/x") == "travail-emploi.gouv.fr"


def test_navigateur_ne_garde_que_les_articles():
    import navigateur as n
    cereq = {"url": "https://www.cereq.fr/publications", "motif_lien": "^/publications/[^/]+/[^/]+$"}
    r = n.domaine_racine(cereq["url"])
    assert n.lien_retenu("https://www.cereq.fr/publications/cereq-bref/adapter-loffre", "Adapter", cereq, r)
    # pages de liste filtrée, pages thématiques générales, page de départ : écartées
    assert not n.lien_retenu("https://www.cereq.fr/publications?f%5B0%5D=thematiques_publication%3A9582", "x" * 40, cereq, r)
    assert not n.lien_retenu("https://www.cereq.fr/parcours-de-formation-et-parcours-professionnels", "x" * 40, cereq, r)
    assert not n.lien_retenu("https://www.cereq.fr/publications/", "x" * 40, cereq, r)
    sans_motif = {"url": "https://exemple.org/actus"}
    r2 = n.domaine_racine(sans_motif["url"])
    assert n.lien_retenu("https://exemple.org/actus/un-article", "Un titre d'article assez long pour passer", sans_motif, r2)
    assert not n.lien_retenu("https://exemple.org/actus?page=2", "Un titre d'article assez long pour passer", sans_motif, r2)
    assert not n.lien_retenu("https://exemple.org/actus/court", "Court", sans_motif, r2)


def test_openalex_date_la_plus_ancienne():
    # numéro de revue daté de 2027 pour un article entré dans OpenAlex en mai 2026
    assert r.date_openalex({"publication_date": "2027-01-03", "created_date": "2026-05-29T00:00:00"}) == "2026-05-29"
    assert r.date_openalex({"publication_date": "2026-11-30", "created_date": "2026-12-01T00:00:00"}) == "2026-11-30"
    assert r.date_openalex({}) == ""


def test_synthese_valide_les_identifiants_et_nettoie():
    groupes = {"formation_adultes": [{"id": "a1"}, {"id": "a2"}]}
    reponse = {"syntheses": [
        {"theme": "formation_adultes", "titre": "<b>Titre</b>", "resume": "R", "limites": "L", "points": [
            {"idee": "ok", "nature": "innovation", "signaux": ["a1", "inconnu"]},
            {"idee": "aucune source valide", "nature": "innovation", "signaux": ["inconnu"]},
            {"idee": "nature inconnue", "nature": "autre", "signaux": ["a2"]},
        ]},
        {"theme": "theme_invente", "titre": "x", "resume": "x", "limites": "x", "points": []},
    ]}
    s = sy.valider(reponse, groupes)
    assert list(s) == ["formation_adultes"]
    assert s["formation_adultes"]["titre"] == "bTitre/b"
    assert s["formation_adultes"]["points"] == [{"idee": "ok", "nature": "innovation", "signaux": ["a1"]}]


def test_synthese_ne_garde_que_les_signaux_innovants_recents():
    import datetime as dt
    taxo = {"champ": {"formation_adultes": {}}}
    sigs = [
        {"id": "1", "date_detection": "2026-12-01", "verdict": "rupture", "importance": 70, "fiabilite": 60, "champ": ["formation_adultes"]},
        {"id": "2", "date_detection": "2026-12-01", "verdict": "deja_connu", "importance": 90, "fiabilite": 60, "champ": ["formation_adultes"]},
        {"id": "3", "date_detection": "2026-09-01", "verdict": "rupture", "importance": 90, "fiabilite": 60, "champ": ["formation_adultes"]},
    ]
    g = sy.themes(sigs, taxo, dt.date(2026, 12, 2))
    assert [s["id"] for s in g["formation_adultes"]] == ["1"]


def test_proposition_adresse_et_deja_suivi():
    assert pr.adresse_proposee("### Adresse du site\n\nhttps://www.Exemple.org/blog?utm=1.\n") == "https://www.exemple.org/blog"
    for mauvais in ("http://localhost/x", "http://127.0.0.1/", "javascript:alert(1)", "ftp://exemple.org", "rien"):
        assert pr.adresse_proposee(mauvais) == ""
    suivis = pr.domaines_suivis([{"nom": "Céreq", "url": "https://www.cereq.fr/rss"}, {"nom": "HAL", "requetes": []}])
    assert pr.deja_suivi("cereq.fr", suivis) == "Céreq" and pr.deja_suivi("blog.cereq.fr", suivis) == "Céreq"
    assert pr.deja_suivi("autre.fr", suivis) == ""


def test_proposition_decisions():
    sources = [{"id": "exemple", "nom": "Exemple"}]
    props = [
        {"issue": 1, "deja_suivi": "Céreq"},
        {"issue": 2, "erreur": "site illisible (Timeout)"},
        {"issue": 3, "domaine": "exemple.org", "url": "https://exemple.org/", "flux": "https://exemple.org/feed"},
        {"issue": 4, "domaine": "pub.com", "url": "https://pub.com/", "flux": "https://pub.com/feed"},
        {"issue": 5, "domaine": "labo.eu", "url": "https://labo.eu/", "flux": ""},
        {"issue": 6, "domaine": "attente.fr", "url": "https://attente.fr/", "flux": "https://attente.fr/rss"},
    ]
    avis = {
        3: {"pertinent": True, "raison": "Revue sur la formation <b>des adultes</b> https://x.y @quelquun", "nom": "Revue Exemple", "zone": "europe", "langue": "EN", "type": "recherche"},
        4: {"pertinent": False, "raison": "Site commercial.", "nom": "Pub", "zone": "monde", "langue": "en", "type": "presse"},
        5: {"pertinent": True, "raison": "Laboratoire du travail.", "nom": "Labo", "zone": "europe", "langue": "en", "type": "recherche"},
    }
    actions = {a["issue"]: a for a in pr.decider(props, avis, sources, "2026-12-03")}
    assert actions[1]["fermer"] and "déjà suivi" in actions[1]["message"]
    assert not actions[2]["fermer"] and actions[2]["etiquette"] == pr.A_LA_MAIN
    assert not actions[3]["fermer"] and actions[3]["etiquette"] == pr.A_VALIDER and "validation" in actions[3]["message"]
    assert "http" not in actions[3]["message"] and "@" not in actions[3]["message"] and "<" not in actions[3]["message"]
    assert actions[4]["fermer"] and "périmètre" in actions[4]["message"]
    assert not actions[5]["fermer"] and actions[5]["etiquette"] == pr.A_LA_MAIN
    assert 6 not in actions  # pas d'avis : réessai plus tard
    ajout = sources[-1]
    assert ajout["id"] == "exemple-2" and ajout["mode"] == "rss" and ajout["url"] == "https://exemple.org/feed"
    assert ajout["langue"] == "en" and ajout["actif"] is False and ajout["nom"] == "exemple.org"
    assert ajout["proposee"] == {"issue": 3, "le": "2026-12-03", "nom_annonce": "Revue Exemple"}
    # Validation du propriétaire : la source est activée et le ticket fermé ; un autre ticket ne change rien.
    reponses = pr.activer(sources, {3, 99}, "2026-12-07")
    assert [a["issue"] for a in reponses] == [3] and reponses[0]["fermer"]
    assert ajout["actif"] is True and "raison" not in ajout and ajout["proposee"]["validee_le"] == "2026-12-07"
    assert pr.activer(sources, {3}, "2026-12-08") == []  # déjà active


def test_domaine_editorial_seconds_niveaux():
    import consolider as c
    assert c.domaine_editorial("https://www.ncvo.org.uk/a") == "ncvo.org.uk"
    assert c.domaine_editorial("https://autre.org.uk/b") == "autre.org.uk"
    assert c.domaine_editorial("https://travail-emploi.gouv.fr/x") == "travail-emploi.gouv.fr"
    assert c.domaine_editorial("https://www.quebec.qc.ca/x") == "quebec.qc.ca"
    assert c.domaine_editorial("https://fr.theconversation.com/x") == "theconversation.com"
    assert c.domaine_editorial("https://ec.europa.eu/x") == "ec.europa.eu"


def test_date_signal_prend_la_publication_si_plausible():
    import axes
    s = {"date_detection": "2026-12-03", "origine": {"date_pub": "2026-10-20"}}
    assert axes.date_signal(s) == "2026-10-20"
    s["origine"]["date_pub"] = "2027-01-01"  # postérieure à la détection : on garde la détection
    assert axes.date_signal(s) == "2026-12-03"
    s["origine"]["date_pub"] = ""
    assert axes.date_signal(s) == "2026-12-03"


def test_premices_candidats_et_validation():
    import premices as pm
    def sig(i, sid, imp, nature="innovation", verdict="rupture", dom="a.fr"):
        return {"id": i, "sujet_id": sid, "importance": imp, "fiabilite": 60, "nature": nature, "verdict": verdict,
                "titre_fr": i, "champ_principal": "formation_adultes", "date_detection": "2026-12-01",
                "origine": {"domaine_editorial": dom, "date_pub": "2026-11-20"}}
    signaux = [sig("a", "s1", 70), sig("b", "s2", 50), sig("c", "s3", 80), sig("d", "s4", 75, verdict="effet_annonce")]
    c = pm.candidats(signaux, {}, {"s3": {"statut": "etabli"}}, __import__("datetime").date(2026, 12, 3))
    assert set(c) == {"s1"}  # s2 trop faible, s3 déjà établi, s4 effet d'annonce
    rep = {"premices": [{"sujet": "s1", "annonce": "<b>Peut</b> changer", "confirmation": "Une évaluation", "horizon": "6 à 18 mois"},
                        {"sujet": "inconnu", "annonce": "x", "confirmation": "y", "horizon": "incertain"},
                        {"sujet": "s1", "annonce": "doublon", "confirmation": "", "horizon": "incertain"}]}
    v = pm.valider(rep, set(c))
    assert v == {"s1": {"annonce": "bPeut/b changer", "confirmation": "Une évaluation", "horizon": "6 à 18 mois"}}


def test_heure_de_reprise_lue_dans_le_message():
    import datetime as dt
    import lire
    nuit = dt.datetime(2026, 12, 3, 2, 40)
    codex = "ERROR: You've hit your usage limit. Upgrade to Pro, or try again at 5:52 AM."
    assert lire.heure_de_reprise(codex, nuit) == dt.datetime(2026, 12, 3, 5, 55)
    assert lire.heure_de_reprise("Claude usage limit reached. Your limit resets 3am", nuit) == dt.datetime(2026, 12, 3, 3, 3)
    assert lire.heure_de_reprise("quota dépassé", nuit) == dt.datetime(2026, 12, 3, 3, 5)
    assert lire.heure_de_reprise("try again at 9:10 AM", nuit) is None       # après 6 h 30 : la passe du matin prend le relais
    assert lire.heure_de_reprise("quota dépassé", dt.datetime(2026, 12, 3, 4, 0)) is None  # 3 h 05 déjà passé


def test_thematiques_validation_et_evenements():
    import thematiques as th
    carte = th.charger.__wrapped__() if hasattr(th.charger, "__wrapped__") else {"thematiques": {}, "natures": {}, "affectations": {}, "evenements": []}
    rep = {
        "thematiques": [{"id": f"theme-{i}", "libelle": f"Thème {i}", "description": "d"} for i in range(5)] + [{"id": "Mauvais Id", "libelle": "x", "description": ""}],
        "natures": [{"id": f"nature-{i}", "libelle": f"Nature {i}", "description": "d"} for i in range(4)],
        "affectations": [{"signal": f"s{i}", "thematique": f"theme-{i % 5}", "nature": f"nature-{i % 4}"} for i in range(10)]
                        + [{"signal": "intrus", "thematique": "theme-0", "nature": "nature-0"}],
    }
    carte, ev = th.valider(rep, carte, {f"s{i}" for i in range(10)}, True, "2026-12-07")
    assert len(carte["thematiques"]) == 5 and "intrus" not in carte["affectations"]
    assert [e["type"] for e in ev] == ["carte_initiale"]
    assert len({v["couleur"] for v in carte["thematiques"].values()}) == 5
    # Jour suivant : une nouvelle thématique portée par deux signaux est gardée et signalée ; une portée par un seul est refusée.
    rep2 = {
        "thematiques": rep["thematiques"][:5] + [{"id": "nouveau-terrain", "libelle": "Nouveau terrain", "description": "d"}, {"id": "isole", "libelle": "Isolé", "description": "d"}],
        "natures": rep["natures"],
        "affectations": [{"signal": "n1", "thematique": "nouveau-terrain", "nature": "nature-0"}, {"signal": "n2", "thematique": "nouveau-terrain", "nature": "nature-1"}],
    }
    carte, ev = th.valider(rep2, carte, {"n1", "n2"}, False, "2026-12-08")
    assert "nouveau-terrain" in carte["thematiques"] and "isole" not in carte["thematiques"]
    assert [e["type"] for e in ev] == ["nouvelle_thematique"]
    # Une liste trop courte en révision est refusée.
    with pytest.raises(ValueError):
        th.valider({"thematiques": rep["thematiques"][:2], "natures": rep["natures"], "affectations": rep["affectations"]}, carte, {"s1"}, True, "2026-12-14")


def test_lectures_paralleles(tmp_path, monkeypatch):
    """Plusieurs lots lus en même temps : chaque lot une fois, toutes les lectures gardées, ordre stable."""
    import re
    import threading
    import time
    sys.path.insert(0, str(RACINE / "scripts"))
    import lire
    fils = set()

    def faux(texte, schema, dossier):
        fils.add(threading.current_thread().name)
        time.sleep(0.05)
        return {"lectures": [{"id": i} for i in re.findall(r'"id": "([^"]+)"', texte)]}, "faux"

    (tmp_path / "prompts").mkdir()
    (tmp_path / "prompts" / "lecture.md").write_text("consigne")
    (tmp_path / "config").mkdir()
    (tmp_path / "config" / "schema_lecture.json").write_text("{}")
    (tmp_path / "travail").mkdir()
    entree = tmp_path / "r.json"
    entree.write_text(json.dumps({"elements": [{"id": f"x{i:03}", "titre": "t", "texte": "z"} for i in range(35)]}))
    monkeypatch.setattr(lire, "lire_claude", faux)
    monkeypatch.setattr(lire, "RACINE", tmp_path)
    monkeypatch.setattr(sys, "argv", ["lire", "claude", "--entree", str(entree), "--paralleles", "3"])
    assert lire.principal() == 0
    sortie = json.loads((tmp_path / "travail" / "lecture1.json").read_text())
    assert [x["id"] for x in sortie["lectures"]] == [f"x{i:03}" for i in range(35)]
    assert len(fils) > 1


def test_pepites_validation():
    """Pépites : identifiants fournis seulement, sans doublon, 8 au plus, date d'entrée gardée."""
    import pepites as pp
    permis = {f"s{i}" for i in range(12)}
    reponse = {"pepites": [{"signal": f"s{i}", "angle": "Un angle neuf."} for i in range(12)]
               + [{"signal": "s1", "angle": "doublon"}, {"signal": "inconnu", "angle": "x"}, {"signal": "s2", "angle": ""}]}
    sortie = pp.valider(reponse, permis, {"s0": {"angle": "ancien", "depuis": "2026-11-01"}}, "2026-12-03")
    assert len(sortie) == pp.MAX_PEPITES and "inconnu" not in sortie
    assert sortie["s0"]["depuis"] == "2026-11-01" and sortie["s1"]["depuis"] == "2026-12-03"


def test_pepites_innovations_seulement():
    """Seule une innovation peut être candidate à l'avant-garde : ni connaissance, ni contexte."""
    import datetime as dt
    import pepites as pp
    base = {"date_detection": "2026-12-10", "verdict": "amelioration"}
    signaux = [{**base, "id": "i", "nature": "innovation"}, {**base, "id": "k", "nature": "connaissance"},
               {**base, "id": "c", "nature": "contexte"}, {**base, "id": "d", "nature": "innovation", "verdict": "deja_connu"}]
    assert [s["id"] for s in pp.candidates(signaux, dt.date(2026, 12, 12))] == ["i"]
