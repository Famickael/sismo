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
        m = re.search(r"<title[^>]*>(.*?)</title>", texte, re.S | re.I)
        sortie["titre"] = nettoyer(m.group(1), 200) if m else ""
        m = re.search(r"<meta[^>]+name=[\"']description[\"'][^>]+content=[\"']([^\"']*)", texte, re.I)
        sortie["description"] = nettoyer(m.group(1), 400) if m else ""
        for lien in re.findall(r"<link[^>]+>", texte, re.I):
            if re.search(r"application/(rss|atom)\+xml", lien, re.I):
                h = re.search(r"href=[\"']([^\"']+)", lien, re.I)
                if h:
                    sortie["flux"] = urllib.parse.urljoin(r.url, h.group(1))
                    break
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
        if "pull_request" in t or any(l.get("name") == A_LA_MAIN for l in t.get("labels", [])):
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
    t = re.sub(r"https?://\S+|[<>@`\x00-\x1f]", "", str(t or "")).strip()
    return t[:n]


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
            sources.append({"id": identifiant_libre(p["domaine"], sources), "nom": propre(a["nom"], 80) or p["domaine"],
                            "zone": a["zone"], "langue": propre(a["langue"], 5).lower() or "fr", "type": a["type"],
                            "mode": "rss", "url": p["flux"], "page": p["url"], "proposee": {"issue": n, "le": aujourd_hui}})
            actions.append({"issue": n, "fermer": True, "message":
                            f"Merci ! Ce site est ajouté à la veille dès la prochaine récolte. Raison : {propre(a['raison'], 300)}"})
    return actions


def traiter() -> int:
    chemin = RACINE / "travail" / "propositions.json"
    props = json.loads(chemin.read_text())["propositions"] if chemin.exists() else []
    if not props:
        print("Propositions : aucune.")
        return 0
    fichier = RACINE / "config" / "sources.json"
    conf = json.loads(fichier.read_text())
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
            permis = {p["issue"] for p in a_juger}
            avis = {a["issue"]: a for a in reponse.get("avis", []) if a.get("issue") in permis}
        except Exception as exc:  # noqa: BLE001
            print(f"Propositions : avis indisponible ({exc}).")
    actions = decider(props, avis, conf["sources"], dt.date.today().isoformat())
    fichier.write_text(json.dumps(conf, ensure_ascii=False, indent=1) + "\n")
    publier()
    if os.environ.get("SISMO_ESSAI") == "oui":
        print(json.dumps(actions, ensure_ascii=False, indent=1))
        return 0
    for a in actions:
        n = str(a["issue"])
        subprocess.run(["gh", "issue", "comment", n, "-R", DEPOT, "--body", a["message"]], check=False)
        if a.get("etiquette"):
            subprocess.run(["gh", "issue", "edit", n, "-R", DEPOT, "--add-label", a["etiquette"]], check=False)
        if a["fermer"]:
            subprocess.run(["gh", "issue", "close", n, "-R", DEPOT], check=False)
    print(f"Propositions traitées : {len(actions)}.")
    return 0


if __name__ == "__main__":
    commande = sys.argv[1] if len(sys.argv) > 1 else ""
    sys.exit({"recolter": recolter, "traiter": traiter, "publier": lambda: publier() or 0}.get(commande, lambda: print("recolter | traiter | publier") or 2)())
