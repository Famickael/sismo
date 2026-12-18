/* Arrivée depuis le portail innovation. Le portail fait glisser son bloc marine vers la droite en
   laissant son logo ; Sismo reprend ce mouvement là où il s'est arrêté et ramène son propre bloc à
   sa place, pendant que le contenu apparaît en fondu. Sans effet si l'on n'arrive pas du portail. */
(function () {
  "use strict";
  /* Au départ, on note l'heure : l'accueil du portail ne rejoue pas son animation de lancement. */
  window.addEventListener("pagehide", function () { try { sessionStorage.setItem("ei-portail-depart", String(Date.now())); } catch (e) {} });
  var h = document.documentElement, depart = 0;
  try { depart = Number(sessionStorage.getItem("ei-portail-ouverture") || 0); sessionStorage.removeItem("ei-portail-ouverture"); } catch (e) { return; }
  if (Date.now() - depart > 6000) return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  h.classList.add("arrivee");
  function suite() {
    setTimeout(function () {
      h.classList.add("arrivee-fin");
      setTimeout(function () { h.classList.remove("arrivee", "arrivee-fin"); }, 900);
    }, 160);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", suite); else suite();
})();
