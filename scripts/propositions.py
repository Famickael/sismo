"""Sites proposés par les lecteurs (bouton « Améliorer la détection » → ticket GitHub « proposition-source »).

Deux temps, comme le reste de Sismo :
- `recolter` tourne dans GitHub Actions, sans secret et sans IA : il lit les tickets ouverts (API publique),
  n'en garde que l'adresse proposée, lit la page et son flux éventuel (texte seulement, tronqué) et écrit
  travail/propositions.json. Le texte libre du ticket n'est jamais transmis plus loin.
- `traiter` tourne sur le Mac mini : site déjà suivi → réponse et fermeture ; sinon Claude, sans outil, juge la
  pertinence à partir du texte récolté ; si le site est pertinent et a un flux, il est ajouté à config/sources.json.
  Chaque ticket reçoit une réponse rédigée à partir de modèles fixes.

`publier` écrit docs/data/sources.json (noms et domaines suivis) pour que la page dise tout de suite si un site
est déjà suivi.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.parse
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))

DEPOT = os.environ.get("GITHUB_REPOSITORY", "Famickael/sismo")
ETIQUETTE = "proposition-source"
A_LA_MAIN = "a-verifier-a-la-main"
A_VALIDER = "source-a-valider"   # posée par Sismo : site jugé pertinent, ajouté désactivé
VALIDEE = "source-validee"       # posée par le propriétaire : la source est activée à la passe suivante
PROPRIETAIRE = DEPOT.split("/")[0]
PAR_PASSE = 5
ZONES = ("france", "europe", "canada", "monde")
TYPES = ("recherche", "institution", "presse", "organisation")
SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["avis"],
    "properties": {"avis": {"type": "array", "items": {
        "type": "object", "additionalProperties": False,
        "required": ["issue", "pertinent", "raison", "nom", "zone", "langue", "type"],
        "properties": {
            "issue": {"type": "integer"}, "pertinent": {"type": "boolean"}, "raison": {"type": "string"},
            "nom": {"type": "string"}, "zone": {"type": "string", "enum": list(ZONES)},
            "langue": {"type": "string"}, "type": {"type": "string", "enum": list(TYPES)},
        }}}},
}


def domaine(url: str) -> str:
    h = (urllib.parse.urlsplit(url).hostname or "").lower()
    return h[4:] if h.startswith("www.") else h


def adresse_admise(url) -> bool:
    """Adresse web d'un site public nommé : http(s), nom de domaine (ni adresse IP, ni nom local), sans
    identifiants ni port particulier, de longueur raisonnable. La résolution du nom est contrôlée à la lecture."""
    if not isinstance(url, str) or not 0 < len(url) <= 500 or re.search(r"[\s<>\"'`\\\x00-\x1f]", url):
        return False
    try:
        p = urllib.parse.urlsplit(url)
        port = p.port
    except ValueError:
        return False
    try:
        h = (p.hostname or "").encode("idna").decode("ascii").lower()  # nom accentué : forme ASCII (xn--…)
    except UnicodeError:
        return False
    if p.scheme not in ("http", "https") or p.username is not None or port not in (None, 80, 443):
        return False
    if not re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,23}", h):
        return False  # ni adresse IP (le dernier label commence par une lettre), ni nom sans point
    return not h.endswith((".local", ".internal", ".localhost", ".lan", ".home", ".corp", ".arpa", ".test", ".invalid"))


def adresse_proposee(corps: str) -> str:
    """Première adresse web publique du ticket, ou chaîne vide."""
    m = re.search(r"https?://[^\s<>\"')\]]+", corps or "")
    if not m:
        return ""
    url = m.group(0).rstrip(".,;")
    if not adresse_admise(url):
        return ""
    p = urllib.parse.urlsplit(url)
    return urllib.parse.urlunsplit((p.scheme, p.netloc.lower(), p.path or "/", "", ""))


def domaines_suivis(sources: list[dict]) -> dict[str, str]:
    """{domaine: nom de la source} pour les sources qui ont une adresse."""
    suivis = {}
    for s in sources:
        for k in ("url", "page"):
            if s.get(k):
                suivis.setdefault(domaine(s[k]), s["nom"])
    return suivis


def deja_suivi(dom: str, suivis: dict[str, str]) -> str:
    for d, nom in suivis.items():
        if dom == d or dom.endswith("." + d) or d.endswith("." + dom):
            return nom
    return ""


def publier() -> None:
    sources = json.loads((RACINE / "config" / "sources.json").read_text())["sources"]
    suivis = domaines_suivis(sources)
    (RACINE / "docs" / "data" / "sources.json").write_text(json.dumps({
        "sources": sorted({s["nom"] for s in sources}),
        "domaines": suivis,
    }, ensure_ascii=False, indent=1))


# ---------------- Récolte (GitHub Actions, sans secret) ----------------
def meme_site(dom: str, reference: str) -> bool:
    """Vrai si `dom` est le domaine de référence ou l'un de ses sous-domaines (« blog.exemple.fr » pour
    « exemple.fr »), jamais un domaine qui finit seulement par les mêmes lettres (« faux-exemple.fr »)."""
    return bool(dom) and bool(reference) and (dom == reference or dom.endswith("." + reference))


BALISE = re.compile(r"<(title|meta|link)\b([^<>]{0,2000})>", re.I)


def entete_html(texte: str) -> tuple[str, str, str]:
    """Titre, description et adresse du flux annoncés par une page. La page vient d'un inconnu : chaque recherche
    est bornée (balise de 2 000 caractères au plus, 5 000 balises), pour qu'une page piégée (« <title> » ou
    « <meta » répétés sur 1 Mo) ne bloque pas la récolte pendant des minutes."""
    titre = description = flux = ""
    for n, m in enumerate(BALISE.finditer(texte)):
        if n >= 5000 or (titre and description and flux):
            break
        nom, attributs = m.group(1).lower(), m.group(2)
        if nom == "title" and not titre:
            titre = texte[m.end():m.end() + 300].split("<", 1)[0]
        elif nom == "meta" and not description and re.search(r"\bname=[\"']description[\"']", attributs, re.I):
            c = re.search(r"\bcontent=[\"']([^\"']*)", attributs, re.I)
            description = c.group(1) if c else ""
        elif nom == "link" and not flux and re.search(r"application/(rss|atom)\+xml", attributs, re.I):
            h = re.search(r"\bhref=[\"']([^\"']+)", attributs, re.I)
            flux = h.group(1) if h else ""
    return titre, description, flux


def lire_site(url: str) -> dict:
    """Lit la page proposée et son flux. Les adresses sont choisies par des inconnus : `get` refuse les hôtes
    non publics et contrôle chaque redirection ; la page lue doit rester sur le site proposé."""
    from recolte import analyser_flux, get, nettoyer
    r = get(url, octets_max=1_000_000, tronquer=True)
    if not (meme_site(domaine(r.url), domaine(url)) or meme_site(domaine(url), domaine(r.url))):
        raise ValueError("redirection vers un autre site")
    brut = r.content
    try:
        texte = brut.decode(r.encoding or "utf-8", errors="replace")
    except LookupError:  # encodage annoncé inconnu
        texte = brut.decode("utf-8", errors="replace")
    sortie = {"titre": "", "description": "", "flux": "", "extraits": []}
    flux = analyser_flux(brut)
    if flux.entries:
        sortie["flux"] = url
    else:
        sortie["titre"], sortie["description"], lien_flux = entete_html(texte)
        sortie["titre"], sortie["description"] = nettoyer(sortie["titre"], 200), nettoyer(sortie["description"], 400)
        if lien_flux:
            sortie["flux"] = urllib.parse.urljoin(r.url, lien_flux)
        if sortie["flux"] and not (adresse_admise(sortie["flux"]) and meme_site(domaine(sortie["flux"]), domaine(url))):
            sortie["flux"] = ""  # flux hébergé ailleurs : vérification à la main
        flux = None
        if sortie["flux"]:
            f = get(sortie["flux"])
            # Un flux qui redirige hors du site n'est pas inscrit : c'est son adresse qui sera relue chaque jour.
            flux = analyser_flux(f.content) if meme_site(domaine(f.url), domaine(url)) else None
    if flux is not None and flux.entries:
        sortie["titre"] = sortie["titre"] or nettoyer(flux.feed.get("title", ""), 200)
        sortie["extraits"] = [{"titre": nettoyer(e.get("title", ""), 200), "resume": nettoyer(e.get("summary", ""), 300)}
                              for e in flux.entries[:8]]
    elif sortie["flux"]:
        sortie["flux"] = ""
    return sortie


def recolter() -> int:
    from recolte import get
    sources = json.loads((RACINE / "config" / "sources.json").read_text())["sources"]
    suivis = domaines_suivis(sources)
    tickets = get(f"https://api.github.com/repos/{DEPOT}/issues",
                  params={"labels": ETIQUETTE, "state": "open", "sort": "created", "direction": "asc", "per_page": 30}).json()
    sortie = []
    for t in tickets:
        if "pull_request" in t or any(l.get("name") in (A_LA_MAIN, A_VALIDER, VALIDEE) for l in t.get("labels", [])):
            continue
        url = adresse_proposee(t.get("body") or "") or adresse_proposee(t.get("title") or "")
        p = {"issue": t["number"], "url": url, "domaine": domaine(url) if url else "", "deja_suivi": "", "erreur": ""}
        if not url:
            p["erreur"] = "aucune adresse web lisible"
        elif (nom := deja_suivi(p["domaine"], suivis)):
            p["deja_suivi"] = nom
        else:
            try:
                p |= lire_site(url)
            except Exception as exc:  # noqa: BLE001
                p["erreur"] = f"site illisible ({type(exc).__name__})"
        sortie.append(p)
        if len(sortie) >= PAR_PASSE:
            break
    chemin = RACINE / "travail" / "propositions.json"
    chemin.parent.mkdir(parents=True, exist_ok=True)
    chemin.write_text(json.dumps({"propositions": sortie}, ensure_ascii=False, indent=1))
    print(f"Propositions récoltées : {len(sortie)}.")
    return 0


# ---------------- Traitement (Mac mini) ----------------
def propre(t: str, n: int) -> str:
    """Texte sûr pour un commentaire GitHub publié sous le compte du propriétaire : ni lien (GitHub rend aussi
    cliquable un « www.… »), ni mention, ni référence à un ticket, ni balise ou mise en forme active."""
    t = re.sub(r"(?:https?://|www\.)\S+|[<>@`#\[\]|\x00-\x1f\x7f]|!\(", "", str(t or ""))
    return re.sub(r"\s+", " ", t).strip()[:n]


def valider_propositions(brutes, suivis: dict[str, str]) -> list[dict]:
    """Relit travail/propositions.json, écrit par la machine qui lit le web : rien n'y est cru sur parole.
    Numéro de ticket entier (jamais une adresse, que `gh` suivrait vers un autre dépôt), adresses admises et
    cohérentes entre elles, site déjà suivi recalculé ici, textes nettoyés et plafonnés."""
    sortie, numeros = [], set()
    for p in brutes if isinstance(brutes, list) else []:
        if not isinstance(p, dict):
            continue
        n = p.get("issue")
        if isinstance(n, bool) or not isinstance(n, int) or not 0 < n < 10**9 or n in numeros:
            continue
        numeros.add(n)
        url = p.get("url")
        if url and not (adresse_admise(url) and adresse_proposee(url) == url):
            continue  # adresse que la récolte n'aurait pas pu produire : artefact altéré, on n'y touche pas
        v = {"issue": n, "url": url or "", "domaine": domaine(url) if url else "", "deja_suivi": "",
             "erreur": propre(p.get("erreur"), 80), "titre": "", "description": "", "flux": "", "extraits": []}
        if not url:
            v["erreur"] = v["erreur"] or "aucune adresse web lisible"
        elif (nom := deja_suivi(v["domaine"], suivis)):
            v["deja_suivi"], v["erreur"] = nom, ""
        elif not v["erreur"]:
            flux = p.get("flux")
            if flux and adresse_admise(flux) and meme_site(domaine(flux), v["domaine"]):
                v["flux"] = flux
            v["titre"], v["description"] = texte_site(p.get("titre"), 200), texte_site(p.get("description"), 400)
            extraits = p.get("extraits")
            v["extraits"] = [{"titre": texte_site(e.get("titre"), 200), "resume": texte_site(e.get("resume"), 300)}
                             for e in (extraits if isinstance(extraits, list) else [])[:8] if isinstance(e, dict)]
        sortie.append(v)
        if len(sortie) >= PAR_PASSE:
            break
    return sortie


def texte_site(t, n: int) -> str:
    """Texte d'un site proposé, tel qu'il sera montré à Claude : sans caractères de contrôle ni chevrons."""
    return re.sub(r"\s+", " ", re.sub(r"[<>\x00-\x1f\x7f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]", " ", str(t or ""))).strip()[:n]


def valider_avis(reponse, permis: set[int]) -> dict[int, dict]:
    """Avis de Claude revalidés un par un contre le schéma (types, listes fermées, aucun champ en plus) :
    une réponse hors format ne peut ni faire planter la passe ni écrire une valeur libre dans config/sources.json."""
    import jsonschema
    schema_avis = SCHEMA["properties"]["avis"]["items"]
    liste = reponse.get("avis") if isinstance(reponse, dict) else None
    avis = {}
    for a in liste if isinstance(liste, list) else []:
        try:
            jsonschema.validate(a, schema_avis)
        except jsonschema.ValidationError:
            continue
        if isinstance(a["issue"], bool) or a["issue"] not in permis or a["issue"] in avis:
            continue
        avis[a["issue"]] = a
    return avis


def code_langue(valeur) -> str:
    """Code de langue à deux ou trois lettres ; toute autre réponse devient « fr », comme une réponse vide."""
    code = str(valeur or "").strip().lower()
    return code if re.fullmatch(r"[a-z]{2,3}", code) else "fr"


def identifiant_libre(dom: str, sources: list[dict]) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", dom.split(".")[0] if dom.count(".") == 1 else dom.rsplit(".", 1)[0]).strip("-")[:40] or "site"
    pris = {s["id"] for s in sources}
    ident, i = base, 2
    while ident in pris:
        ident, i = f"{base}-{i}", i + 1
    return ident


def decider(props: list[dict], avis: dict[int, dict], sources: list[dict], aujourd_hui: str) -> list[dict]:
    """Rend les actions à mener (réponse, fermeture, étiquette) et ajoute les sources retenues à `sources`."""
    actions = []
    for p in props:
        n = p["issue"]
        if p.get("deja_suivi"):
            actions.append({"issue": n, "fermer": True, "message":
                            f"Merci ! Ce site est déjà suivi par Sismo (source « {propre(p['deja_suivi'], 120)} »)."})
        elif p.get("erreur"):
            actions.append({"issue": n, "fermer": False, "etiquette": A_LA_MAIN, "message":
                            f"Merci pour la proposition. Sismo n'a pas pu la vérifier automatiquement ({propre(p['erreur'], 80)}) : elle sera regardée à la main."})
        elif (a := avis.get(n)) is None:
            continue  # pas d'avis cette fois : on réessaiera à la prochaine passe
        elif not a["pertinent"]:
            actions.append({"issue": n, "fermer": True, "message":
                            f"Merci pour la proposition. Après lecture, ce site n'entre pas dans le périmètre de Sismo : {propre(a['raison'], 300)}"})
        elif not p.get("flux"):
            actions.append({"issue": n, "fermer": False, "etiquette": A_LA_MAIN, "message":
                            f"Merci ! Ce site paraît pertinent ({propre(a['raison'], 300)}), mais il n'a pas de flux lisible automatiquement : il sera ajouté à la main."})
        else:
            # Un site proposé par un inconnu n'entre jamais seul dans la veille : il est ajouté désactivé, sous son nom
            # de domaine (pas sous le nom affiché par sa propre page), et attend la validation du propriétaire.
            sources.append({"id": identifiant_libre(p["domaine"], sources), "nom": p["domaine"],
                            "zone": a["zone"], "langue": code_langue(a["langue"]), "type": a["type"],
                            "mode": "rss", "url": p["flux"], "page": p["url"], "actif": False,
                            "raison": f"Proposée par un lecteur (ticket {n}) : en attente de validation.",
                            "proposee": {"issue": n, "le": aujourd_hui, "nom_annonce": propre(a["nom"], 80)}})
            actions.append({"issue": n, "fermer": False, "etiquette": A_VALIDER, "message":
                            f"Merci ! Ce site paraît pertinent ({propre(a['raison'], 300)}). Il est enregistré et sera suivi "
                            "dès sa validation par le responsable de Sismo."})
    return actions


def activer(sources: list[dict], valides: set[int], aujourd_hui: str) -> list[dict]:
    """Active les sources proposées dont le ticket porte la validation du propriétaire. Rend les réponses aux tickets."""
    actions = []
    for s in sources:
        n = (s.get("proposee") or {}).get("issue")
        if n in valides and s.get("actif") is False:
            s["actif"] = True
            s.pop("raison", None)
            s["proposee"]["validee_le"] = aujourd_hui
            actions.append({"issue": n, "fermer": True, "message": "Validé : ce site est ajouté à la veille dès la prochaine récolte. Merci !"})
    return actions


def validations() -> set[int]:
    """Tickets ouverts où le propriétaire du dépôt a posé l'étiquette de validation (vérifié dans l'historique du ticket :
    une étiquette ne suffit pas, il faut que ce soit lui qui l'ait posée)."""
    def api(chemin: str):
        r = subprocess.run(["gh", "api", chemin], capture_output=True, text=True, timeout=60)
        return json.loads(r.stdout) if r.returncode == 0 and r.stdout else []
    valides = set()
    for t in api(f"repos/{DEPOT}/issues?labels={VALIDEE}&state=open&per_page=50"):
        n = t.get("number") if isinstance(t, dict) else None
        if not isinstance(n, int) or "pull_request" in t:
            continue
        if any(isinstance(e, dict) and e.get("event") == "labeled" and (e.get("label") or {}).get("name") == VALIDEE
               and (e.get("actor") or {}).get("login") == PROPRIETAIRE for e in api(f"repos/{DEPOT}/issues/{n}/events?per_page=100")):
            valides.add(n)
    return valides


def repondre(actions: list[dict]) -> None:
    for a in actions:
        n = str(int(a["issue"]))
        subprocess.run(["gh", "issue", "comment", n, "-R", DEPOT, "--body", a["message"]], check=False)
        if a.get("etiquette"):
            subprocess.run(["gh", "issue", "edit", n, "-R", DEPOT, "--add-label", a["etiquette"]], check=False)
        if a["fermer"]:
            subprocess.run(["gh", "issue", "close", n, "-R", DEPOT], check=False)


def traiter() -> int:
    chemin = RACINE / "travail" / "propositions.json"
    fichier = RACINE / "config" / "sources.json"
    conf = json.loads(fichier.read_text())
    try:
        brutes = json.loads(chemin.read_text()) if chemin.exists() else {}
    except ValueError:  # JSON ou encodage illisible
        brutes = {}
    essai = os.environ.get("SISMO_ESSAI") == "oui"
    activees = activer(conf["sources"], set() if essai else validations(), dt.date.today().isoformat())
    if activees:
        fichier.write_text(json.dumps(conf, ensure_ascii=False, indent=1) + "\n")
        publier()
        repondre(activees)
        print(f"Sources proposées validées : {len(activees)}.")
    props = valider_propositions(brutes.get("propositions") if isinstance(brutes, dict) else None, domaines_suivis(conf["sources"]))
    if not props:
        print("Propositions : aucune.")
        return 0
    a_juger = [p for p in props if not p.get("deja_suivi") and not p.get("erreur")]
    avis = {}
    if a_juger:
        from lire import encadrer, lire_claude
        donnees = [{k: p.get(k) for k in ("issue", "domaine", "titre", "description", "extraits")} | {"flux": bool(p.get("flux"))} for p in a_juger]
        texte = ((RACINE / "prompts" / "proposition.md").read_text()
                 + "\n" + encadrer(donnees) + "\n")
        try:
            with tempfile.TemporaryDirectory(prefix="sismo-proposition-") as d:
                reponse, _ = lire_claude(texte, json.dumps(SCHEMA), Path(d))
            avis = valider_avis(reponse, {p["issue"] for p in a_juger})
        except Exception as exc:  # noqa: BLE001
            print(f"Propositions : avis indisponible ({exc}).")
    actions = decider(props, avis, conf["sources"], dt.date.today().isoformat())
    fichier.write_text(json.dumps(conf, ensure_ascii=False, indent=1) + "\n")
    publier()
    if essai:
        print(json.dumps(actions, ensure_ascii=False, indent=1))
        return 0
    repondre(actions)
    print(f"Propositions traitées : {len(actions)}.")
    return 0


if __name__ == "__main__":
    commande = sys.argv[1] if len(sys.argv) > 1 else ""
    sys.exit({"recolter": recolter, "traiter": traiter, "publier": lambda: publier() or 0}.get(commande, lambda: print("recolter | traiter | publier") or 2)())
