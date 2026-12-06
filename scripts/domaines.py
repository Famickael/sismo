"""Domaine d'un site, commun au navigateur (domaines autorisés) et à la consolidation (origines indépendantes de l'écho)."""
from __future__ import annotations

import urllib.parse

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
