// Sismo · interface. Aucune donnée n'est insérée comme HTML : tout passe par textContent.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

function el(tag, attrs = {}, enfants = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const e of [].concat(enfants)) if (e !== null && e !== undefined && e !== false) n.append(e instanceof Node ? e : document.createTextNode(String(e)));
  return n;
}
const ajouter = (parent, ...enfants) => parent.append(...enfants.filter((x) => x !== null && x !== undefined && x !== false));
const lienSur = (u) => { try { const p = new URL(u); return ['http:', 'https:'].includes(p.protocol) ? p.href : null; } catch { return null; } };
const dateFr = (d) => d ? new Date(d + (d.length === 10 ? 'T12:00:00' : '')).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
const dateCourte = (d) => d ? new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '';
const LANGUES = { fr: 'français', en: 'anglais', de: 'allemand', es: 'espagnol', it: 'italien', nl: 'néerlandais', pt: 'portugais', sv: 'suédois', da: 'danois', fi: 'finnois', no: 'norvégien', pl: 'polonais', multi: 'plusieurs langues' };
const langue = (c) => LANGUES[(c || '').toLowerCase()] || c || 'inconnue';

const etat = {
  signaux: [], sujets: {}, axes: {}, info: {}, taxo: {},
  filtres: { texte: '', periode: 90, pepites: false, divergences: false, verdict: new Set(), champ: new Set(), domaine: new Set(), objet: new Set(), zone: new Set(), axe: new Set(), langue: new Set(), impMin: 0, fiabMin: 0 },
  visibles: [],
};

/* ---------------- Chargement ---------------- */
async function charger() {
  const lire = async (f) => { const r = await fetch(`data/${f}?v=${Date.now().toString(36).slice(0, -3)}`); if (!r.ok) throw new Error(f); return r.json(); };
  try {
    const [s, a, i, t, y] = await Promise.all([lire('signaux.json'), lire('axes.json').catch(() => ({ axes: {} })), lire('etat.json').catch(() => ({})), lire('taxonomie.json'), lire('syntheses.json').catch(() => null)]);
    etat.syntheses = y;
    etat.signaux = s.signaux || []; etat.sujets = s.sujets || {}; etat.axes = a.axes || {}; etat.axesInfo = a; etat.info = i; etat.taxo = t;
  } catch (e) {
    $('#maj').textContent = 'Données indisponibles pour le moment.';
    return;
  }
  const maj = etat.info.maj ? new Date(etat.info.maj) : null;
  const n = `${etat.signaux.length} signaux`;
  $('#maj').replaceChildren(
    el('span', { class: 'maj-long', text: maj ? `Mis à jour le ${maj.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })} à ${maj.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · ${n}` : n }),
    el('span', { class: 'maj-court', 'aria-hidden': 'true', text: maj ? `${maj.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} · ${n}` : n }),
  );
  const l1 = etat.info.lectures?.l1?.modele, l2 = etat.info.lectures?.l2?.modele;
  if (l1) $('#nom-l1').textContent = `Claude (Anthropic, modèle ${l1})`;
  if (l2) $('#nom-l2').textContent = `Codex (OpenAI, modèle ${l2.replace(/^codex\s*/, '')})`;
  construireFiltres();
  construireAxes();
  construireJournal();
  construireSynthese();
  appliquer();
  majDefil();
}

/* ---------------- Filtres ---------------- */
function filtrer() {
  const f = etat.filtres;
  const limite = new Date(Date.now() - f.periode * 864e5).toISOString().slice(0, 10);
  const q = f.texte.trim().toLowerCase();
  const avec = (set, vals) => !set.size || [].concat(vals).some((v) => set.has(v));
  return etat.signaux.filter((s) =>
    s.date_detection >= limite &&
    (!f.pepites || s.pepite) &&
    (!f.divergences || (s.divergences || []).length) &&
    s.importance >= f.impMin && s.fiabilite >= f.fiabMin &&
    avec(f.verdict, s.verdict) && avec(f.champ, s.champ) && avec(f.domaine, s.domaine) && avec(f.objet, s.objet) &&
    avec(f.zone, s.zone) && avec(f.axe, s.axe || '—') && avec(f.langue, (s.origine.langue || '').toLowerCase()) &&
    (!q || [s.titre_fr, s.resume_fr, s.origine.titre, s.origine.source_nom, s.sujet_libelle, s.pays].join(' ').toLowerCase().includes(q))
  ).sort((a, b) => b.importance - a.importance || b.fiabilite - a.fiabilite);
}

function compter(cle) {
  const n = {};
  for (const s of etat.signaux) for (const v of [].concat(s[cle] ?? [])) n[v] = (n[v] || 0) + 1;
  return n;
}

function groupePuces(titre, cle, valeurs, couleur) {
  const g = el('fieldset', { class: 'groupe' }, [el('legend', { text: titre })]);
  const puces = el('div', { class: 'puces' });
  for (const [v, lib, nb] of valeurs) {
    const b = el('button', { type: 'button', class: 'puce', 'aria-pressed': String(etat.filtres[cle].has(v)) }, [
      couleur ? el('span', { class: 'rond', 'aria-hidden': 'true' }) : null, lib, nb !== undefined ? el('span', { class: 'nb', text: `(${nb})` }) : null,
    ]);
    if (couleur) b.firstChild.style.background = couleur(v);
    b.addEventListener('click', () => {
      const s = etat.filtres[cle];
      s.has(v) ? s.delete(v) : s.add(v);
      b.setAttribute('aria-pressed', String(s.has(v)));
      appliquer();
    });
    puces.append(b);
  }
  g.append(puces);
  return g;
}

function curseur(titre, cle) {
  const id = `f-${cle}`;
  const sortie = el('output', { for: id, text: etat.filtres[cle] });
  const entree = el('input', { type: 'range', id, min: 0, max: 90, step: 5, value: etat.filtres[cle] });
  entree.addEventListener('input', () => { etat.filtres[cle] = +entree.value; sortie.textContent = entree.value; appliquer(); });
  return el('div', { class: 'groupe curseur' }, [el('label', { for: id, class: 'etiquette', text: titre }), sortie, entree]);
}

function construireFiltres() {
  const c = $('#corps-filtres');
  c.replaceChildren();
  const t = etat.taxo, f = etat.filtres;
  const recherche = el('input', { type: 'search', class: 'recherche', id: 'f-texte', placeholder: 'Mot, source, pays…', value: f.texte });
  recherche.addEventListener('input', () => { f.texte = recherche.value; appliquer(); });
  c.append(el('div', { class: 'groupe' }, [el('label', { for: 'f-texte', class: 'etiquette', text: 'Rechercher' }), recherche]));

  const per = el('fieldset', { class: 'groupe' }, [el('legend', { text: 'Période de détection' })]);
  const seg = el('div', { class: 'puces' });
  for (const [j, lib] of [[7, '7 jours'], [30, '30 jours'], [90, '90 jours']]) {
    const b = el('button', { type: 'button', class: 'puce', 'aria-pressed': String(f.periode === j), text: lib });
    b.addEventListener('click', () => { f.periode = j; $$('button', seg).forEach((x) => x.setAttribute('aria-pressed', String(x === b))); appliquer(); });
    seg.append(b);
  }
  per.append(seg); c.append(per);

  const inter = (lib, cle) => {
    const i = el('input', { type: 'checkbox' }); i.checked = f[cle];
    i.addEventListener('change', () => { f[cle] = i.checked; appliquer(); });
    return el('label', { class: 'interrupteur' }, [i, el('span', { text: lib })]);
  };
  c.append(inter('Pépites seulement', 'pepites'), inter('Lectures divergentes seulement', 'divergences'));

  const nb = (cle) => compter(cle);
  const ord = (obj, n) => Object.entries(obj).map(([k, v]) => [k, typeof v === 'string' ? v : v.libelle, n[k] || 0]).filter((x) => x[2]);
  c.append(groupePuces('Verdict d\'innovation', 'verdict', ord(t.verdict, nb('verdict'))));
  c.append(groupePuces('Champ d\'application', 'champ', ord(t.champ, nb('champ')), (v) => t.champ[v].couleur));
  const axes = Object.entries(etat.axes).filter(([, a]) => ['emergent', 'etabli'].includes(a.statut));
  if (axes.length) {
    const n = nb('axe');
    c.append(groupePuces('Axes', 'axe', axes.map(([k, a]) => [k, `${a.libelle}${a.statut === 'emergent' ? ' (émergent)' : ''}`, n[k] || 0])));
  }
  c.append(groupePuces('Domaine de connaissance', 'domaine', ord(t.domaine, nb('domaine'))));
  c.append(groupePuces('Objet', 'objet', ord(t.objet, nb('objet'))));
  c.append(groupePuces('Zone du terrain étudié', 'zone', ord(t.zone, nb('zone'))));
  const nl = {}; for (const s of etat.signaux) { const l = (s.origine.langue || '').toLowerCase(); if (l) nl[l] = (nl[l] || 0) + 1; }
  c.append(groupePuces('Langue d\'origine', 'langue', Object.entries(nl).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, langue(k), n])));
  c.append(curseur('Importance minimale', 'impMin'), curseur('Fiabilité minimale', 'fiabMin'));

  const raz = el('button', { type: 'button', class: 'bouton-texte', text: 'Réinitialiser' });
  raz.addEventListener('click', () => {
    Object.assign(f, { texte: '', periode: 90, pepites: false, divergences: false, impMin: 0, fiabMin: 0 });
    for (const k of ['verdict', 'champ', 'domaine', 'objet', 'zone', 'axe', 'langue']) f[k].clear();
    construireFiltres(); appliquer();
  });
  c.append(el('div', { class: 'resultat-filtres' }, [el('span', { id: 'nb-resultats', 'aria-live': 'polite' }), raz]));
}

function nbFiltresActifs() {
  const f = etat.filtres;
  return ['verdict', 'champ', 'domaine', 'objet', 'zone', 'axe', 'langue'].reduce((n, k) => n + f[k].size, 0)
    + (f.texte ? 1 : 0) + (f.pepites ? 1 : 0) + (f.divergences ? 1 : 0) + (f.impMin ? 1 : 0) + (f.fiabMin ? 1 : 0) + (f.periode !== 90 ? 1 : 0);
}

function appliquer() {
  etat.visibles = filtrer();
  const n = nbFiltresActifs(), cpt = $('#compteur-filtres');
  cpt.hidden = !n; cpt.textContent = n;
  const r = $('#nb-resultats');
  if (r) r.textContent = etat.visibles.length > 1 ? `${etat.visibles.length} signaux affichés` : `${etat.visibles.length} signal affiché`;
  dessiner();
}

/* ---------------- Mosaïque ---------------- */
const CHAMP_COURT = { formation_adultes: 'Formation', accompagnement: 'Accompagnement', travail_changement: 'Travail', emploi_insertion: 'Emploi' };
const SVG = 'http://www.w3.org/2000/svg';
function icone(d, cls) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', cls);
  const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); s.append(p);
  return s;
}
const ONDE = 'M2 12h3l3-8 4 16 3-8h7';

// Texte marine ou blanc selon la clarté de la couleur du champ (contraste suffisant sur l'étiquette).
function texteSur(hex) {
  const n = parseInt(hex.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return L > 0.18 ? '#111156' : '#FFFFFF';
}
function couleurs(s) {
  const c = etat.taxo.champ?.[s.champ_principal]?.couleur || '#4EB3C5';
  return { teinte: c, claire: `color-mix(in srgb, ${c} 16%, white)`, sur: texteSur(c) };
}

// Jauge de fiabilité : 5 barres croissantes, remplies selon la note (sur 100).
function jauge(fiab) {
  const n = Math.max(0, Math.min(5, Math.round(fiab / 20)));
  const j = el('span', { class: `c-jauge niveau-${n}`, title: `Fiabilité ${fiab}/100` });
  for (let i = 0; i < 5; i++) j.append(el('span', { class: i < n ? 'plein' : '' }));
  return j;
}

function carreau(s) {
  const c = couleurs(s);
  const verdict = etat.taxo.verdict?.[s.verdict] || s.verdict;
  const champ = etat.taxo.champ?.[s.champ_principal]?.libelle || '';
  const b = el('button', {
    type: 'button', class: `carreau${s.pepite ? ' pepite' : ''}`, 'data-id': s.id,
    'aria-label': `${s.titre_fr}. ${champ}. Importance ${s.importance}, fiabilité ${s.fiabilite}, écho ${s.echo}. ${verdict}.${s.pepite ? ' Pépite.' : ''}`,
  }, [
    el('span', { class: 'c-haut', 'aria-hidden': 'true' }, [
      el('span', { class: 'c-champ', text: CHAMP_COURT[s.champ_principal] || champ }),
      el('span', { class: `puce-verdict ${s.verdict}`, text: verdict }),
      (s.divergences || []).length ? el('span', { class: 'puce-div', title: 'Lectures divergentes', text: '≠' }) : null,
      s.pepite ? el('span', { class: 'c-pepite', text: 'Pépite' }) : null,
    ]),
    el('span', { class: 'c-titre', 'aria-hidden': 'true', text: s.titre_fr }),
    el('span', { class: 'c-resume', 'aria-hidden': 'true', text: s.resume_fr }),
    el('span', { class: 'c-bas', 'aria-hidden': 'true' }, [
      el('span', { class: 'c-source', text: [s.origine.source_nom, s.pays].filter(Boolean).join(' · ') }),
      jauge(s.fiabilite),
      el('span', { class: 'c-echo', title: `Écho : ${s.echo} origine(s) indépendante(s)` }, [icone(ONDE, 'i-onde'), el('span', { text: String(s.echo) })]),
    ]),
  ]);
  b.style.setProperty('--teinte', c.teinte);
  b.style.setProperty('--teinte-claire', c.claire);
  b.style.setProperty('--sur-teinte', c.sur);
  b.title = s.titre_fr;
  b.addEventListener('click', (e) => { e.stopPropagation(); ouvrirSignal(s.id, b); });
  return b;
}

const PUNAISE = 'M9 3h6l-1 6 4 4H6l4-4zM12 13v8';
// Case de la mosaïque : le carreau et son épingle « à lire plus tard », qui le range à droite sans l'ouvrir.
function caseCarreau(s) {
  const b = carreau(s);
  const ep = el('button', { type: 'button', class: 'c-ranger', 'aria-pressed': 'false', 'aria-label': `À lire plus tard : ${s.titre_fr}`, title: 'À lire plus tard : ranger sur le côté' }, [icone(PUNAISE, 'i-punaise')]);
  ep.addEventListener('click', (e) => { e.stopPropagation(); basculerRangement(s.id, b); });
  return el('div', { class: 'case', 'data-id': s.id }, [b, ep]);
}

// Mosaïque proportionnelle en bande horizontale : algorithme « squarified » à hauteur fixe.
function disposer(valeurs, H, Lmax) {
  if (!valeurs.length) return { cases: [], largeur: 0 };
  const GAP = innerWidth <= 640 ? 8 : 14;
  // Aire divisée par deux chaque fois que l'importance baisse de 8 points : les écarts restent lisibles.
  // Échelle : les signaux les plus importants (une douzaine sur grand écran) remplissent le premier écran.
  const max = Math.max(...valeurs);
  const v = valeurs.map((x) => Math.pow(2, (x - max) / 8));
  const parEcran = Math.max(3, Math.min(14, Math.round((H * Lmax) / (190 * 150))));
  const somme = v.slice(0, parEcran).reduce((a, b) => a + b, 0);
  const k = Math.min((H * Lmax * 0.92) / somme, (H * Math.min(H, Lmax * 0.85)) / v[0]);
  const minA = Math.min(112 * 82, (H * Lmax) / 4);
  const aires = v.map((x) => Math.max(x * k, minA));
  const pire = (col) => {
    const s = col.reduce((a, b) => a + b, 0), w = s / H;
    return Math.max(...col.map((a) => { const h = a / w; return Math.max(w / h, h / w); }));
  };
  const colonnes = [];
  let col = [];
  for (const a of aires) {
    if (!col.length || pire([...col, a]) <= pire(col)) col.push(a);
    else { colonnes.push(col); col = [a]; }
  }
  if (col.length) colonnes.push(col);
  const cases = [];
  let x = 0, i = 0;
  for (const c of colonnes) {
    const w = c.reduce((a, b) => a + b, 0) / H;
    let y = 0;
    for (const a of c) {
      const h = a / w;
      cases.push({ i: i++, x, y, w: Math.max(w - GAP, 20), h: Math.max(h - GAP, 20) });
      y += h;
    }
    x += w;
  }
  return { cases, largeur: x };
}

function classeTaille(w, h) {
  const a = w * h;
  if (w >= 300 && h >= 240) return 't-xl';
  if (w >= 200 && h >= 160) return 't-l';
  if (a >= 150 * 110) return 't-m';
  if (a >= 105 * 80) return 't-s';
  return 't-xs';
}

function dessiner() {
  const mos = $('#mosaique'), liste = $('#liste'), vide = $('#vide');
  const modeListe = document.documentElement.classList.contains('mode-liste');
  const fil = !modeListe && estTelephone();
  vide.hidden = etat.visibles.length > 0;
  mos.hidden = modeListe || fil; liste.hidden = !(modeListe || fil);
  liste.classList.toggle('fil', fil);
  $('.axe-importance').hidden = modeListe || fil;
  if (modeListe || fil) {
    const items = etat.visibles.map((s, i) => {
      const w = caseCarreau(s);
      w.firstChild.classList.add(!fil ? 't-l' : i < 3 ? 'f-une' : i < 10 ? 'f-moyen' : 'f-compact');
      return el('li', {}, [w]);
    });
    if (fil && items.length) items.unshift(el('li', { class: 'fil-titre', 'aria-hidden': 'true', text: 'Les plus importants d\u2019abord' }));
    liste.replaceChildren(...items);
    marquerOuverts();
    return;
  }
  const style = getComputedStyle(mos);
  const H = mos.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const { cases, largeur } = disposer(etat.visibles.map((s) => s.importance), H, mos.clientWidth);
  const plan = el('div', { class: 'plan' });
  plan.style.width = `${Math.ceil(largeur)}px`;
  for (const c of cases) {
    const w = caseCarreau(etat.visibles[c.i]);
    Object.assign(w.style, { left: `${c.x}px`, top: `${c.y}px`, width: `${c.w}px`, height: `${c.h}px` });
    w.firstChild.classList.add(classeTaille(c.w, c.h));
    w.classList.add(classeTaille(c.w, c.h));
    plan.append(w);
  }
  mos.replaceChildren(plan);
  ajusterTitres(plan);
  marquerOuverts();
}

// Limite le titre et le résumé aux lignes entières qui tiennent dans le carreau (pas de ligne coupée).
function ajusterTitres(racine) {
  for (const b of racine.querySelectorAll('.carreau')) {
    const t = b.querySelector('.c-titre'), r = b.querySelector('.c-resume');
    const cs = getComputedStyle(b);
    const fixe = [...b.children]
      .filter((x) => x !== t && x !== r && getComputedStyle(x).display !== 'none')
      .reduce((h, x) => h + x.offsetHeight, 0);
    const gap = parseFloat(cs.rowGap) || 4;
    let reste = b.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - fixe - gap * 3;
    const lhT = parseFloat(getComputedStyle(t).lineHeight) || 16;
    const lt = Math.max(1, Math.min(6, Math.floor(reste / lhT)));
    t.style.webkitLineClamp = String(lt);
    reste -= Math.min(t.scrollHeight, lt * lhT) + gap;
    if (r && getComputedStyle(r).display !== 'none') {
      const lhR = parseFloat(getComputedStyle(r).lineHeight) || 14;
      const lr = Math.floor(reste / lhR);
      r.hidden = lr < 1;
      if (lr >= 1) r.style.webkitLineClamp = String(Math.min(lr, 8));
    }
  }
}

function marquerOuverts() {
  const courant = panneaux.ouvert.droite?.startsWith('signal-') ? panneaux.ouvert.droite.slice(7) : null;
  const ouverts = new Set(panneaux.signaux.map((x) => x.slice(7)));
  $$('.carreau').forEach((c) => {
    c.classList.toggle('ouvert', ouverts.has(c.dataset.id));
    c.classList.toggle('courant', c.dataset.id === courant);
    const ep = c.parentElement?.querySelector('.c-ranger');
    if (ep) { ep.setAttribute('aria-pressed', String(ouverts.has(c.dataset.id))); ep.title = ouverts.has(c.dataset.id) ? 'Retirer du côté' : 'À lire plus tard : ranger sur le côté'; }
  });
}

/* ---------------- Panneaux ---------------- */
// Un seul panneau ouvert par côté. Ouvrir un panneau réduit l'autre du même côté en languette ;
// la croix ferme pour de bon ; un clic à côté réduit (sauf panneau épinglé).
// Chaque apparition part de l'objet cliqué (languette ou carreau) et chaque disparition y retourne :
// une « doublure » prend la forme de l'objet de départ et se transforme jusqu'à celle d'arrivée.
const panneaux = {
  ouvert: { gauche: null, droite: null },
  epingles: new Set(),
  signaux: [], // languettes de signaux, dans l'ordre d'arrivée
  origine: {}, // id du panneau → id du carreau d'où il est parti
  dernierFocus: null,
};
const estTelephone = () => matchMedia('(max-width: 640px)').matches;
const cotePanneau = (id) => (id.startsWith('signal-') ? 'droite' : 'gauche');
const elPanneau = (id) => document.getElementById(`panneau-${id}`);
const DUREE_MORPH = 380;
const COURBE = 'cubic-bezier(.4, 0, .2, 1)';
const sansAnimation = () => document.documentElement.classList.contains('sans-animation') || matchMedia('(prefers-reduced-motion: reduce)').matches;

function visible(r) {
  return r && r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
}

// Transforme une doublure de la forme `de` (rectangle, couleur) à la forme `vers`.
// tete : hauteur de la bande marine (la languette est toute marine, le panneau n'en a que l'en-tête).
// contenu : copie du carreau, qui s'efface quand le carreau devient panneau (ou réapparaît au retour).
function morph(de, vers, contenu = null) {
  if (sansAnimation() || !visible(de.rect) || !visible(vers.rect)) return Promise.resolve();
  const d = el('div', { class: 'doublure', 'aria-hidden': 'true' }, [el('div', { class: 'doublure-tete' })]);
  if (contenu) {
    const c = contenu.noeud.cloneNode(true);
    c.removeAttribute('style'); c.removeAttribute('data-id'); c.removeAttribute('title');
    c.classList.remove('ouvert', 'attend');
    c.classList.add('doublure-carreau');
    Object.assign(c.style, { width: `${contenu.noeud.offsetWidth}px`, height: `${contenu.noeud.offsetHeight}px` });
    for (const k of ['--teinte', '--teinte-claire', '--sur-teinte']) c.style.setProperty(k, contenu.noeud.style.getPropertyValue(k));
    d.append(c);
    const vu = [{ opacity: 1 }, { opacity: 0, offset: 0.45 }, { opacity: 0 }];
    c.animate(contenu.sens === 'entree' ? vu.reverse().map((k, i) => ({ ...k, offset: [0, 0.55, 1][i] })) : vu, { duration: DUREE_MORPH, fill: 'forwards' });
  }
  document.body.append(d);
  const cadre = (f) => ({
    left: `${f.rect.left}px`, top: `${f.rect.top}px`, width: `${f.rect.width}px`, height: `${f.rect.height}px`,
    borderRadius: f.rayon, backgroundColor: f.fond, boxShadow: f.ombre || '0 10px 30px rgba(17,17,86,.22)',
  });
  const anim = d.animate([cadre(de), cadre(vers)], { duration: DUREE_MORPH, easing: COURBE, fill: 'forwards' });
  d.firstChild.animate([
    { height: `${de.tete}px`, backgroundColor: de.teinte || '#111156' },
    { height: `${vers.tete}px`, backgroundColor: vers.teinte || '#111156' },
  ], { duration: DUREE_MORPH, easing: COURBE, fill: 'forwards' });
  return anim.finished.catch(() => {}).then(() => d.remove());
}

const RAYON_PANNEAU = { gauche: '0 28px 8px 0', droite: '28px 0 0 8px' };
const accent = (n) => getComputedStyle(n).getPropertyValue('--accent').trim() || '#111156';
function formePanneau(p, cote) {
  const r = p.getBoundingClientRect();
  return { rect: r, rayon: estTelephone() ? '24px 24px 0 0' : RAYON_PANNEAU[cote], fond: '#FFFFFF', tete: p.querySelector('.panneau-tete').offsetHeight, teinte: accent(p) };
}
function formeLanguette(b, cote) {
  const r = b.getBoundingClientRect();
  // Couleur de repos de la languette (pas la valeur en cours de transition).
  const fond = accent(b);
  const rayon = estTelephone() && cote === 'gauche' ? '16px' : cote === 'gauche' ? '0 16px 16px 0' : '16px 0 0 16px';
  return { rect: r, rayon, fond, tete: r.height, teinte: fond, ombre: '0 4px 14px rgba(17,17,86,.25)' };
}
function formeCarreau(c) {
  return { rect: c.getBoundingClientRect(), rayon: '8px 8px 28px 8px', fond: '#FFFFFF', tete: 0, ombre: '0 5px 10px rgba(0,0,0,.12)' };
}
const carreauDe = (id) => (id.startsWith('signal-') ? $(`.carreau[data-id="${CSS.escape(id.slice(7))}"]`) : null);

function ouvrirPanneau(id, { focus = true, depuis = null } = {}) {
  const cote = cotePanneau(id);
  let actuel = panneaux.ouvert[cote];
  if (actuel === id) {
    if (!depuis?.classList.contains('carreau')) return;
    elPanneau(id).hidden = true; // rejouer : le panneau repart du carreau
    panneaux.ouvert[cote] = actuel = null;
  }
  if (actuel) reduire(actuel, { rendreFocus: false });
  const autre = cote === 'gauche' ? 'droite' : 'gauche';
  if (estTelephone() && panneaux.ouvert[autre]) reduire(panneaux.ouvert[autre], { rendreFocus: false });
  const p = elPanneau(id);
  panneaux.dernierFocus = document.activeElement;
  const lang = languetteDe(id);
  const de = depuis?.classList.contains('carreau') ? formeCarreau(depuis) : lang ? formeLanguette(lang, cote) : null;
  p.hidden = false;
  panneaux.ouvert[cote] = id;
  majLanguettes();
  marquerOuverts();
  const jeton = (p._jeton = (p._jeton || 0) + 1);
  p.classList.add('en-morph');
  const contenu = depuis?.classList.contains('carreau') ? { noeud: depuis, sens: 'sortie' } : null;
  morph(de || { rect: null }, formePanneau(p, cote), contenu).then(() => {
    if (p._jeton !== jeton) return;
    p.classList.remove('en-morph');
    p.classList.remove('entre'); void p.offsetWidth; p.classList.add('entre');
  });
  if (focus) (p.querySelector('.panneau-corps [autofocus]') || p.querySelector('h2')).focus?.({ preventScroll: true });
}

// Réduire : le panneau se replie dans sa languette, sur le bord.
function reduire(id, { rendreFocus = true } = {}) {
  const p = elPanneau(id);
  if (!p || p.hidden) return;
  const cote = cotePanneau(id);
  const de = formePanneau(p, cote);
  p.hidden = true;
  p._jeton = (p._jeton || 0) + 1;
  panneaux.ouvert[cote] = null;
  majLanguettes();
  marquerOuverts();
  const lang = languetteDe(id);
  if (lang) {
    lang.classList.add('attend');
    morph(de, formeLanguette(lang, cote)).then(() => lang.classList.remove('attend'));
  }
  if (rendreFocus) lang?.focus();
}

// Fermer (croix) : un signal retourne à la place de son carreau ; un panneau de gauche rentre dans sa languette.
function fermer(id) {
  const p = elPanneau(id);
  const cote = cotePanneau(id);
  panneaux.epingles.delete(id);
  if (!id.startsWith('signal-')) { reduire(id, { rendreFocus: false }); }
  else {
    const lang = languetteDe(id);
    const de = p && !p.hidden ? formePanneau(p, cote) : lang ? formeLanguette(lang, cote) : null;
    if (panneaux.ouvert[cote] === id) panneaux.ouvert[cote] = null;
    panneaux.signaux = panneaux.signaux.filter((x) => x !== id);
    p?.remove();
    majLanguettes();
    marquerOuverts();
    const c = carreauDe(id);
    if (de && c) {
      c.classList.add('attend');
      morph(de, formeCarreau(c), { noeud: c, sens: 'entree' }).then(() => c.classList.remove('attend'));
    }
  }
  const cible = panneaux.dernierFocus && document.contains(panneaux.dernierFocus) ? panneaux.dernierFocus : $('#mosaique');
  cible.focus?.({ preventScroll: true });
}

function languetteDe(id) {
  return id.startsWith('signal-') ? $(`#languettes-droite [data-panneau="${id}"]`) : $(`#languettes-gauche [data-panneau="${id}"]`);
}

function majLanguettes() {
  $$('#languettes-gauche .languette').forEach((b) => b.setAttribute('aria-expanded', String(panneaux.ouvert.gauche === b.dataset.panneau)));
  const zone = $('#languettes-droite');
  const presentes = new Set($$('.languette', zone).map((b) => b.dataset.panneau));
  // Les languettes des signaux réduits s'empilent sous les précédentes ; celles déjà là remontent un peu.
  for (const id of panneaux.signaux) {
    const reduit = panneaux.ouvert.droite !== id;
    let b = $(`[data-panneau="${id}"]`, zone);
    if (!b) {
      const s = etat.signaux.find((x) => `signal-${x.id}` === id);
      b = el('button', { class: 'languette signal', 'data-panneau': id, 'aria-controls': `panneau-${id}`, 'aria-label': `Signal : ${s?.titre_fr || ''}` }, [
        el('span', { class: 'pastille', 'aria-hidden': 'true' }), el('span', { class: 'nom', text: s?.titre_fr || 'Signal' }),
        el('span', { class: 'lecteur', text: `Rouvrir : ${s?.titre_fr || 'signal'}` }),
      ]);
      b.firstChild.style.background = s ? couleurs(s).teinte : '#fff';
      b.title = s?.titre_fr || '';
      b.addEventListener('click', (e) => { e.stopPropagation(); panneaux.ouvert.droite === id ? reduire(id) : ouvrirPanneau(id, { depuis: b }); });
      zone.append(b);
    }
    b.setAttribute('aria-expanded', String(!reduit));
    presentes.delete(id);
  }
  presentes.forEach((id) => $(`[data-panneau="${id}"]`, zone)?.remove());
  }

function initPanneau(p, id) {
  p.querySelector('.fermer').addEventListener('click', () => fermer(id));
  p.querySelector('.ranger')?.addEventListener('click', (e) => { e.stopPropagation(); reduire(id); });
  p.addEventListener('click', (e) => e.stopPropagation());
  p.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); reduire(id); } });
}

const MAX_SIGNAUX_OUVERTS = 8;
function creerSignal(sid) {
  const id = `signal-${sid}`;
  if (!elPanneau(id)) {
    const s = etat.signaux.find((x) => x.id === sid);
    if (!s) return null;
    const p = $('#modele-detail').content.firstElementChild.cloneNode(true);
    p.id = `panneau-${id}`;
    p.setAttribute('aria-labelledby', `${p.id}-titre`);
    const h = p.querySelector('h2');
    h.id = `${p.id}-titre`; h.textContent = s.titre_fr; h.tabIndex = -1;
    const c = couleurs(s);
    p.style.setProperty('--teinte', c.teinte);
    p.style.setProperty('--teinte-claire', c.claire);
    p.style.setProperty('--sur-teinte', c.sur);
    remplirTete(p, s);
    remplirDetail(p.querySelector('.panneau-corps'), s);
    p.hidden = true;
    document.body.append(p);
    initPanneau(p, id);
    panneaux.signaux.push(id);
    while (panneaux.signaux.length > MAX_SIGNAUX_OUVERTS) {
      const vieux = panneaux.signaux.find((x) => x !== id && !panneaux.epingles.has(x));
      if (!vieux) break;
      fermer(vieux);
    }
  }
  return id;
}

function ouvrirSignal(sid, depuis = null) {
  const id = creerSignal(sid);
  if (id) ouvrirPanneau(id, { depuis: depuis || languetteDe(id) });
}

// Épingle d'un carreau : le range à droite sans l'ouvrir (à lire plus tard) ; un second clic le retire.
function basculerRangement(sid, carreauEl) {
  const id = `signal-${sid}`;
  if (panneaux.signaux.includes(id)) { fermer(id); return; }
  creerSignal(sid);
  majLanguettes();
  marquerOuverts();
  const lang = languetteDe(id);
  if (lang && carreauEl) {
    lang.classList.add('attend');
    morph(formeCarreau(carreauEl), formeLanguette(lang, 'droite'), { noeud: carreauEl, sens: 'sortie' }).then(() => lang.classList.remove('attend'));
  }
}

// En-tête marine du détail : étiquettes, titre, provenance (comme sur la maquette).
function remplirTete(p, s) {
  const t = etat.taxo;
  const tete = p.querySelector('.panneau-tete');
  const champ = t.champ?.[s.champ_principal]?.libelle || '';
  const etiquettes = el('div', { class: 'tete-etiquettes' }, [
    el('span', { class: 'c-champ', text: champ }),
    el('span', { class: `puce-verdict ${s.verdict}`, text: t.verdict?.[s.verdict] || s.verdict }),
    s.pepite ? el('span', { class: 'c-pepite', text: 'Pépite' }) : null,
  ]);
  tete.prepend(etiquettes);
  const meta = el('p', { class: 'tete-meta', text: [s.origine.source_nom, s.pays, `détecté le ${dateFr(s.date_detection)}`].filter(Boolean).join(' · ') });
  tete.append(meta);
}

/* ---------------- Détail d'un signal ---------------- */
function mesure(lib, val, cls, max = 100, texte) {
  const barre = el('span', { class: 'barre', 'aria-hidden': 'true' }, [el('span')]);
  barre.firstChild.style.width = `${Math.min(100, (val / max) * 100)}%`;
  return el('div', { class: `mesure ${cls}` }, [el('span', { text: lib }), barre, el('strong', { text: texte ?? String(val) })]);
}

const LIB_IMP = { ampleur: 'Ampleur', profondeur: 'Profondeur', nouveaute: 'Nouveauté', proximite: 'Proximité', transferabilite: 'Transférabilité TPE' };
const LIB_FIA = { provenance: 'Provenance', methode: 'Méthode', transparence: 'Transparence' };
const LIB_DIV = { importance: 'importance', fiabilite: 'fiabilité', verdict: 'verdict', pertinence: 'pertinence' };

function remplirDetail(corps, s) {
  const t = etat.taxo;
  const verdict = t.verdict?.[s.verdict] || s.verdict;
  const champ = t.champ?.[s.champ_principal]?.libelle || '';
  const axe = s.axe && etat.axes[s.axe];
  ajouter(corps, 
    (s.divergences || []).length ? el('p', { class: 'puce-div', text: `≠ Lectures divergentes (${s.divergences.map((d) => LIB_DIV[d] || d).join(', ')})` }) : null,
    el('p', { class: 'd-meta', text: [champ, s.nb_lectures === 1 ? 'une seule lecture' : 'double lecture', `langue d'origine : ${langue(s.origine.langue)}`].filter(Boolean).join(' · ') }),
    el('div', { class: 'mesures' }, [
      mesure('Importance', s.importance, 'imp'),
      mesure('Fiabilité', s.fiabilite, 'fiab'),
      mesure('Écho', s.echo, 'echo', 6, `${s.echo}${s.echo_provisoire ? '*' : ''}`),
    ]),
    s.echo_provisoire ? el('p', { class: 'note', text: '* Écho provisoire : Sismo a moins de 30 jours d\'historique.' }) : null,
    s.pepite ? el('div', { class: 'encadre pepite', text: `Pépite : sujet important et appuyé sur une preuve solide, mais peu relayé dans les sources suivies (calcul du ${dateFr(etat.info.date)}).` }) : null,
    el('div', { class: 'd-section' }, [el('h3', { text: 'En bref' }), el('p', { text: s.resume_fr })]),
    s.affirmation ? el('div', { class: 'd-section' }, [el('h3', { text: 'Ce que le signal affirme' }), el('p', { text: s.affirmation })]) : null,
    el('div', { class: 'encadre' }, [el('strong', { text: `${verdict} : ` }), s.verdict_raison]),
  );

  // Signal d'origine : le clic mène à la source.
  const url = lienSur(s.origine.url);
  const o = s.origine;
  const meta = [o.source_nom, o.date_pub ? dateFr(o.date_pub) : null, `langue : ${langue(o.langue)}`, o.auteurs].filter(Boolean).join(' · ');
  const carte = url
    ? el('a', { class: 'origine', href: url, target: '_blank', rel: 'noopener noreferrer' }, [
        el('span', { class: 'o-titre', text: o.titre }), el('span', { class: 'o-meta', text: meta }),
        el('span', { class: 'o-lien', text: 'Lire la source ↗' }), el('span', { class: 'lecteur', text: ' (nouvel onglet)' }),
      ])
    : el('div', { class: 'origine' }, [el('span', { class: 'o-titre', text: o.titre }), el('span', { class: 'o-meta', text: meta })]);
  ajouter(corps, el('div', { class: 'd-section' }, [el('h3', { text: 'Signal d\'origine' }), carte]));

  const dims = el('div', { class: 'etiquettes' });
  for (const c of s.champ) { const e = el('span', { class: 'etiquette-dim champ', text: t.champ?.[c]?.libelle || c }); e.style.setProperty('--teinte', t.champ?.[c]?.couleur); e.style.setProperty('--teinte-claire', `color-mix(in srgb, ${t.champ?.[c]?.couleur} 16%, white)`); dims.append(e); }
  for (const d of s.domaine) dims.append(el('span', { class: 'etiquette-dim', text: `Domaine : ${t.domaine?.[d] || d}` }));
  for (const d of s.objet) dims.append(el('span', { class: 'etiquette-dim', text: `Objet : ${t.objet?.[d] || d}` }));
  ajouter(corps, el('div', { class: 'd-section' }, [
    el('h3', { text: 'Classement' }), dims,
    el('p', { class: 'note', text: `Sujet : ${s.sujet_libelle}${axe ? ` · axe ${axe.statut === 'etabli' ? 'établi' : 'émergent'} « ${axe.libelle} »` : ''}` }),
  ]));

  // Double lecture
  const L = s.lectures || {};
  const cols = [['l1', 'Lecture 1 · Claude'], ['l2', 'Lecture 2 · Codex']].filter(([k]) => L[k]);
  const ligne = (lib, f) => el('tr', {}, [el('th', { scope: 'row', text: lib }), ...cols.map(([k]) => el('td', { class: 'n', text: f(L[k]) }))]);
  const table = el('table', { class: 'lectures' }, [
    el('thead', {}, [el('tr', {}, [el('th', { text: '' }), ...cols.map(([, lib]) => el('th', { scope: 'col', text: lib }))])]),
    el('tbody', {}, [
      ligne('Importance', (x) => x.importance),
      ...Object.keys(LIB_IMP).map((k) => ligne(`· ${LIB_IMP[k]}`, (x) => `${x.notes_importance?.[k] ?? '–'}/5`)),
      ligne('Fiabilité', (x) => x.fiabilite),
      ...Object.keys(LIB_FIA).map((k) => ligne(`· ${LIB_FIA[k]}`, (x) => `${x.notes_fiabilite?.[k] ?? '–'}/5`)),
      ligne('Verdict', (x) => t.verdict?.[x.verdict] || x.verdict),
      ligne('Pertinent', (x) => (x.pertinent ? 'oui' : 'non')),
    ]),
  ]);
  const raisons = el('dl', { class: 'raisons' });
  for (const [k, lib] of cols) {
    raisons.append(el('dt', { text: lib }), el('dd', { text: `Importance : ${L[k].raison_importance}` }), el('dd', { text: `Fiabilité : ${L[k].raison_fiabilite}` }), el('dd', { text: `Verdict : ${L[k].verdict_raison}` }));
  }
  ajouter(corps, el('div', { class: 'd-section' }, [el('h3', { text: 'Double lecture' }), table, raisons]));

  // Même sujet
  const autres = etat.signaux.filter((x) => x.sujet_id === s.sujet_id && x.id !== s.id).slice(0, 8);
  if (autres.length) {
    ajouter(corps, el('div', { class: 'd-section' }, [
      el('h3', { text: `Même sujet (${autres.length})` }),
      el('ul', { class: 'meme-sujet' }, autres.map((x) => el('li', {}, [el('button', { type: 'button', onclick: (e) => { e.stopPropagation(); ouvrirSignal(x.id); } }, [`${x.titre_fr} `, el('span', { class: 'note', text: `· ${x.origine.source_nom}` })])]))),
    ]));
  }

  // Historique du signal, puis de son axe
  const hist = el('ol', { class: 'historique' }, (s.historique || []).map((h) => el('li', {}, [el('time', { datetime: h.date, text: dateCourte(h.date) }), h.detail])));
  const blocs = [el('h3', { text: 'Historique' }), hist];
  if (axe) {
    blocs.push(el('p', { class: 'note', text: `Construction de l'axe « ${axe.libelle} » :` }));
    blocs.push(el('ol', { class: 'historique' }, axe.historique.map((h) => el('li', {}, [el('time', { datetime: h.date, text: dateCourte(h.date) }), `${libDecision(h.decision)} : ${h.regle} (${h.n30} signaux, ${h.origines30} origines en 30 jours)`]))));
  }
  ajouter(corps, el('div', { class: 'd-section' }, blocs));
}

const libDecision = (d) => ({ surveille: 'à surveiller', emergent: 'axe émergent', etabli: 'axe établi', archive: 'archivé', reactive: 'réactivé', archivage_suspendu: 'archivage suspendu' }[d] || d);

/* ---------------- Méthode : axes et journal ---------------- */
// Panneau « Sujets émergents » : les thèmes qui ressortent des signaux, leur progression vers le seuil
// d'un axe, les signaux qui les composent et l'historique de chaque décision.
function progression(lib, val, seuil) {
  const barre = el('span', { class: 'barre', 'aria-hidden': 'true' }, [el('span')]);
  barre.firstChild.style.width = `${Math.min(100, (val / seuil) * 100)}%`;
  return el('div', { class: `mesure${val >= seuil ? ' atteint' : ''}` }, [el('span', { text: lib }), barre, el('strong', { text: `${val}/${seuil}` })]);
}
const ETAPES = [
  { cle: 'sujet', nom: 'Sujet', def: 'Ce dont parle un signal, résumé par une clé (par exemple « AFEST en TPE »). Chaque signal a un sujet ; les signaux qui partagent le même sujet sont regroupés.' },
  { cle: 'surveille', nom: 'À surveiller', def: 'Un sujet qui revient : une pépite, ou 2 sources indépendantes en 30 jours, ou 3 en 90 jours. Rien n\'est encore établi.' },
  { cle: 'emergent', nom: 'Tendance émergente', def: 'Au moins 5 signaux issus d\'au moins 3 sources indépendantes en 30 jours.' },
  { cle: 'etabli', nom: 'Tendance établie', def: 'Une tendance émergente qui tient 4 lundis de suite, avec des signaux nouveaux sur au moins 2 semaines.' },
  { cle: 'archive', nom: 'Archivée', def: 'Repassée sous le seuil pendant 90 jours. Elle revient si le seuil est de nouveau atteint.' },
];
function construireAxes() {
  const c = $('#corps-sujets');
  const ordre = { etabli: 0, emergent: 1, surveille: 2, archive: 3 };
  const lib = Object.fromEntries(ETAPES.map((e) => [e.cle, e.nom]));
  const liste = Object.entries(etat.axes).sort((a, b) => ordre[a[1].statut] - ordre[b[1].statut] || (b[1].n30 || 0) - (a[1].n30 || 0));
  const actifs = liste.filter(([, a]) => a.statut !== 'archive').length;
  const cpt = $('#compteur-sujets'); cpt.hidden = !actifs; cpt.textContent = actifs;
  const nb = (k) => (k === 'sujet' ? Object.keys(etat.sujets || {}).length || new Set(etat.signaux.map((s) => s.sujet_cle)).size : liste.filter(([, a]) => a.statut === k).length);
  c.replaceChildren(
    el('p', { class: 'intro-sujets', text: 'Un sujet devient une tendance quand plusieurs sources indépendantes en parlent, et le reste dans la durée. Quatre étapes, du plus fragile au plus solide :' }),
    el('ol', { class: 'echelle' }, ETAPES.map((e) => el('li', { class: e.cle }, [
      el('span', { class: 'echelle-nb', text: String(nb(e.cle)) }),
      el('span', {}, [el('strong', { text: e.nom }), el('span', { text: e.def })]),
    ]))),
    el('p', { class: 'note', text: `Une source indépendante est un site éditorial : toutes les éditions d'un même média comptent pour une. Dernière révision : ${etat.axesInfo?.revise_le ? dateFr(etat.axesInfo.revise_le) : 'aucune'} ; les tendances ne sont révisées que le lundi, pour rester stables.` }),
  );
  if (!liste.length) c.append(el('p', { class: 'note', text: 'Aucun sujet à surveiller pour l\'instant.' }));
  for (const [cle, a] of liste) {
    const ids = new Set(a.historique.flatMap((h) => h.signaux || []));
    const sigs = etat.signaux.filter((s) => s.axe === cle || ids.has(s.id)).sort((x, y) => y.importance - x.importance);
    c.append(el('section', { class: `axe-carte ${a.statut}` }, [
      el('div', { class: 'axe-haut' }, [el('span', { class: `statut ${a.statut}`, text: lib[a.statut] }), el('span', { class: 'note', text: `suivi depuis le ${dateFr(a.cree_le)}` })]),
      el('h3', { text: a.libelle }),
      el('p', { class: 'note', text: 'Vers une tendance émergente :' }),
      el('div', { class: 'mesures' }, [
        progression('Signaux (30 j)', a.n30 || 0, 5),
        progression('Sources (30 j)', a.origines30 || 0, 3),
      ]),
      sigs.length ? el('ul', { class: 'meme-sujet' }, sigs.map((s) => el('li', {}, [el('button', { type: 'button', text: s.titre_fr, onclick: (e) => { e.stopPropagation(); ouvrirSignal(s.id); } })]))) : null,
      el('details', { class: 'axe-historique' }, [
        el('summary', { text: 'Historique des décisions' }),
        el('ol', { class: 'historique' }, a.historique.map((h) => el('li', {}, [el('time', { datetime: h.date, text: dateCourte(h.date) }), `${libDecision(h.decision)} : ${h.regle}`]))),
      ]),
    ]));
  }
}

/* ---------------- Synthèse par thématique ---------------- */
function construireSynthese() {
  const c = $('#corps-synthese'), y = etat.syntheses;
  if (!y || !Object.keys(y.syntheses || {}).length) { c.replaceChildren(el('p', { class: 'note', text: 'Pas encore de synthèse.' })); return; }
  const champs = Object.keys(etat.taxo.champ || {}).filter((k) => y.syntheses[k]);
  const zone = el('div', { class: 'synthese' });
  const puces = el('div', { class: 'puces-themes', role: 'group', 'aria-label': 'Thématique' });
  const montrer = (k) => {
    $$('button', puces).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === k)));
    const x = y.syntheses[k], parId = new Map(etat.signaux.map((s) => [s.id, s]));
    zone.replaceChildren(
      el('h3', { text: x.titre }),
      el('p', { class: 'synthese-resume', text: x.resume }),
      el('ol', { class: 'synthese-points' }, x.points.map((pt) => el('li', {}, [
        el('span', { class: `nature ${pt.nature}`, text: pt.nature === 'innovation' ? 'Innovation' : 'Connaissance nouvelle' }),
        el('p', { text: pt.idee }),
        el('ul', { class: 'meme-sujet' }, pt.signaux.filter((i) => parId.has(i)).map((i) => el('li', {}, [
          el('button', { type: 'button', text: parId.get(i).titre_fr, onclick: (e) => { e.stopPropagation(); ouvrirSignal(i); } }),
        ]))),
      ]))),
      x.limites ? el('p', { class: 'synthese-limites' }, [el('strong', { text: 'Limites : ' }), x.limites]) : null,
      el('p', { class: 'note', text: `${x.nb_signaux} signaux innovants ou à instruire, d'importance 50 ou plus, sur ${y.fenetre_jours} jours. Rédigé le ${dateFr(y.date)} par Claude (${y.modele}) à partir des seuls signaux cités : à vérifier dans les sources.` }),
    );
  };
  for (const k of champs) {
    const b = el('button', { type: 'button', 'data-theme': k, text: etat.taxo.champ[k].libelle, onclick: (e) => { e.stopPropagation(); montrer(k); } });
    b.style.setProperty('--teinte', etat.taxo.champ[k].couleur);
    puces.append(b);
  }
  c.replaceChildren(
    el('p', { class: 'intro-sujets', text: 'Ce qui est innovant dans chaque thématique, à partir des signaux du mois. Chaque idée dit s\'il s\'agit d\'une innovation (une pratique qui change) ou d\'une connaissance nouvelle (un résultat qui éclaire les pratiques), et renvoie aux signaux.' }),
    puces, zone,
  );
  montrer(champs[0]);
}

function construireJournal() {
  const i = etat.info, c = $('#corps-journal');
  if (!i.date) { c.replaceChildren(el('p', { text: 'Pas encore de passe.' })); return; }
  const r = i.recolte || {}, l = i.lectures || {};
  c.replaceChildren(
    el('h3', { text: `Passe du ${dateFr(i.date)}` }),
    el('ul', {}, [
      el('li', { text: `Récolte : ${r.elements} éléments nouveaux, ${r.sources_ok} sources lues sur ${r.sources}.` }),
      el('li', { text: `Lecture 1 (${l.l1?.lecteur || 'Claude'}${l.l1?.modele ? `, ${l.l1.modele}` : ''}) : ${l.l1?.lus ?? 0} signaux lus.` }),
      el('li', { text: `Lecture 2 (${l.l2?.lecteur || 'Codex'}${l.l2?.modele ? `, ${l.l2.modele}` : ''}) : ${l.l2?.lus ?? 0} signaux lus.` }),
      el('li', { text: `Résultat : ${i.nouveaux} nouveaux signaux retenus, ${i.ecartes} écartés (hors périmètre ou douteux), ${i.total_affiches} affichés.` }),
      etat.syntheses?.date ? el('li', { text: `Synthèse par thématique : rédigée le ${dateFr(etat.syntheses.date)}.` }) : null,
    ]),
  );
  const echecs = [...new Map((r.journal || []).filter((j) => j.statut !== 'ok').map((j) => [j.source, j])).values()];
  if (echecs.length) {
    c.append(el('h3', { text: 'Sources non lues aujourd\'hui' }), el('ul', {}, echecs.map((j) => el('li', { text: `${j.source} : ${j.statut === 'non_lu' ? 'lue seulement quand la récolte en ligne fonctionne' : 'échec de lecture'}` }))));
  }
  if ((i.injections_suspectees || []).length) {
    c.append(el('p', { class: 'note', text: `${i.injections_suspectees.length} page(s) écartée(s) parce que leur texte s'adressait à une IA.` }));
  }
}

/* ---------------- Accessibilité ---------------- */
const ACCES_DEFAUT = { taille: '1', contraste: false, animations: matchMedia('(prefers-reduced-motion: reduce)').matches, police: false, liste: false, liens: false };
function lireAcces() { try { return { ...ACCES_DEFAUT, ...JSON.parse(localStorage.getItem('sismo-acces') || '{}') }; } catch { return { ...ACCES_DEFAUT }; } }
function appliquerAcces(a) {
  const h = document.documentElement;
  h.style.setProperty('--echelle', a.taille);
  h.classList.toggle('contraste', a.contraste);
  h.classList.toggle('sans-animation', a.animations);
  h.classList.toggle('police-lisible', a.police);
  h.classList.toggle('mode-liste', a.liste);
  h.classList.toggle('liens-soulignes', a.liens);
}
function initAcces() {
  let a = lireAcces();
  const sauver = () => { try { localStorage.setItem('sismo-acces', JSON.stringify(a)); } catch { /* navigation privée */ } appliquerAcces(a); dessiner(); };
  const synchro = () => {
    $$('input[name="taille"]').forEach((r) => { r.checked = r.value === a.taille; });
    for (const k of ['contraste', 'animations', 'police', 'liste', 'liens']) $(`#opt-${k}`).checked = a[k];
  };
  $$('input[name="taille"]').forEach((r) => r.addEventListener('change', () => { a.taille = r.value; sauver(); }));
  for (const k of ['contraste', 'animations', 'police', 'liste', 'liens']) $(`#opt-${k}`).addEventListener('change', (e) => { a[k] = e.target.checked; sauver(); });
  $('#reinit-acces').addEventListener('click', () => { a = { ...ACCES_DEFAUT }; try { localStorage.removeItem('sismo-acces'); } catch { /* */ } synchro(); appliquerAcces(a); dessiner(); });
  synchro(); appliquerAcces(a);
}

/* ---------------- Onglets de la méthode ---------------- */
function initOnglets() {
  const tabs = $$('#panneau-methode [role="tab"]');
  const choisir = (t) => {
    tabs.forEach((x) => { const on = x === t; x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1; document.getElementById(x.getAttribute('aria-controls')).hidden = !on; });
    t.focus();
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => choisir(t));
    t.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') choisir(tabs[(i + 1) % tabs.length]);
      if (e.key === 'ArrowLeft') choisir(tabs[(i - 1 + tabs.length) % tabs.length]);
    });
  });
}

/* ---------------- Indicateur de défilement ---------------- */
function majDefil() {
  const m = $('#mosaique'), d = $('#defil');
  if (!m || !d) return;
  const total = m.scrollWidth, vu = m.clientWidth;
  d.hidden = total <= vu + 2;
  d.style.left = `${(m.scrollLeft / total) * 100}%`;
  d.style.width = `${(vu / total) * 100}%`;
}

/* ---------------- Démarrage ---------------- */
function init() {
  initAcces();
  initOnglets();
  for (const id of ['filtres', 'sujets', 'synthese', 'methode', 'journal', 'accessibilite']) initPanneau(elPanneau(id), id);
  $$('#languettes-gauche .languette').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const id = b.dataset.panneau;
    panneaux.ouvert.gauche === id ? reduire(id) : ouvrirPanneau(id, { depuis: b });
  }));
  // Clic à côté : le panneau ouvert se réduit en languette, sauf s'il est épinglé.
  document.addEventListener('click', () => {
    for (const cote of ['gauche', 'droite']) {
      const id = panneaux.ouvert[cote];
      if (id) reduire(id, { rendreFocus: false });
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'f') ouvrirPanneau('filtres');
    else if (k === 't') ouvrirPanneau('sujets');
    else if (k === 's') ouvrirPanneau('synthese');
    else if (k === 'j') ouvrirPanneau('journal');
    else if (k === 'm') ouvrirPanneau('methode');
    else if (k === 'a') ouvrirPanneau('accessibilite');
    else if (e.key === 'Escape') { const id = panneaux.ouvert.droite || panneaux.ouvert.gauche; if (id) reduire(id); }
    else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && e.target.classList.contains('carreau')) {
      const tous = $$('.carreau', e.target.closest('.plan, .liste'));
      const i = tous.indexOf(e.target) + (e.key === 'ArrowRight' ? 1 : -1);
      if (tous[i]) { e.preventDefault(); tous[i].focus(); tous[i].scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    }
  });
  // Molette verticale : défilement horizontal de la mosaïque.
  $('#mosaique').addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.currentTarget.scrollLeft += e.deltaY; e.preventDefault(); }
  }, { passive: false });
  $('#mosaique').addEventListener('scroll', majDefil, { passive: true });
  new MutationObserver(() => requestAnimationFrame(majDefil)).observe($('#mosaique'), { childList: true, subtree: true });
  // Un clic sur l'axe d'importance amène la mosaïque à cet endroit.
  $('.axe-importance .fleche').addEventListener('click', (e) => {
    const r = e.currentTarget.getBoundingClientRect(), m = $('#mosaique');
    m.scrollTo({ left: ((e.clientX - r.left) / r.width) * m.scrollWidth - m.clientWidth / 2, behavior: document.documentElement.classList.contains('sans-animation') ? 'auto' : 'smooth' });
  });
  let attente;
  addEventListener('resize', () => { clearTimeout(attente); attente = setTimeout(() => { dessiner(); majDefil(); }, 120); });
  charger();
}
init();
