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
        "mise_en_oeuvre": "", "degre": "radical", "maturite": "deploye", "type": "metier"}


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
                               "maturite": maturite, "degre": "incremental"}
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
                            (recente, lecture(nature="contexte") | {"innovation": None}, None)]:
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
             "innovation": None if s["id"] == "ancien" else BLOC, "injection_suspectee": False}
            for s in lot]}, "fictif"

    monkeypatch.setattr(migration, "lire_claude", simuler)
    migration.requalifier(chemin, 1)
    assert lots == [["ancien"]] and chemin.read_text() == initial
    assert json.loads(capsys.readouterr().out)["innovation"] is None
    migration.requalifier(chemin, None)
    a, b, c = json.loads(chemin.read_text())["signaux"]
    assert a["nature"] == "contexte" and a["innovation"] is None and b["innovation"] == BLOC
    assert a["historique"][-1]["evenement"] == "requalification"
    assert (a["verdict"], a["verdict_raison"]) == (signaux[0]["verdict"], signaux[0]["verdict_raison"])
    assert c == signaux[2]
    migration.requalifier(chemin, None)
    assert lots == [["ancien"], ["ancien", "autre"]]


def test_requalification_identifiants_limites_au_lot(tmp_path, monkeypatch):
    chemin = tmp_path / "signaux.json"
    initial = json.dumps({"signaux": [lecture()]})
    chemin.write_text(initial)
    reponse = {"lectures": [{"id": "hors-lot", "nature": "innovation", "innovation": BLOC,
                             "injection_suspectee": False}]}
    monkeypatch.setattr(migration, "lire_claude", lambda *args: (reponse, "fictif"))
    with pytest.raises(ValueError, match="Identifiants"):
        migration.requalifier(chemin, None)
    assert chemin.read_text() == initial


def test_recalcul_conserve_le_classement_hors_innovation():
    signal = consolider.fusionner(brut(), lecture(), None, "2026-12-03")
    signal.update(nature="contexte", sujet_id="tutorat", pepite=False)
    consolider.calculer_echo([signal], {}, "2026-12-03", "2026-11-01")
    assert signal["pepite"] is False
