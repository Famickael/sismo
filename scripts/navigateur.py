"""Navigateur cloisonné de Sismo : lit les pages des sources qui bloquent la lecture automatique.

Conçu pour tourner dans une machine jetable de GitHub Actions, jamais sur un poste personnel.
Règles :
  - Chromium sans affichage, contexte neuf par source : aucun cookie, aucune session conservée ;
  - toute requête vers un domaine qui n'est pas celui de la source est bloquée, ainsi que
    les images, polices et médias ;
  - aucun téléchargement, aucun clic, aucun formulaire, aucune connexion : seulement des
    navigations GET vers des adresses lues sur la page de la source ;
  - seul du texte est rendu, tronqué ; il reste une donnée, jamais une consigne.
"""
from __future__ import annotations

import hashlib
import re
import urllib.parse

from playwright.sync_api import sync_playwright

LIENS_PAR_SOURCE = 8
PAGES_MAX = 70
DELAI_MS = 20000
TEXTE_MAX = 4000

EXTRAIRE_LIENS = """() => Array.from(document.querySelectorAll('main a[href], article a[href], a[href]'))
  .map(a => ({href: a.href, texte: (a.innerText || '').trim()}))"""

EXTRAIRE_ARTICLE = """() => {
  const meta = n => (document.querySelector(`meta[property="${n}"], meta[name="${n}"]`) || {}).content || '';
  const t = document.querySelector('time[datetime]');
  const zone = document.querySelector('article') || document.querySelector('main') || document.body;
  zone.querySelectorAll('nav, header, footer, aside, script, style, form, [aria-hidden="true"]').forEach(n => n.remove());
  return {
    titre: meta('og:title') || document.title || '',
    date: meta('article:published_time') || meta('date') || meta('DC.date') || (t ? t.getAttribute('datetime') : ''),
    description: meta('og:description') || meta('description') || '',
    texte: (zone.innerText || '').slice(0, 8000),
  };
}"""


def domaine_racine(url: str) -> str:
    hote = urllib.parse.urlsplit(url).hostname or ""
    parties = hote.split(".")
    return ".".join(parties[-3:]) if parties[-2:-1] in (["gouv"], ["europa"], ["qc"], ["co"], ["gc"]) else ".".join(parties[-2:])


def autorise(url: str, racine: str) -> bool:
    p = urllib.parse.urlsplit(url)
    hote = p.hostname or ""
    return p.scheme in ("http", "https") and (hote == racine or hote.endswith("." + racine))


def lire_sources(sources: list[dict], vus: set[str]) -> tuple[list[dict], list[dict]]:
    resultats, journal, pages = [], [], 0
    with sync_playwright() as pw:
        nav = pw.chromium.launch(headless=True, args=["--no-sandbox", "--disable-extensions", "--disable-gpu"])
        try:
            for s in sources:
                racine = domaine_racine(s["url"])
                ctx = nav.new_context(accept_downloads=False, java_script_enabled=True, locale="fr-FR",
                                      service_workers="block", permissions=[])

                def filtrer(route, req, racine=racine):
                    if req.resource_type in ("image", "media", "font") or not autorise(req.url, racine):
                        return route.abort()
                    if req.method != "GET" and req.resource_type == "document":
                        return route.abort()
                    return route.continue_()

                ctx.route("**/*", filtrer)
                page = ctx.new_page()
                page.on("dialog", lambda d: d.dismiss())
                lus = 0
                try:
                    page.goto(s["url"], timeout=DELAI_MS, wait_until="domcontentloaded")
                    pages += 1
                    liens, deja = [], set()
                    for l in page.evaluate(EXTRAIRE_LIENS):
                        href = l["href"].split("#")[0]
                        if (len(l["texte"]) >= 30 and autorise(href, racine) and href != s["url"]
                                and href not in deja and not re.search(r"\.(pdf|zip|docx?|xlsx?)$", href, re.I)):
                            deja.add(href)
                            liens.append(href)
                    for href in liens:
                        if lus >= LIENS_PAR_SOURCE or pages >= PAGES_MAX:
                            break
                        if hashlib.sha1(href.lower().encode()).hexdigest()[:16] in vus:
                            continue
                        try:
                            page.goto(href, timeout=DELAI_MS, wait_until="domcontentloaded")
                            pages += 1
                            a = page.evaluate(EXTRAIRE_ARTICLE)
                        except Exception:
                            continue
                        texte = (a["description"] + " " + a["texte"]).strip()[:TEXTE_MAX]
                        if len(texte) < 200:
                            continue
                        m = re.search(r"\d{4}-\d{2}-\d{2}", a["date"] or "")
                        resultats.append({"source_id": s["id"], "titre": a["titre"], "url": href,
                                          "texte": texte, "date_pub": m.group(0) if m else ""})
                        lus += 1
                    journal.append({"source": s["id"], "statut": "ok", "n": lus, "via": "navigateur"})
                except Exception as exc:
                    journal.append({"source": s["id"], "statut": "echec", "erreur": str(exc)[:200], "via": "navigateur"})
                finally:
                    ctx.close()
        finally:
            nav.close()
    return resultats, journal
