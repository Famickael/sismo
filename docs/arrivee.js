/* Sismo : arrivée depuis le portail innovation et retour vers lui (même script que les autres modules). Le portail fait glisser son bloc marine vers la
   droite en laissant son logo ; Sismo garde ce bandeau (logo du portail à gauche, bloc de Sismo),
   et son contenu apparaît en descendant. Un clic sur le logo du portail fait le chemin inverse. */
(function () {
  "use strict";
  /* Au départ du module, on note l'heure : l'accueil du portail ne rejoue pas son animation de lancement. */
  window.addEventListener("pagehide", function () { try { sessionStorage.setItem("ei-portail-depart", String(Date.now())); } catch (e) {} });
  var h = document.documentElement, depart = 0;
  var reduit = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  /* Retour au portail par son logo : le bloc marine se redécale et reprend le nom du portail avant de changer de page. */
  function preparerRetour() {
    var lien = document.querySelector(".retour-portail"), bloc = document.querySelector(".retour-portail + .marque");
    if (!lien || !bloc) return;
    var mot = document.createElement("span");
    mot.className = "mot-portail"; mot.setAttribute("aria-hidden", "true"); mot.textContent = "portail innovation";
    bloc.appendChild(mot);
    lien.addEventListener("click", function (e) {
      if (reduit || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      var cible = mot.offsetLeft + mot.offsetWidth + 26.4; /* marges du bloc marine du portail */
      bloc.style.width = bloc.getBoundingClientRect().width + "px";
      void bloc.offsetWidth;
      h.classList.add("retour"); lien.classList.add("allume"); try { sessionStorage.setItem("ei-portail-ampoule", String(Date.now())); } catch (e2) {} /* le portail garde l'ampoule allumée à l'arrivée */
      bloc.style.width = cible + "px";
      setTimeout(function () { location.href = lien.href; }, 780);
    });
    window.addEventListener("pageshow", function () { h.classList.remove("retour"); lien.classList.remove("allume"); bloc.style.width = ""; });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", preparerRetour); else preparerRetour();
  try { depart = Number(sessionStorage.getItem("ei-portail-ouverture") || 0); sessionStorage.removeItem("ei-portail-ouverture"); } catch (e) { return; }
  if (Date.now() - depart > 6000) return;
  if (reduit) return;
  h.classList.add("arrivee");
  function suite() {
    /* L'état de départ reste affiché un court instant, pour que l'œil retrouve le bandeau qu'il vient de quitter. */
    setTimeout(function () {
      h.classList.add("arrivee-fin");
      setTimeout(function () { h.classList.remove("arrivee", "arrivee-fin"); }, 900);
    }, 160);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", suite); else suite();
})();
