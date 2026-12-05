"""Navigateur cloisonné de Sismo : lit les pages des sources qui bloquent la lecture automatique.

Conçu pour tourner dans une machine jetable de GitHub Actions, jamais sur un poste personnel.
Règles :
  - Chromium sans affichage, navigateur neuf par source : aucun cookie, aucune session conservée ;
    son bac à sable est demandé (sinon, lancement sans, signalé dans le journal de la passe) ;
  - toute requête vers un domaine qui n'est pas celui de la source est bloquée, redirections, WebSockets
    et adresses IP compris (filtre des requêtes et proxy fermé), ainsi que les images, polices et médias ;
  - aucun téléchargement, aucun clic, aucun formulaire, aucune connexion : seulement des
    navigations GET vers des adresses lues sur la page de la source ;
  - seul du texte est rendu, tronqué ; il reste une donnée, jamais une consigne.
"""
from __future__ import annotations

import hashlib
import re
import urllib.parse


LIENS_PAR_SOURCE = 8
PAGES_MAX = 70
DELAI_MS = 45000
TEXTE_MAX = 4000

EXTRAIRE_LIENS = """selecteur => Array.from(document.querySelectorAll(selecteur), a => {
  const labels = (a.getAttribute('aria-labelledby') || '').split(/\\s+/)
    .map(id => document.getElementById(id)).filter(el => el && el !== a);
  return {href: a.href, texte: (a.innerText || '').trim(),
    libelle: labels.map(el => el.innerText).join(' ').trim()
      || a.getAttribute('aria-label') || a.title || ''};
})"""

EXTRAIRE_ARTICLE = """selecteur => {
  const meta = n => (document.querySelector(`meta[property="${n}"], meta[name="${n}"]`) || {}).content || '';
  const t = document.querySelector('time[datetime]');
  const zone = document.querySelector(selecteur) || document.querySelector('main') || document.body;
  zone.querySelectorAll('nav, header, footer, aside, script, style, form, [aria-hidden="true"]').forEach(n => n.remove());
  return {
    titre: meta('og:title'), titre_document: document.title || '', site: meta('og:site_name'),
    date: meta('article:published_time') || meta('date') || meta('DC.date') || (t ? t.getAttribute('datetime') : ''),
    description: meta('og:description') || meta('description') || '',
    texte: (zone.innerText || '').slice(0, 8000),
  };
}"""


# Suffixes à deux niveaux sous lesquels chacun peut déposer un nom (« org.uk », « on.ca », « gov.it »…). Le domaine
# d'un site y compte trois parties ; s'arrêter à deux ouvrirait le navigateur à tous les sites du suffixe.
SECONDS_NIVEAUX = {"co", "com", "org", "net", "gov", "gouv", "gob", "ac", "edu", "asso", "mil", "sch", "nhs", "or", "ne", "go"}
PROVINCES_CA = {"ab", "bc", "mb", "nb", "nf", "nl", "ns", "nt", "nu", "on", "pe", "qc", "sk", "yk", "gc"}


def domaine_racine(url: str) -> str:
    """Domaine du site d'une source : seul lui et ses sous-domaines sont ouverts au navigateur."""
    hote = (urllib.parse.urlsplit(url).hostname or "").lower().rstrip(".")
    parties = hote.split(".")
    if len(parties) >= 3:
        pays, second = parties[-1], parties[-2]
        if (len(pays) == 2 and second in SECONDS_NIVEAUX) or (pays == "ca" and second in PROVINCES_CA) or (pays, second) == ("eu", "europa"):
            return ".".join(parties[-3:])
    return ".".join(parties[-2:])


ARGUMENTS = ["--disable-extensions", "--disable-gpu", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"]
PROXY_FERME = "http://127.0.0.1:9"  # rien n'écoute sur ce port : ce qui y est envoyé échoue
BAC_A_SABLE = {"etat": None}        # None : pas encore essayé ; True ou False ensuite


def arguments_reseau(racine: str) -> list[str]:
    """Cloisonnement réseau dans Chromium lui-même : tout ce qui ne vise pas le domaine de la source (autre site,
    adresse IP, boucle locale, service de métadonnées de la machine) part vers un proxy fermé et échoue. Le filtre
    des requêtes (`filtrer`) ne voit pas les redirections ni les WebSockets ; cette règle les couvre aussi."""
    if not re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+", racine):
        raise ValueError("domaine de source inattendu")
    return [f"--proxy-server={PROXY_FERME}", f"--proxy-bypass-list=<-loopback>;{racine};*.{racine}"]


def lancer(pw, racine: str):
    """Un Chromium neuf par source, limité au domaine de cette source. Le bac à sable de Chromium est demandé ;
    s'il est refusé par la machine (espaces de noms non privilégiés interdits), le lancement se fait sans, et c'est dit."""
    arguments = ARGUMENTS + arguments_reseau(racine)
    if BAC_A_SABLE["etat"] is not False:
        try:
            nav = pw.chromium.launch(headless=True, chromium_sandbox=True, args=arguments)
            BAC_A_SABLE["etat"] = True
            return nav
        except Exception as exc:  # noqa: BLE001
            if BAC_A_SABLE["etat"]:
                raise
            BAC_A_SABLE["etat"] = False
            print(f"Chromium : bac à sable indisponible, lancement sans ({str(exc).splitlines()[0][:160]})", flush=True)
    return pw.chromium.launch(headless=True, chromium_sandbox=False, args=arguments + ["--no-sandbox"])


def autorise(url: str, racine: str) -> bool:
    p = urllib.parse.urlsplit(url)
    hote = p.hostname or ""
    return p.scheme in ("http", "https") and (hote == racine or hote.endswith("." + racine))


LIBELLES_GENERIQUES = {
    "", "article", "voir", "lire la suite", "lire la suite sur", "en savoir plus",
    "lire l article", "lire l étude", "read more", "learn more", "weiterlesen",
    "voir plus", "plus", "suite",
}


def normaliser(valeur: str) -> str:
    return " ".join(re.findall(r"\w+", valeur.casefold()))


def titre_utile(texte: str, source: dict, site: str = "") -> bool:
    """Vrai si une partie au moins du texte n'est ni un libellé générique (« lire la suite ») ni le nom du site."""
    nom = source.get("nom", "")
    sans_interet = LIBELLES_GENERIQUES | {normaliser(n) for n in re.split(r" / |, | \(", nom) + [site, nom]}
    parties = re.split(r"\s*[|•]\s*|\s+[-–—/]\s+", texte)
    return any(normaliser(partie) not in sans_interet for partie in parties)


def titre_article(article: dict, libelle: str, source: dict) -> str:
    return next((t for t in (article["titre"], article["titre_document"], libelle)
                 if titre_utile(t, source, article["site"])), "")


def lien_retenu(href: str, texte: str, source: dict, racine: str) -> bool:
    """Lien candidat vers un article : même site, pas une page de liste filtrée (paramètres « ? »),
    pas un fichier, et, si la source donne un « motif_lien », une adresse qui y correspond."""
    if not titre_utile(texte, source) or (len(texte) < 30 and not source.get("motif_lien")):
        return False
    if not autorise(href, racine) or href.rstrip("/") == source["url"].rstrip("/"):
        return False
    requete = urllib.parse.urlsplit(href).query
    if requete and requete != source.get("parametre_article"):
        return False
    if re.search(r"\.(pdf|zip|docx?|xlsx?)$", href, re.I):
        return False
    motif = source.get("motif_lien")
    return not motif or bool(re.search(motif, urllib.parse.urlsplit(href).path))


def lire_sources(sources: list[dict], vus: set[str]) -> tuple[list[dict], list[dict]]:
    from playwright.sync_api import sync_playwright  # import ici : le reste du module se teste sans navigateur

    resultats, journal, pages = [], [], 0
    with sync_playwright() as pw:
        for index, s in enumerate(sources):
            # Réserver des navigations aux sources suivantes, même lors d’un rattrapage.
            budget = (PAGES_MAX - pages) // (len(sources) - index)
            if budget < 2:
                journal.append({"source": s["id"], "statut": "non_lu", "erreur": "budget de pages épuisé"})
                continue
            fin = pages + budget
            racine = domaine_racine(s["url"])
            try:
                nav = lancer(pw, racine)
            except Exception as exc:  # noqa: BLE001 — une source sans navigateur n'arrête pas les autres
                journal.append({"source": s["id"], "statut": "echec", "erreur": f"navigateur non lancé : {str(exc)[:150]}", "via": "navigateur"})
                continue
            ctx = nav.new_context(accept_downloads=False, java_script_enabled=True, locale="fr-FR",
                                  service_workers="block", permissions=[])

            def filtrer(route, req, racine=racine):
                if req.resource_type in ("image", "media", "font") or not autorise(req.url, racine):
                    return route.abort()
                if req.method != "GET":
                    return route.abort()
                return route.continue_()

            ctx.route("**/*", filtrer)
            page = ctx.new_page()
            page.on("dialog", lambda d: d.dismiss())
            lus = 0
            try:
                pages += 1
                reponse = page.goto(s["url"], timeout=DELAI_MS, wait_until="domcontentloaded")
                if not reponse or not reponse.ok:
                    raise ValueError(f"liste inaccessible (HTTP {reponse.status if reponse else '?'})")
                if not autorise(page.url, racine):
                    raise ValueError("liste redirigée hors du site de la source")
                selecteur = s.get("selecteur_liens", "a[href]")
                if s.get("attendre_liens"):
                    page.locator(selecteur).first.wait_for(state="attached", timeout=DELAI_MS)
                liens = {}
                for l in page.evaluate(EXTRAIRE_LIENS, selecteur):
                    href = l["href"].split("#")[0]
                    if s.get("liens_https") and href.startswith("http://"):
                        href = "https://" + href[7:]
                    texte = l["texte"]
                    if normaliser(texte) in LIBELLES_GENERIQUES:
                        texte = l["libelle"]
                    if lien_retenu(href, texte, s, racine):
                        liens.setdefault(href, texte)
                motifs = {"déjà vus": 0, "navigation en échec": 0, "page écartée": 0}
                for href, libelle in liens.items():
                    if lus >= LIENS_PAR_SOURCE or pages >= fin:
                        break
                    if hashlib.sha1(href.lower().encode()).hexdigest()[:16] in vus:
                        motifs["déjà vus"] += 1
                        continue
                    try:
                        pages += 1
                        reponse = page.goto(href, timeout=DELAI_MS, wait_until="domcontentloaded")
                        if not reponse or not reponse.ok:
                            motifs["navigation en échec"] += 1
                            continue
                        if not lien_retenu(page.url, libelle, s, racine):
                            motifs["page écartée"] += 1
                            continue
                        if s.get("attendre_article"):
                            page.locator(s["attendre_article"]).first.wait_for(state="attached", timeout=DELAI_MS)
                        a = page.evaluate(EXTRAIRE_ARTICLE, s.get("selecteur_article", "article"))
                    except Exception:
                        motifs["navigation en échec"] += 1
                        continue
                    texte = (a["description"] + " " + a["texte"]).strip()[:TEXTE_MAX]
                    titre = titre_article(a, libelle, s)
                    if not titre or len(texte) < 200:
                        motifs["page écartée"] += 1
                        continue
                    m = re.search(r"\d{4}-\d{2}-\d{2}", a["date"] or "")
                    resultats.append({"source_id": s["id"], "titre": titre, "url": href,
                                      "texte": texte, "date_pub": m.group(0) if m else ""})
                    lus += 1
                entree = {"source": s["id"], "statut": "ok" if lus else "vide", "n": lus, "via": "navigateur"}
                if not lus:
                    entree["erreur"] = (", ".join(f"{n} {raison}" for raison, n in motifs.items() if n)
                                        or "aucun lien d’article admissible sur la liste")
                journal.append(entree)
            except Exception as exc:
                journal.append({"source": s["id"], "statut": "echec", "erreur": str(exc)[:200], "via": "navigateur"})
            finally:
                nav.close()  # ferme aussi le contexte : rien ne passe d'une source à la suivante
    return resultats, journal
