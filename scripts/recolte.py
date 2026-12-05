"""Récolte des signaux bruts de Sismo, sans IA et sans secret.

Lit config/sources.json, interroge les flux RSS/Atom et les API gratuites de la recherche
(OpenAlex, HAL, arXiv), puis, avec --navigateur, lit les pages des sources « navigateur »
dans un Chromium cloisonné (scripts/navigateur.py).

Écrit travail/recolte.json. Les éléments déjà vus (docs/data/vus.json) sont ignorés.
Rattrapage (veille de nuit) : --fenetre, --par-source et --total élargissent la récolte, sans rien changer au cloisonnement.
Le texte récolté est une donnée : il n'est jamais interprété ici.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import html
import io
import ipaddress
import json
import re
import socket
import sys
import time
import urllib.parse
from pathlib import Path

import feedparser
import requests

RACINE = Path(__file__).resolve().parent.parent
UA = "Mozilla/5.0 (compatible; SismoVeille/1.0; +https://github.com/Famickael/sismo)"
TEXTE_MAX = 1500
PAR_SOURCE_MAX = 12
TOTAL_MAX = 80
FENETRE_JOURS = 10
PAR_REQUETE = 6  # résultats par requête des API de la recherche (élargi en rattrapage)
PRIORITE_ZONE = {"france": 0, "europe": 0, "canada": 0, "monde": 1}
OCTETS_MAX = 10_000_000   # taille d'une réponse, une fois décompressée
REDIRECTIONS_MAX = 5
DUREE_MAX = 90            # secondes pour une réponse entière (le délai de requests ne borne que chaque attente)


def nettoyer(texte: str | None, limite: int = TEXTE_MAX) -> str:
    if not texte:
        return ""
    # Texte hostile : entrée bornée et balise sans « < » intérieur, pour un temps linéaire. Des « < » répétés sur
    # plusieurs Mo coûtaient un temps quadratique et pouvaient faire dépasser le délai de la récolte.
    texte = re.sub(r"<[^<>]+>", " ", str(texte)[:max(limite * 200, 100_000)])
    texte = html.unescape(texte)
    texte = re.sub(r"[\u0000-\u0008\u000b\u000c\u000e-\u001f​-‏ -‮⁠-⁯﻿]", "", texte)
    texte = re.sub(r"\s+", " ", texte).strip()
    return texte[:limite]


def url_propre(url: str) -> str:
    """Retire les paramètres de suivi et refuse tout ce qui n'est pas http(s)."""
    try:
        p = urllib.parse.urlsplit(url.strip())
    except ValueError:
        return ""
    if p.scheme not in ("http", "https") or not p.netloc:
        return ""
    requete = [(k, v) for k, v in urllib.parse.parse_qsl(p.query) if not k.lower().startswith(("utm_", "fbclid", "gclid", "xtor", "mc_"))]
    return urllib.parse.urlunsplit((p.scheme, p.netloc, p.path, urllib.parse.urlencode(requete), ""))


def identifiant(url: str, titre: str) -> str:
    return hashlib.sha1((url or titre).lower().encode()).hexdigest()[:16]


def date_iso(valeur) -> str:
    if not valeur:
        return ""
    if isinstance(valeur, tuple):  # struct_time de feedparser
        try:
            return dt.date(valeur[0], valeur[1], valeur[2]).isoformat()
        except ValueError:
            return ""
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", str(valeur))
    return m.group(0) if m else ""


def element(source: dict, titre: str, url: str, texte: str, date_pub: str, auteurs: str = "", langue: str = "") -> dict | None:
    url = url_propre(url)
    titre = nettoyer(titre, 300)
    if not url or not titre:
        return None
    return {
        "id": identifiant(url, titre),
        "source_id": source["id"],
        "source_nom": source["nom"],
        "zone": source["zone"],
        "langue": langue or source.get("langue", ""),
        "type_source": source["type"],
        "titre": titre,
        "url": url,
        "date_pub": date_pub,
        "auteurs": nettoyer(auteurs, 200),
        "texte": nettoyer(texte),
        "mode": source["mode"],
    }


class Reponse:
    """Réponse lue en entier, dans les limites fixées : `url` est l'adresse finale, après redirections."""

    def __init__(self, url: str, content: bytes, encoding: str | None):
        self.url, self.content, self.encoding = url, content, encoding

    def json(self):
        return json.loads(self.content)


def adresse_publique(adresse: str) -> bool:
    try:
        return ipaddress.ip_address(adresse.split("%")[0]).is_global
    except ValueError:
        return False


def verifier_adresse(url: str) -> None:
    """Refuse (ValueError) tout ce qui n'est pas une adresse http(s) d'un hôte public : pas d'identifiants,
    ports web seulement, et un nom dont toutes les adresses sont publiques (ni boucle locale, ni réseau privé,
    ni service de métadonnées de la machine)."""
    try:
        p = urllib.parse.urlsplit(url)
        port = p.port
    except ValueError:
        raise ValueError("adresse refusée : illisible") from None
    hote = p.hostname or ""
    if p.scheme not in ("http", "https") or not hote or p.username is not None or port not in (None, 80, 443):
        raise ValueError("adresse refusée : seules les adresses http(s) sans identifiants ni port particulier sont lues")
    try:
        adresses = {info[4][0] for info in socket.getaddrinfo(hote, None, type=socket.SOCK_STREAM)}
    except OSError:
        raise ValueError(f"adresse refusée : hôte introuvable ({hote[:80]})") from None
    if not adresses or not all(adresse_publique(a) for a in adresses):
        raise ValueError(f"adresse refusée : hôte non public ({hote[:80]})")


def pair_de(r) -> str:
    """Adresse réellement jointe par la connexion, quand elle est connue (sinon chaîne vide)."""
    try:
        return r.raw.connection.sock.getpeername()[0]
    except Exception:  # noqa: BLE001 — selon la version d'urllib3, la connexion n'est pas toujours exposée
        return ""


def get(url: str, params: dict | None = None, octets_max: int = OCTETS_MAX, tronquer: bool = False) -> Reponse:
    """GET prudent : le web lu ici est hostile. Chaque redirection est contrôlée comme l'adresse de départ
    (hôte public seulement, 5 sauts au plus) ; la réponse est lue par morceaux et plafonnée en taille
    (décompressée) et en durée. `tronquer` : au plafond, garder le début au lieu de refuser."""
    if params:
        url += ("&" if "?" in url else "?") + urllib.parse.urlencode(params)
    fin = time.monotonic() + DUREE_MAX
    with requests.Session() as session:
        session.trust_env = False  # ni proxy ni identifiants (.netrc) pris dans l'environnement
        for _ in range(REDIRECTIONS_MAX + 1):
            verifier_adresse(url)
            r = session.get(url, headers={"User-Agent": UA, "Accept-Language": "fr,en;q=0.8"}, timeout=(10, 25),
                            stream=True, allow_redirects=False)
            try:
                pair = pair_de(r)
                if pair and not adresse_publique(pair):  # le nom a changé d'adresse entre le contrôle et la connexion
                    raise ValueError("adresse refusée : hôte non public")
                if r.status_code in (301, 302, 303, 307, 308) and r.headers.get("Location"):
                    url = urllib.parse.urljoin(url, r.headers["Location"])
                    continue
                r.raise_for_status()
                morceaux, taille = [], 0
                for morceau in r.iter_content(65536):
                    if time.monotonic() > fin:
                        raise ValueError("réponse trop lente")
                    morceaux.append(morceau)
                    taille += len(morceau)
                    if taille > octets_max:
                        if not tronquer:
                            raise ValueError(f"réponse trop volumineuse (plus de {octets_max // 1_000_000} Mo)")
                        break
                return Reponse(url, b"".join(morceaux)[:octets_max], r.encoding)
            finally:
                r.close()
    raise ValueError("trop de redirections")


def analyser_flux(octets: bytes):
    """feedparser prend une chaîne pour un nom de fichier quand il existe : une réponse « /etc/passwd » ferait
    lire ce fichier. Un flux d'octets est toujours lu comme un contenu."""
    return feedparser.parse(io.BytesIO(octets))


def lire_rss(source: dict) -> list[dict]:
    flux = analyser_flux(get(source["url"]).content)
    if flux.bozo and not flux.entries:
        raise ValueError(f"flux illisible : {flux.bozo_exception}")
    sortie = []
    for e in flux.entries[:PAR_SOURCE_MAX * 2]:
        texte = e.get("summary") or ""
        if e.get("content"):
            texte = e["content"][0].get("value") or texte
        date = date_iso(e.get("published_parsed") or e.get("updated_parsed"))
        auteurs = ", ".join(a.get("name", "") for a in e.get("authors", []) if isinstance(a, dict))
        it = element(source, e.get("title", ""), e.get("link", ""), texte, date, auteurs)
        if it:
            sortie.append(it)
    return sortie


def date_openalex(w: dict) -> str:
    """Date utile d'une publication OpenAlex. La « publication_date » est souvent celle du futur numéro
    de revue (2027 pour un article mis en ligne des mois plus tôt) : on garde la plus ancienne des deux
    dates, publication ou première entrée dans OpenAlex, pour qu'un vieil article ne passe pas pour neuf."""
    dates = [d for d in (date_iso(w.get("publication_date")), date_iso(w.get("created_date"))) if d]
    return min(dates) if dates else ""


def lire_openalex(source: dict, depuis: str) -> list[dict]:
    sortie = []
    for q in source["requetes"]:
        r = get("https://api.openalex.org/works", params={
            "search": q,
            "filter": f"from_publication_date:{depuis},type:article|review|report",
            "sort": "publication_date:desc",
            "per-page": PAR_REQUETE,
        }).json()
        for w in r.get("results", []):
            inv = w.get("abstract_inverted_index") or {}
            mots = sorted(((pos, mot) for mot, positions in inv.items() for pos in positions))
            resume = " ".join(m for _, m in mots)
            lieu = (w.get("primary_location") or {})
            url = lieu.get("landing_page_url") or w.get("doi") or w.get("id", "")
            revue = ((lieu.get("source") or {}).get("display_name") or "")
            auteurs = ", ".join((a.get("author") or {}).get("display_name", "") for a in (w.get("authorships") or [])[:6])
            texte = (f"Revue : {revue}. " if revue else "") + resume
            it = element(source, w.get("title") or "", url, texte, date_openalex(w), auteurs, w.get("language") or "")
            if it and resume:
                it["requete"] = q
                sortie.append(it)
    return sortie


def lire_hal(source: dict) -> list[dict]:
    sortie = []
    for q in source["requetes"]:
        r = get("https://api.archives-ouvertes.fr/search/", params={
            "q": f'"{q}"',
            "fq": f"submittedDate_tdate:[NOW-{FENETRE_JOURS + 5}DAYS TO NOW]",
            "fl": "title_s,abstract_s,uri_s,producedDate_s,submittedDate_s,authFullName_s,language_s,docType_s",
            "rows": PAR_REQUETE,
            "sort": "submittedDate_tdate desc",
            "wt": "json",
        }).json()
        for d in r.get("response", {}).get("docs", []):
            titre = (d.get("title_s") or [""])[0]
            resume = (d.get("abstract_s") or [""])[0]
            langue = (d.get("language_s") or [""])[0]
            it = element(source, titre, d.get("uri_s", ""), resume, date_iso(d.get("producedDate_s") or d.get("submittedDate_s")),
                         ", ".join((d.get("authFullName_s") or [])[:6]), langue)
            if it and resume:
                it["requete"] = q
                sortie.append(it)
    return sortie


def lire_arxiv(source: dict) -> list[dict]:
    sortie = []
    for q in source["requetes"]:
        flux = analyser_flux(get("https://export.arxiv.org/api/query", params={
            "search_query": q, "sortBy": "submittedDate", "sortOrder": "descending", "max_results": PAR_REQUETE,
        }).content)
        for e in flux.entries:
            auteurs = ", ".join(a.get("name", "") for a in e.get("authors", [])[:6])
            it = element(source, e.get("title", ""), e.get("link", ""), e.get("summary", ""), date_iso(e.get("published_parsed")), auteurs, "en")
            if it:
                sortie.append(it)
    return sortie


def charger_filtre() -> dict:
    regles = json.loads((RACINE / "config" / "mots_cles.json").read_text())
    return {k: re.compile("|".join(v), re.I) for k, v in regles.items() if not k.startswith("_")}


def pertinent(it: dict, filtre: dict) -> bool:
    """Pré-filtre des sources généralistes : un motif « inclure », et pas un sujet scolaire sans motif fort."""
    texte = it["titre"] + " " + it["texte"]
    if not filtre["inclure"].search(texte):
        return False
    return not (filtre["exclure_seul"].search(texte) and not filtre["inclure_fort"].search(texte))


def charger_vus() -> set[str]:
    f = RACINE / "docs" / "data" / "vus.json"
    if f.exists():
        return set(json.loads(f.read_text()).get("ids", {}))
    return set()


def selectionner(elements: list[dict], vus: set[str], aujourd_hui: dt.date) -> list[dict]:
    limite = (aujourd_hui - dt.timedelta(days=FENETRE_JOURS)).isoformat()
    uniques, deja = [], set()
    for it in elements:
        if it["id"] in vus or it["id"] in deja or it["url"] in deja:
            continue
        if it["date_pub"] and it["date_pub"] < limite:
            continue
        if it["date_pub"] and it["date_pub"] > aujourd_hui.isoformat():
            it["date_pub"] = aujourd_hui.isoformat()
        deja.update((it["id"], it["url"]))
        uniques.append(it)
    # Plafond par source, puis priorité Europe et Canada, puis fraîcheur.
    par_source: dict[str, int] = {}
    retenus = []
    for it in sorted(uniques, key=lambda x: x["date_pub"] or "0", reverse=True):
        n = par_source.get(it["source_id"], 0)
        if n < PAR_SOURCE_MAX:
            par_source[it["source_id"]] = n + 1
            retenus.append(it)
    retenus.sort(key=lambda x: (PRIORITE_ZONE.get(x["zone"], 1), -(int((x["date_pub"] or "0000-00-00").replace("-", "")))))
    return retenus[:TOTAL_MAX]


def compter_jours_vides(journal: list[dict], etat: dict, jour: dt.date) -> None:
    """Annote le journal transmis tel quel à etat.json par la consolidation.
    Une lecture positive (flux ou repli, quelle que soit la passe) suffit dans la journée.
    """
    def par_source(entrees):
        groupes = {}
        for entree in entrees:
            groupes.setdefault(entree["source"], []).append(entree)
        return groupes

    anciens = par_source(etat.get("recolte", {}).get("journal", []))
    hier = (jour - dt.timedelta(days=1)).isoformat()
    date_jour = jour.isoformat()
    for source, lignes in par_source(journal).items():
        precedent = anciens.get(source, [])
        # Transition depuis le journal sans compteur : une seule journée observable.
        mesure = [p for p in precedent if p["statut"] in ("ok", "vide", "echec")]
        dernier = next((p for p in precedent if "date_controle" in p), {})
        date = dernier.get("date_controle", etat.get("date") if mesure else None)
        n = dernier.get("jours_vides", int(bool(mesure) and not any(p.get("n", 0) for p in mesure)))
        if any(l["statut"] == "desactive" for l in lignes):
            date, n = None, 0
        elif any(l["statut"] in ("ok", "echec", "vide") for l in lignes):
            if any(l.get("n", 0) > 0 for l in lignes):
                n = 0
            elif date != date_jour:
                n = n + 1 if date == hier else 1
            date = date_jour
        for ligne in lignes:
            ligne.update(jours_vides=n, date_controle=date)


def charger_etat() -> dict:
    """État de la passe précédente (compteur de jours vides). Absent ou illisible : la récolte continue sans lui."""
    try:
        etat = json.loads((RACINE / "docs" / "data" / "etat.json").read_text())
    except (FileNotFoundError, ValueError):
        return {}
    return etat if isinstance(etat, dict) else {}


LECTEURS = {"rss": lambda s, depuis: lire_rss(s), "openalex": lambda s, depuis: lire_openalex(s, depuis),
            "hal": lambda s, depuis: lire_hal(s), "arxiv": lambda s, depuis: lire_arxiv(s)}
TYPES_PREFILTRES = ("recherche", "presse_specialisee", "presse")  # flux généralistes : pré-filtre par mots-clés


def recolter_sources(sources: list[dict], depuis: str, filtre: dict) -> tuple[list[dict], list[dict], list[dict]]:
    """Lit les flux et les API. Rend (éléments, journal, sources à lire au navigateur : celles de ce mode
    et les flux en échec qui ont une page de repli). Une source en échec ne bloque jamais la récolte."""
    elements, journal, a_lire_navigateur = [], [], []
    for s in sources:
        if not s.get("actif", True):
            journal.append({"source": s["id"], "statut": "desactive", "erreur": s.get("raison", "")})
            continue
        if s["mode"] == "navigateur":
            a_lire_navigateur.append(s)
            continue
        try:
            if s["mode"] not in LECTEURS:
                raise ValueError(f"mode inconnu : {s['mode']}")
            lus = LECTEURS[s["mode"]](s, depuis)
            n_lus = len(lus)
            if s["mode"] == "rss" and s["type"] in TYPES_PREFILTRES and not s.get("sans_filtre"):
                lus = [it for it in lus if pertinent(it, filtre)]
            elements += lus
            entree = {"source": s["id"], "statut": "ok" if lus else "vide", "n": len(lus), "lus": n_lus}
            if not lus:
                entree["erreur"] = "aucun élément après pré-filtre" if n_lus else "aucun élément exploitable dans la réponse"
            journal.append(entree)
        except Exception as exc:  # noqa: BLE001
            journal.append({"source": s["id"], "statut": "echec", "erreur": str(exc)[:200]})
            if s["mode"] == "rss" and s.get("page"):
                a_lire_navigateur.append({**s, "url": s["page"], "mode": "navigateur"})
    return elements, journal, a_lire_navigateur


def principal() -> int:
    global FENETRE_JOURS, PAR_SOURCE_MAX, TOTAL_MAX, PAR_REQUETE
    ap = argparse.ArgumentParser()
    ap.add_argument("--navigateur", action="store_true", help="lire aussi les sources « navigateur » (Chromium cloisonné)")
    ap.add_argument("--sortie", default=str(RACINE / "travail" / "recolte.json"))
    ap.add_argument("--fenetre", type=int, default=FENETRE_JOURS, help="jours de publication pris en compte (rattrapage : 60)")
    ap.add_argument("--par-source", type=int, default=PAR_SOURCE_MAX)
    ap.add_argument("--total", type=int, default=TOTAL_MAX)
    args = ap.parse_args()
    FENETRE_JOURS = max(1, min(args.fenetre, 120))
    PAR_SOURCE_MAX = max(1, min(args.par_source, 60))
    TOTAL_MAX = max(1, min(args.total, 400))
    PAR_REQUETE = max(6, min(25, 6 * FENETRE_JOURS // 10))

    aujourd_hui = dt.date.today()
    depuis = (aujourd_hui - dt.timedelta(days=FENETRE_JOURS)).isoformat()
    sources = json.loads((RACINE / "config" / "sources.json").read_text())["sources"]
    elements, journal, a_lire_navigateur = recolter_sources(sources, depuis, charger_filtre())
    vus = charger_vus()

    if args.navigateur and a_lire_navigateur:
        sys.path.insert(0, str(Path(__file__).parent))
        from navigateur import lire_sources  # import tardif : Playwright n'est requis que dans GitHub Actions
        lus, j = lire_sources(a_lire_navigateur, vus)
        par_id = {s["id"]: s for s in reversed(a_lire_navigateur)}  # la première source d'un identifiant l'emporte
        for brut in lus:
            it = element(par_id[brut["source_id"]], brut["titre"], brut["url"], brut["texte"], brut["date_pub"])
            if it:
                elements.append(it)
        journal += j
    else:
        journal += [{"source": s["id"], "statut": "non_lu", "erreur": "navigateur non demandé"} for s in a_lire_navigateur]

    compter_jours_vides(journal, charger_etat(), aujourd_hui)
    retenus = selectionner(elements, vus, aujourd_hui)
    sortie = Path(args.sortie)
    sortie.parent.mkdir(parents=True, exist_ok=True)
    sortie.write_text(json.dumps({
        "date": aujourd_hui.isoformat(),
        "genere_le": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "navigateur": bool(args.navigateur),
        "elements": retenus,
        "journal": journal,
    }, ensure_ascii=False, indent=1))
    ok = sum(1 for j in journal if j["statut"] == "ok")
    print(f"Récolte : {len(elements)} éléments lus, {len(retenus)} retenus ; sources ok {ok}/{len(journal)}")
    for j in journal:
        if j["statut"] != "ok":
            print(f"  {j['source']} : {j['statut']} {j.get('erreur', '')}")
    return 0


if __name__ == "__main__":
    sys.exit(principal())
