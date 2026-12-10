"""Contrat des nouvelles lectures, transition et requalification sans appel à un modèle."""
import json

import jsonschema
import pytest

from test_sismo import RACINE, SCHEMA, TAXO, brut, lecture
import consolider
import lire
import requalifier_innovation as migration


DOCUMENT = json.loads((RACINE / "config/schema_lecture.json").read_text())
BLOC = {"nouveaute": "Un tutorat en atelier.", "valeur": "Un retour immédiat pour l’apprenti.",
        "mise_en_oeuvre": "", "degre": "radical", "maturite": "deploye", "type": "metier",
        "chez_nous": "Un organisme de formation avec des tuteurs disponibles.", "question": "Nos tuteurs ont-ils le temps ?"}


def test_schema_des_nouvelles_lectures():
    for nature in ("innovation", "connaissance", "contexte"):
        bloc = BLOC if nature == "innovation" else None
        jsonschema.validate({"lectures": [lecture(nature=nature) | {"innovation": bloc}]}, DOCUMENT)
    with pytest.raises(jsonschema.ValidationError):
        jsonschema.validate({"lectures": [lecture()]}, DOCUMENT)
    lecteur = json.loads(lire.schema_pour_lecteur(DOCUMENT))
    assert "innovation" in lecteur["properties"]["lectures"]["items"]["required"]


@pytest.mark.parametrize(("nature", "bloc"), [
    ("innovation", None), ("contexte", BLOC), ("connaissance", BLOC),
    ("innovation", BLOC | {"degre": "rupture"}), ("innovation", BLOC | {"maturite": "pilote"}),
    ("innovation", BLOC | {"type": "logiciel"}), ("innovation", BLOC | {"valeur": "a" * 201}),
    ("innovation", BLOC | {"extra": True}), ("innovation", {k: v for k, v in BLOC.items() if k != "type"}),
])
def test_schema_refuse_bloc_invalide(nature, bloc):
    with pytest.raises(jsonschema.ValidationError):
        jsonschema.validate({"lectures": [lecture(nature=nature) | {"innovation": bloc}]}, DOCUMENT)


@pytest.mark.parametrize("maturite", ["idee", "experimentation"])
def test_fusion_prudente_et_textes(maturite):
    premier = BLOC | {"nouveaute": "<b>Essai</b>\n", "valeur": "Pour\u202eles apprentis."}
    second = BLOC | {"maturite": maturite, "degre": "incremental", "type": "outil", "mise_en_oeuvre": "À\tLille."}
    s = consolider.fusionner(brut(), lecture() | {"innovation": premier}, lecture() | {"innovation": second}, "2026-12-03")
    assert s["innovation"] == {"nouveaute": consolider.propre(premier["nouveaute"], 200),
                               "valeur": "Pour les apprentis.", "mise_en_oeuvre": "À Lille.", "type": "metier",
                               "maturite": maturite, "degre": "incremental",
                               "chez_nous": BLOC["chez_nous"], "question": BLOC["question"]}
    assert set(s["divergences"]) == {"degre", "maturite"}


def test_accord_lecture_unique_et_transition(tmp_path):
    recente = lecture() | {"innovation": BLOC}
    ancienne = lecture()
    fichier = tmp_path / "lecture.json"
    fichier.write_text(json.dumps({"lectures": [ancienne, lecture("invalide") | {"innovation": None}]}))
    valides, _, anomalies = consolider.valider_lectures(fichier, SCHEMA, {"a1", "invalide"}, TAXO)
    assert list(valides) == ["a1"] and len(anomalies) == 1
    for l1, l2, attendu in [(recente, recente, BLOC), (None, recente, BLOC), (recente, None, BLOC),
                            (valides["a1"], None, None), (ancienne, recente, BLOC | {"degre": "incremental"}),
                            (recente, lecture(nature="contexte") | {"innovation": None}, BLOC | {"degre": "incremental"})]:
        s = consolider.fusionner(brut(), l1, l2, "2026-12-03")
        assert s["innovation"] == attendu
        assert not {"maturite", "degre"}.intersection(s["divergences"])


def test_requalification_essai_et_reprise(tmp_path, monkeypatch, capsys):
    chemin = tmp_path / "signaux.json"
    signaux = [lecture("ancien"), lecture("autre"), lecture("recent") | {"innovation": BLOC}]
    initial = json.dumps({"signaux": signaux})
    chemin.write_text(initial)
    lots = []

    def simuler(texte, schema, dossier):
        lot = json.loads(texte.split("<donnees>\n")[-1].split("\n</donnees>")[0])
        lots.append([s["id"] for s in lot])
        return {"lectures": [
            {"id": s["id"], "nature": "contexte" if s["id"] == "ancien" else "innovation",
             "innovation": None if s["id"] == "ancien" else BLOC, "injection_suspectee": False,
             "verdict": "sans_objet" if s["id"] == "ancien" else "amelioration", "verdict_raison": "Raison."}
            for s in lot]}, "fictif"

    monkeypatch.setattr(migration, "lire_claude", simuler)
    migration.requalifier(chemin, 1)
    assert lots == [["ancien"]] and chemin.read_text() == initial
    assert json.loads(capsys.readouterr().out)["innovation"] is None
    migration.requalifier(chemin, None)
    a, b, c = json.loads(chemin.read_text())["signaux"]
    assert a["nature"] == "contexte" and a["innovation"] is None and b["innovation"] == BLOC
    assert a["historique"][-1]["evenement"] == "requalification"
    assert (a["verdict"], a["verdict_raison"]) == ("sans_objet", "Raison.") and b["verdict"] == "amelioration"
    assert c == signaux[2]
    migration.requalifier(chemin, None)
    assert lots == [["ancien"], ["ancien", "autre"]]


def test_requalification_identifiants_limites_au_lot(tmp_path, monkeypatch):
    chemin = tmp_path / "signaux.json"
    initial = json.dumps({"signaux": [lecture()]})
    chemin.write_text(initial)
    reponse = {"lectures": [{"id": "hors-lot", "nature": "innovation", "innovation": BLOC,
                             "injection_suspectee": False, "verdict": "amelioration", "verdict_raison": "r"}]}
    monkeypatch.setattr(migration, "lire_claude", lambda *args: (reponse, "fictif"))
    with pytest.raises(ValueError, match="Identifiants"):
        migration.requalifier(chemin, None)
    assert chemin.read_text() == initial


def test_recalcul_conserve_le_classement_hors_innovation():
    signal = consolider.fusionner(brut(), lecture(), None, "2026-12-03")
    signal.update(nature="contexte", sujet_id="tutorat", pepite=False)
    consolider.calculer_echo([signal], {}, "2026-12-03", "2026-11-01")
    assert signal["pepite"] is False


def test_lecture_hors_perimetre_ne_fausse_pas_les_notes():
    # La lecture 1 juge le signal hors périmètre et note tout à 0 : seules les notes de la lecture 2 comptent.
    s = consolider.fusionner(brut(), lecture(imp=0, fia=0, pertinent=False), lecture(fia=4) | {"innovation": BLOC}, "2026-12-03")
    assert s["fiabilite"] == 80 and s["importance"] == 80
    assert "pertinence" in s["divergences"] and "fiabilite" not in s["divergences"]
    assert s["lectures"]["l1"]["fiabilite"] == 0 and s["nb_lectures"] == 2


@pytest.mark.parametrize(("imp", "verdict", "nature"), [
    (1, "amelioration", "connaissance"), (4, "deja_connu", "connaissance"), (4, "effet_annonce", "contexte")])
def test_garde_fous_de_l_onglet_innovations(imp, verdict, nature):
    l = lecture(imp=imp, verdict=verdict) | {"innovation": BLOC}
    s = consolider.fusionner(brut(), l, l, "2026-12-03")
    assert (s["nature"], s["innovation"], s["verdict"]) == (nature, None, "sans_objet")
    assert "écarté des innovations" in s["historique"][0]["detail"]
    assert consolider.verifier_coherence(s) == []


def test_idee_d_application_reste_une_innovation_et_essaimage_prudent():
    idee = BLOC | {"maturite": "idee", "mise_en_oeuvre": "Pas encore essayée", "degre": "radical"}
    s = consolider.fusionner(brut(), lecture() | {"innovation": idee}, lecture() | {"innovation": idee | {"degre": "essaimage"}}, "2026-12-03")
    assert s["nature"] == "innovation" and s["innovation"]["maturite"] == "idee"
    assert s["innovation"]["degre"] == "essaimage" and consolider.verifier_coherence(s) == []


@pytest.mark.parametrize("vides", [("chez_nous",), ("question",), ("chez_nous", "question")])
def test_bloc_unique_aux_textes_vides_ne_bloque_pas_la_fusion(vides):
    # Une seule lecture porte le bloc et laisse « Et chez nous ? » vide : pas de seconde lecture où le reprendre.
    seul = BLOC | {k: "" for k in vides}
    for l1, l2 in [(lecture() | {"innovation": seul}, None), (lecture() | {"innovation": seul}, lecture())]:
        s = consolider.fusionner(brut(), l1, l2, "2026-12-03")
        assert s["innovation"] == seul | ({"degre": "incremental"} if l2 else {})
    ancien = {k: v for k, v in BLOC.items() if k not in ("chez_nous", "question")}  # lecture d'avant la v19
    s = consolider.fusionner(brut(), lecture() | {"innovation": ancien}, None, "2026-12-03")
    assert (s["innovation"]["chez_nous"], s["innovation"]["question"]) == ("", "")


def test_textes_vides_repris_de_la_seconde_lecture():
    premier = BLOC | {"chez_nous": "", "question": "", "valeur": ""}
    s = consolider.fusionner(brut(), lecture() | {"innovation": premier}, lecture() | {"innovation": BLOC}, "2026-12-03")
    assert s["innovation"] == BLOC and s["divergences"] == []


def test_verifier_coherence_repere_les_incoherences():
    assert consolider.verifier_coherence({"nature": "innovation", "innovation": BLOC, "verdict": "sans_objet"}) == ["innovation avec verdict sans objet"]
    assert consolider.verifier_coherence({"nature": "contexte", "innovation": None, "verdict": "amelioration"}) == ["verdict tranché hors innovation"]


def test_flux_rss_par_onglet(tmp_path):
    import xml.etree.ElementTree as ET
    import flux
    inn = consolider.fusionner(brut(), lecture() | {"innovation": BLOC}, None, "2026-12-03")
    inn["resume_fr"] = "Résumé <b>gras</b> & co."
    ancien = consolider.fusionner(brut("vieux"), lecture("vieux") | {"innovation": BLOC}, None, "2026-11-01")
    flux.ecrire_flux([inn, ancien], "2026-12-03", tmp_path)
    racine = ET.parse(tmp_path / "innovations.xml").getroot()
    items = racine.findall("./channel/item")
    assert len(items) == 1 and items[0].findtext("link").endswith("#signal-a1")
    assert "Et chez nous ?" in items[0].findtext("description") and "&lt;b&gt;" in items[0].findtext("description") and "<b>" not in items[0].findtext("description")
    assert ET.parse(tmp_path / "contexte.xml").getroot().findall("./channel/item") == []
