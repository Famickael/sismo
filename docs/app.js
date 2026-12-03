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
  filtres: { texte: '', periode: 90, pepites: false, divergences: false, nature: new Set(), verdict: new Set(), champ: new Set(), domaine: new Set(), objet: new Set(), zone: new Set(), axe: new Set(), langue: new Set(), impMin: 0, fiabMin: 0 },
  visibles: [],
};

/* ---------------- Chargement ---------------- */
async function charger() {
  const lire = async (f) => { const r = await fetch(`data/${f}?v=${Date.now().toString(36).slice(0, -3)}`); if (!r.ok) throw new Error(f); return r.json(); };
  try {
    const [s, a, i, t, y] = await Promise.all([lire('signaux.json'), lire('axes.json').catch(() => ({ axes: {} })), lire('etat.json').catch(() => ({})), lire('taxonomie.json'), lire('syntheses.json').catch(() => null)]);
    etat.syntheses = y;
    etat.suivies = await lire('sources.json').catch(() => null);
    etat.signaux = s.signaux || []; etat.sujets = s.sujets || {}; etat.axes = a.axes || {}; etat.axesInfo = a; etat.info = i; etat.taxo = t;
    indexerSujets();
  } catch (e) {
    $('#maj').textContent = 'Données indisponibles pour le moment.';
    return;
  }
  const maj = etat.info.maj ? new Date(etat.info.maj) : null;
  const n = `${pluriel(etat.fiches.size, "sujet", "sujets")} · ${pluriel(etat.signaux.length, "actualité", "actualités")}`;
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
  initAmeliorer();
  appliquer();
  majDefil();
  proposerVisite();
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
    avec(f.nature, s.nature || 'innovation') && avec(f.verdict, s.verdict) && avec(f.champ, s.champ) && avec(f.domaine, s.domaine) && avec(f.objet, s.objet) &&
    avec(f.zone, s.zone) && avec(f.axe, s.axe || '—') && avec(f.langue, (s.origine.langue || '').toLowerCase()) &&
    (!q || [s.titre_fr, s.resume_fr, s.origine.titre, s.origine.source_nom, s.sujet_libelle, s.pays].join(' ').toLowerCase().includes(q))
  ).sort((a, b) => b.importance - a.importance || b.fiabilite - a.fiabilite);
}

/* ---------------- Sujets ---------------- */
// Un carreau par sujet : les actualités (signaux) se rangent sous leur sujet. La force, l'écho et la pépite
// sont ceux du sujet ; la fiabilité reste propre à chaque actualité. Les mesures d'un sujet ne dépendent pas des filtres :
// les filtres décident seulement quels sujets apparaissent (au moins une de leurs actualités y répond).
const datePub = (s) => { const p = s.origine?.date_pub || ''; return p.length === 10 && p <= s.date_detection ? p : s.date_detection; };
function indexerSujets() {
  const parSujet = new Map();
  for (const s of etat.signaux) { if (!parSujet.has(s.sujet_id)) parSujet.set(s.sujet_id, []); parSujet.get(s.sujet_id).push(s); }
  const il30 = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  etat.fiches = new Map();
  for (const [id, l] of parSujet) {
    const sigs = l.sort((a, b) => b.importance - a.importance || b.fiabilite - a.fiabilite);
    const tete = sigs[0];
    etat.fiches.set(id, {
      id, signaux: sigs, tete,
      libelle: etat.sujets?.[id]?.libelle || tete.sujet_libelle || tete.titre_fr,
      force: tete.importance,
      echo: Math.max(...sigs.map((x) => x.echo || 1)),
      echo_provisoire: sigs.some((x) => x.echo_provisoire),
      pepite: sigs.some((x) => x.pepite),
      divergences: sigs.some((x) => (x.divergences || []).length),
      champ_principal: tete.champ_principal,
      axe: sigs.find((x) => x.axe)?.axe || null,
      sources: [...new Set(sigs.map((x) => x.origine.source_nom).filter(Boolean))],
      n30: sigs.filter((x) => datePub(x) >= il30).length,
      derniere: sigs.map(datePub).sort().at(-1),
    });
  }
}
function regrouper(visibles) {
  const ids = [...new Set(visibles.map((s) => s.sujet_id))];
  return ids.map((id) => etat.fiches.get(id)).filter(Boolean)
    .sort((a, b) => b.force - a.force || (b.pepite - a.pepite) || b.echo - a.echo || b.signaux.length - a.signaux.length);
}
const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
const resume = () => { const nS = etat.sujetsVisibles.length, nA = etat.visibles.length; return `${pluriel(nS, 'sujet', 'sujets')} · ${pluriel(nA, 'actualité', 'actualités')}`; };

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
  const nn = {}; for (const x of etat.signaux) nn[x.nature || 'innovation'] = (nn[x.nature || 'innovation'] || 0) + 1;
  c.append(groupePuces('Nature', 'nature', ord(t.nature || {}, nn)));
  c.append(groupePuces('Verdict d\'innovation', 'verdict', ord(t.verdict, nb('verdict')).filter((x) => x[0] !== 'sans_objet')));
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
    for (const k of ['nature', 'verdict', 'champ', 'domaine', 'objet', 'zone', 'axe', 'langue']) f[k].clear();
    construireFiltres(); appliquer();
  });
  c.append(el('div', { class: 'resultat-filtres' }, [el('span', { id: 'nb-resultats', 'aria-live': 'polite' }), raz]));
}

function nbFiltresActifs() {
  const f = etat.filtres;
  return ['nature', 'verdict', 'champ', 'domaine', 'objet', 'zone', 'axe', 'langue'].reduce((n, k) => n + f[k].size, 0)
    + (f.texte ? 1 : 0) + (f.pepites ? 1 : 0) + (f.divergences ? 1 : 0) + (f.impMin ? 1 : 0) + (f.fiabMin ? 1 : 0) + (f.periode !== 90 ? 1 : 0);
}

function appliquer() {
  etat.visibles = filtrer();
  etat.sujetsVisibles = regrouper(etat.visibles);
  const n = nbFiltresActifs(), cpt = $('#compteur-filtres');
  cpt.hidden = !n; cpt.textContent = n;
  const r = $('#nb-resultats');
  if (r) r.textContent = `${resume()} affichés`;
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

// Étiquette qui filtre au clic : la nature (hors innovation) ou le verdict.
function qualif(s) {
  const n = s.nature || 'innovation';
  return n === 'innovation'
    ? { cle: 'verdict', val: s.verdict, lib: etat.taxo.verdict?.[s.verdict] || s.verdict, cls: `puce-verdict ${s.verdict}` }
    : { cle: 'nature', val: n, lib: etat.taxo.nature?.[n] || n, cls: `puce-nature ${n}` };
}
function etiquette(cls, cle, val, texte) {
  const actif = cle === 'pepites' || cle === 'divergences' ? etat.filtres[cle] : etat.filtres[cle].has(val);
  return el('span', { class: `${cls} filtrant${actif ? ' actif' : ''}`, 'data-filtre': cle, 'data-valeur': val, title: actif ? 'Retirer ce filtre' : 'Ne garder que les sujets avec cette étiquette', text: texte });
}
function basculerFiltre(cle, val) {
  const f = etat.filtres;
  if (cle === 'pepites' || cle === 'divergences') f[cle] = !f[cle];
  else f[cle].has(val) ? f[cle].delete(val) : f[cle].add(val);
  construireFiltres();
  appliquer();
  annoncer(`${resume()} affichés.`);
}
function annoncer(t) { const a = $('#annonce'); if (a) { a.textContent = ''; requestAnimationFrame(() => { a.textContent = t; }); } }

function carreau(f) {
  const s = f.tete;
  const c = couleurs(s);
  const q = qualif(s);
  const champ = etat.taxo.champ?.[f.champ_principal]?.libelle || '';
  const n = f.signaux.length;
  const provenance = n > 1 ? `${pluriel(n, 'actualité', 'actualités')} · ${pluriel(f.sources.length, 'source', 'sources')}` : [s.origine.source_nom, s.pays].filter(Boolean).join(' · ');
  const b = el('button', {
    type: 'button', class: `carreau${f.pepite ? ' pepite' : ''}`, 'data-id': f.id,
    'aria-label': `Sujet : ${f.libelle}. ${champ}. Force ${f.force}, écho ${f.echo}, ${pluriel(n, 'actualité', 'actualités')}.${f.pepite ? ' Pépite.' : ''}`,
  }, [
    el('span', { class: 'c-haut', 'aria-hidden': 'true' }, [
      etiquette('c-champ', 'champ', f.champ_principal, CHAMP_COURT[f.champ_principal] || champ),
      etiquette(q.cls, q.cle, q.val, q.lib),
      f.divergences ? etiquette('puce-div', 'divergences', '', '≠') : null,
      f.pepite ? etiquette('c-pepite', 'pepites', '', 'Pépite') : null,
    ]),
    el('span', { class: 'c-titre', 'aria-hidden': 'true', text: f.libelle }),
    el('span', { class: 'c-resume', 'aria-hidden': 'true', text: n > 1 ? `À la une : ${s.titre_fr}` : s.resume_fr }),
    el('span', { class: 'c-bas', 'aria-hidden': 'true' }, [
      el('span', { class: 'c-source', text: provenance }),
      n > 1 ? el('span', { class: 'c-nb', title: pluriel(n, 'actualité', 'actualités') }, [icone(PILE, 'i-pile'), el('span', { text: String(n) })]) : null,
      el('span', { class: 'c-echo', title: `Écho : ${pluriel(f.echo, 'source indépendante', 'sources indépendantes')} sur ce sujet en 30 jours` }, [icone(ONDE, 'i-onde'), el('span', { text: String(f.echo) })]),
    ]),
  ]);
  b.style.setProperty('--teinte', c.teinte);
  b.style.setProperty('--teinte-claire', c.claire);
  b.style.setProperty('--sur-teinte', c.sur);
  b.title = f.libelle;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    const t = e.target.closest('[data-filtre]');
    if (t) basculerFiltre(t.dataset.filtre, t.dataset.valeur);
    else ouvrirSignal(f.id, b);
  });
  return b;
}

const PILE = 'M4 8h16M6 12h12M8 16h8';
const PUNAISE = 'M9 3h6l-1 6 4 4H6l4-4zM12 13v8';
// Case de la mosaïque : le carreau et son épingle « à lire plus tard », qui le range à droite sans l'ouvrir.
function caseCarreau(f) {
  const b = carreau(f);
  const ep = el('button', { type: 'button', class: 'c-ranger', 'aria-pressed': 'false', 'aria-label': `À lire plus tard : ${f.libelle}`, title: 'À lire plus tard : ranger sur le côté' }, [icone(PUNAISE, 'i-punaise')]);
  ep.addEventListener('click', (e) => { e.stopPropagation(); rangerPlusTard(f.id, b); });
  return el('div', { class: 'case', 'data-id': f.id }, [b, ep]);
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
  vide.hidden = etat.sujetsVisibles.length > 0;
  mos.hidden = modeListe || fil; liste.hidden = !(modeListe || fil);
  liste.classList.toggle('fil', fil);
  $('.axe-importance').hidden = modeListe || fil;
  if (modeListe || fil) {
    const items = etat.sujetsVisibles.map((f, i) => {
      const w = caseCarreau(f);
      w.firstChild.classList.add(!fil ? 't-l' : i < 3 ? 'f-une' : i < 10 ? 'f-moyen' : 'f-compact');
      return el('li', {}, [w]);
    });
    if (fil && items.length) items.unshift(el('li', { class: 'fil-titre', 'aria-hidden': 'true', text: 'Les plus forts d\u2019abord' }));
    liste.replaceChildren(...items);
    marquerOuverts();
    return;
  }
  const style = getComputedStyle(mos);
  const H = mos.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const { cases, largeur } = disposer(etat.sujetsVisibles.map((f) => f.force), H, mos.clientWidth);
  const plan = el('div', { class: 'plan' });
  plan.style.width = `${Math.ceil(largeur)}px`;
  for (const c of cases) {
    const w = caseCarreau(etat.sujetsVisibles[c.i]);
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
  const active = ui.fenetres.map(elPanneau).filter((f) => f && !f.hidden).sort((x, y) => (+y.style.zIndex || 0) - (+x.style.zIndex || 0))[0];
  const courant = active ? active.id.slice(15) : null;
  const ouverts = new Set(ui.fenetres.map((x) => x.slice(7)));
  $$('.carreau').forEach((c) => {
    c.classList.toggle('ouvert', ouverts.has(c.dataset.id));
    c.classList.toggle('courant', c.dataset.id === courant);
    const ep = c.parentElement?.querySelector('.c-ranger');
    if (ep) { ep.setAttribute('aria-pressed', String(ouverts.has(c.dataset.id))); ep.title = ouverts.has(c.dataset.id) ? 'Retirer du dock' : 'À lire plus tard : ranger dans le dock'; }
  });
}

/* ---------------- Tiroirs (réglages) et fenêtres (signaux) ---------------- */
// Réglages : un rail fixe à gauche ; chaque élément ouvre un tiroir qui glisse depuis le rail (un seul à la fois).
// Signaux : de vraies fenêtres, qu'on déplace par leur barre de titre, qu'on réduit dans le dock ou qu'on ferme.
// Une fenêtre part du carreau cliqué et y retourne quand on la ferme ; réduite, elle file dans le dock.
const ui = { tiroir: null, fenetres: [], reduites: new Set(), z: 60, dernierFocus: null };
const estTelephone = () => matchMedia('(max-width: 640px)').matches;
const elPanneau = (id) => document.getElementById(`panneau-${id}`);
const DUREE_MORPH = 380;
const COURBE = 'cubic-bezier(.4, 0, .2, 1)';
const sansAnimation = () => document.documentElement.classList.contains('sans-animation') || matchMedia('(prefers-reduced-motion: reduce)').matches;
const MAX_FENETRES = 8;

function visible(r) {
  return r && r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
}

// Transforme une doublure de la forme `de` à la forme `vers` (rectangle, rayon, couleur, hauteur de la bande de titre).
// contenu : copie du carreau, qui s'efface quand le carreau devient fenêtre (ou réapparaît au retour).
function morph(de, vers, contenu = null) {
  if (sansAnimation() || !visible(de.rect) || !visible(vers.rect)) return Promise.resolve();
  const d = el('div', { class: 'doublure', 'aria-hidden': 'true' }, [el('div', { class: 'doublure-tete' })]);
  if (contenu) {
    const c = contenu.noeud.cloneNode(true);
    c.removeAttribute('style'); c.removeAttribute('data-id'); c.removeAttribute('title');
    c.classList.remove('ouvert', 'attend', 'courant');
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
    borderRadius: f.rayon, backgroundColor: f.fond, boxShadow: f.ombre || '0 18px 40px rgba(17,17,86,.28)',
  });
  const anim = d.animate([cadre(de), cadre(vers)], { duration: DUREE_MORPH, easing: COURBE, fill: 'forwards' });
  d.firstChild.animate([
    { height: `${de.tete}px`, backgroundColor: de.teinte || '#111156' },
    { height: `${vers.tete}px`, backgroundColor: vers.teinte || '#111156' },
  ], { duration: DUREE_MORPH, easing: COURBE, fill: 'forwards' });
  return anim.finished.catch(() => {}).then(() => d.remove());
}

const accent = (n) => getComputedStyle(n).getPropertyValue('--accent').trim() || '#111156';
const formeFenetre = (f) => ({ rect: f.getBoundingClientRect(), rayon: estTelephone() ? '22px 22px 0 0' : '16px 16px 16px 16px', fond: '#FFFFFF', tete: f.querySelector('.panneau-tete').offsetHeight, teinte: '#111156' });
const formePuce = (b) => { const r = b.getBoundingClientRect(); return { rect: r, rayon: '999px', fond: '#111156', tete: r.height, teinte: '#111156', ombre: '0 4px 14px rgba(17,17,86,.25)' }; };
const formeCarreau = (c) => ({ rect: c.getBoundingClientRect(), rayon: '8px 8px 28px 8px', fond: '#FFFFFF', tete: 0, ombre: '0 5px 10px rgba(0,0,0,.12)' });
const carreauDe = (id) => $(`.carreau[data-id="${CSS.escape(id.slice(7))}"]`);
const puceDe = (id) => $(`#dock [data-fenetre="${CSS.escape(id)}"] .puce-ouvrir`);

// ----- Panneaux de réglage : ils sortent de leur languette et y rentrent -----
const cotePanneau = (p) => (p.classList.contains('droite') ? 'droite' : 'gauche');
const languetteDe = (id) => $(`.languettes [data-panneau="${id}"]`);
const RAYON_PANNEAU = { gauche: '0 28px 8px 0', droite: '28px 0 0 8px' };
function formePanneau(p) {
  const cote = cotePanneau(p);
  return { rect: p.getBoundingClientRect(), rayon: estTelephone() ? '24px 24px 0 0' : RAYON_PANNEAU[cote], fond: '#FFFFFF', tete: p.querySelector('.panneau-tete').offsetHeight, teinte: accent(p) };
}
function formeLanguette(b, cote) {
  const r = b.getBoundingClientRect();
  const fond = accent(b);
  const rayon = estTelephone() && cote === 'gauche' ? '14px' : cote === 'gauche' ? '0 16px 16px 0' : '16px 0 0 16px';
  return { rect: r, rayon, fond, tete: r.height, teinte: fond, ombre: '0 4px 14px rgba(17,17,86,.25)' };
}
function ouvrirTiroir(id) {
  if (ui.tiroir === id) return;
  const p = elPanneau(id);
  if (!p) return;
  if (ui.tiroir) fermerTiroir({ rendreFocus: false });
  else ui.dernierFocus = document.activeElement;
  const lang = languetteDe(id);
  p.hidden = false;
  ui.tiroir = id;
  majRail();
  const jeton = (p._jeton = (p._jeton || 0) + 1);
  p.classList.add('en-morph');
  morph(lang ? formeLanguette(lang, cotePanneau(p)) : { rect: null }, formePanneau(p)).then(() => {
    if (p._jeton !== jeton) return;
    p.classList.remove('en-morph');
    p.classList.remove('entre'); void p.offsetWidth; p.classList.add('entre');
  });
  p.querySelector('h2')?.focus({ preventScroll: true });
}
function fermerTiroir({ rendreFocus = true } = {}) {
  const id = ui.tiroir;
  if (!id) return;
  const p = elPanneau(id);
  const de = formePanneau(p);
  p.hidden = true;
  p._jeton = (p._jeton || 0) + 1;
  ui.tiroir = null;
  majRail();
  const lang = languetteDe(id);
  if (lang) {
    lang.classList.add('attend');
    morph(de, formeLanguette(lang, cotePanneau(p))).then(() => lang.classList.remove('attend'));
    if (rendreFocus) lang.focus();
  }
}
const basculerTiroir = (id) => (ui.tiroir === id ? fermerTiroir() : ouvrirTiroir(id));
function majRail() {
  $$('.languettes [data-panneau]').forEach((b) => b.setAttribute('aria-expanded', String(ui.tiroir === b.dataset.panneau)));
}
function initTiroir(p, id) {
  p.querySelector('.fermer').addEventListener('click', () => fermerTiroir());
  p.addEventListener('click', (e) => e.stopPropagation());
  p.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); fermerTiroir(); } });
}

// ----- Fenêtres -----
const hauteurEntete = () => $('.entete').getBoundingClientRect().bottom;
function placerInitiale(f) {
  const ouvertes = ui.fenetres.filter((x) => !ui.reduites.has(x) && elPanneau(x) && !elPanneau(x).hidden && elPanneau(x) !== f).length;
  const w = Math.round(Math.min(560, Math.max(380, innerWidth * 0.4)));
  const haut = hauteurEntete() + 14;
  const h = Math.round(innerHeight - haut - 84);
  const decale = (ouvertes % 6) * 30;
  f._pos = { x: Math.max(100, innerWidth - w - 28 - decale), y: haut + decale, w, h: Math.max(320, h - decale) };
}
function appliquerPos(f) {
  if (estTelephone() || !f._pos) { for (const k of ['left', 'top', 'width', 'height']) f.style[k] = ''; return; }
  const p = f._pos;
  p.x = Math.min(Math.max(p.x, 90 - p.w), innerWidth - 90);
  p.y = Math.min(Math.max(p.y, hauteurEntete() + 4), innerHeight - 48);
  Object.assign(f.style, { left: `${p.x}px`, top: `${p.y}px`, width: `${p.w}px`, height: `${Math.min(p.h, innerHeight - p.y - 12)}px` });
}
function premierPlan(f) {
  f.style.zIndex = String(++ui.z);
  $$('.fenetre').forEach((x) => x.classList.toggle('active', x === f));
  marquerOuverts();
}
function rendreDeplacable(f) {
  const barre = f.querySelector('.fenetre-barre');
  barre.addEventListener('pointerdown', (e) => {
    if (estTelephone() || e.button !== 0 || e.target.closest('button, a')) return;
    e.preventDefault();
    premierPlan(f);
    const dx = e.clientX - f._pos.x, dy = e.clientY - f._pos.y;
    f.classList.add('deplacee');
    barre.setPointerCapture(e.pointerId);
    const bouger = (m) => { f._pos.x = m.clientX - dx; f._pos.y = m.clientY - dy; appliquerPos(f); };
    const lacher = () => { f.classList.remove('deplacee'); barre.removeEventListener('pointermove', bouger); barre.removeEventListener('pointerup', lacher); barre.removeEventListener('pointercancel', lacher); };
    barre.addEventListener('pointermove', bouger);
    barre.addEventListener('pointerup', lacher);
    barre.addEventListener('pointercancel', lacher);
  });
  // Clavier : Alt + flèches déplace la fenêtre.
  f.addEventListener('keydown', (e) => {
    if (!e.altKey || estTelephone() || !e.key.startsWith('Arrow')) return;
    e.preventDefault();
    const pas = 24;
    if (e.key === 'ArrowLeft') f._pos.x -= pas; if (e.key === 'ArrowRight') f._pos.x += pas;
    if (e.key === 'ArrowUp') f._pos.y -= pas; if (e.key === 'ArrowDown') f._pos.y += pas;
    appliquerPos(f);
  });
  f.addEventListener('pointerdown', () => premierPlan(f));
}

function creerFenetre(sid) {
  const id = `signal-${sid}`;
  let f = elPanneau(id);
  if (f) return f;
  const fiche = etat.fiches.get(sid);
  if (!fiche) return null;
  const s = fiche.tete;
  f = $('#modele-detail').content.firstElementChild.cloneNode(true);
  f.id = `panneau-${id}`;
  f.setAttribute('aria-labelledby', `${f.id}-titre`);
  const h = f.querySelector('h2');
  h.id = `${f.id}-titre`; h.textContent = fiche.libelle; h.tabIndex = -1;
  const c = couleurs(s);
  f.style.setProperty('--teinte', c.teinte);
  f.style.setProperty('--teinte-claire', c.claire);
  f.style.setProperty('--sur-teinte', c.sur);
  remplirTete(f, fiche);
  remplirSujet(f.querySelector('.panneau-corps'), fiche);
  f.hidden = true;
  document.body.append(f);
  f.querySelector('.fermer').addEventListener('click', (e) => { e.stopPropagation(); fermerFenetre(id); });
  f.querySelector('.reduire').addEventListener('click', (e) => { e.stopPropagation(); reduireFenetre(id); });
  f.addEventListener('click', (e) => e.stopPropagation());
  f.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); reduireFenetre(id); } });
  rendreDeplacable(f);
  ui.fenetres.push(id);
  while (ui.fenetres.length > MAX_FENETRES) fermerFenetre(ui.fenetres.find((x) => x !== id), { animer: false });
  return f;
}

// Ouvre la fenêtre d'un sujet ; si on lui passe une actualité, ouvre son sujet et déplie cette actualité.
function ouvrirSignal(cle, depuis = null) {
  const sig = etat.fiches.has(cle) ? null : etat.signaux.find((x) => x.id === cle);
  const sid = sig ? sig.sujet_id : cle;
  ouvrirSujet(sid, depuis);
  if (sig) deplier(sid, sig.id);
}
function deplier(sid, aid) {
  const d = elPanneau(`signal-${sid}`)?.querySelector(`details[data-actualite="${CSS.escape(aid)}"]`);
  if (!d) return;
  d.open = true;
  d.scrollIntoView({ block: 'nearest' });
}

function ouvrirSujet(sid, depuis = null) {
  const id = `signal-${sid}`;
  const f = creerFenetre(sid);
  if (!f) return;
  if (estTelephone()) {
    fermerTiroir({ rendreFocus: false });
    ui.fenetres.filter((x) => x !== id && elPanneau(x) && !elPanneau(x).hidden).forEach((x) => reduireFenetre(x, { focus: false }));
  }
  const duCarreau = depuis?.classList.contains('carreau');
  if (!f.hidden) {
    if (!duCarreau) { premierPlan(f); f.querySelector('h2').focus({ preventScroll: true }); return; }
    f.hidden = true; // recliquer sur le carreau : la fenêtre repart du carreau
  }
  const puce = puceDe(id);
  const de = duCarreau ? formeCarreau(depuis) : puce ? formePuce(puce) : null;
  ui.dernierFocus = document.activeElement;
  if (!f._pos || duCarreau && !ui.reduites.has(id)) placerInitiale(f);
  ui.reduites.delete(id);
  majDock();
  f.hidden = false;
  appliquerPos(f);
  premierPlan(f);
  const jeton = (f._jeton = (f._jeton || 0) + 1);
  f.classList.add('en-morph');
  morph(de || { rect: null }, formeFenetre(f), duCarreau ? { noeud: depuis, sens: 'sortie' } : null).then(() => {
    if (f._jeton !== jeton) return;
    f.classList.remove('en-morph');
    f.classList.remove('entre'); void f.offsetWidth; f.classList.add('entre');
  });
  f.querySelector('h2').focus({ preventScroll: true });
}

function reduireFenetre(id, { focus = true } = {}) {
  const f = elPanneau(id);
  if (!f || f.hidden) return;
  const de = formeFenetre(f);
  f.hidden = true;
  f._jeton = (f._jeton || 0) + 1;
  ui.reduites.add(id);
  majDock();
  marquerOuverts();
  const puce = puceDe(id);
  if (puce) {
    puce.classList.add('attend');
    morph(de, formePuce(puce)).then(() => puce.classList.remove('attend'));
    if (focus) puce.focus({ preventScroll: true });
  }
}

function fermerFenetre(id, { animer = true } = {}) {
  const f = elPanneau(id);
  if (!f) return;
  const puce = puceDe(id);
  const de = !f.hidden ? formeFenetre(f) : puce ? formePuce(puce) : null;
  const avaitFocus = f.contains(document.activeElement) || puce === document.activeElement;
  f.remove();
  ui.fenetres = ui.fenetres.filter((x) => x !== id);
  ui.reduites.delete(id);
  majDock();
  marquerOuverts();
  const c = carreauDe(id);
  if (animer && de && c) {
    c.classList.add('attend');
    morph(de, formeCarreau(c), { noeud: c, sens: 'entree' }).then(() => c.classList.remove('attend'));
  }
  if (avaitFocus) {
    const cible = c || (ui.dernierFocus && document.contains(ui.dernierFocus) ? ui.dernierFocus : $('#mosaique'));
    cible.focus?.({ preventScroll: true });
  }
}

// Épingle d'un carreau : range le signal dans le dock sans l'ouvrir (à lire plus tard) ; un second clic le retire.
function rangerPlusTard(sid, carreauEl) {
  const id = `signal-${sid}`;
  if (ui.fenetres.includes(id)) { fermerFenetre(id); return; }
  if (!creerFenetre(sid)) return;
  ui.reduites.add(id);
  majDock();
  marquerOuverts();
  const puce = puceDe(id);
  if (puce && carreauEl) {
    puce.classList.add('attend');
    morph(formeCarreau(carreauEl), formePuce(puce), { noeud: carreauEl, sens: 'sortie' }).then(() => puce.classList.remove('attend'));
  }
}

function majDock() {
  const dock = $('#dock');
  const presentes = new Map($$('.puce-dock', dock).map((d) => [d.dataset.fenetre, d]));
  for (const id of ui.fenetres.filter((x) => ui.reduites.has(x))) {
    if (presentes.has(id)) { presentes.delete(id); continue; }
    const fi = etat.fiches.get(id.slice(7));
    const s = fi?.tete;
    const titre = fi?.libelle || 'Sujet';
    const ouvrir = el('button', { type: 'button', class: 'puce-ouvrir', title: titre, 'aria-label': `Rouvrir : ${titre}` }, [
      el('span', { class: 'pastille', 'aria-hidden': 'true' }), el('span', { class: 'puce-titre', text: titre }),
    ]);
    ouvrir.firstChild.style.background = s ? couleurs(s).teinte : '#fff';
    ouvrir.addEventListener('click', (e) => { e.stopPropagation(); ouvrirSignal(id.slice(7), ouvrir); });
    const croix = el('button', { type: 'button', class: 'puce-fermer', title: 'Retirer du dock', 'aria-label': `Retirer du dock : ${titre}` }, [icone('M6 6l12 12M18 6L6 18', 'i-croix')]);
    croix.addEventListener('click', (e) => { e.stopPropagation(); fermerFenetre(id); });
    dock.append(el('div', { class: 'puce-dock', 'data-fenetre': id }, [ouvrir, croix]));
  }
  presentes.forEach((d) => d.remove());
  dock.hidden = !ui.reduites.size;
  document.body.classList.toggle('avec-dock', !!ui.reduites.size);
}

// En-tête marine du détail : étiquettes, titre, provenance (comme sur la maquette).
function remplirTete(p, f) {
  const t = etat.taxo;
  const tete = p.querySelector('.panneau-tete');
  const champ = t.champ?.[f.champ_principal]?.libelle || '';
  const axe = f.axe && etat.axes[f.axe];
  tete.prepend(el('div', { class: 'tete-etiquettes' }, [
    el('span', { class: 'c-champ', text: champ }),
    axe ? el('span', { class: 'puce-tendance', text: axe.statut === 'etabli' ? 'Tendance établie' : axe.statut === 'emergent' ? 'Tendance émergente' : 'À surveiller' }) : null,
    f.pepite ? el('span', { class: 'c-pepite', text: 'Pépite' }) : null,
  ]));
  tete.append(el('p', { class: 'tete-meta', text: [`Sujet · ${pluriel(f.signaux.length, 'actualité', 'actualités')}`, pluriel(f.sources.length, 'source', 'sources'), f.derniere ? `dernière le ${dateFr(f.derniere)}` : null].filter(Boolean).join(' · ') }));
}

// Corps de la fenêtre d'un sujet : ses mesures, puis une ligne par actualité (source, date, fiabilité, verdict),
// qui se déplie sur le détail complet de l'actualité et sa double lecture.
function remplirSujet(corps, f) {
  const n = f.signaux.length;
  ajouter(corps,
    el('div', { class: 'mesures' }, [
      mesure('Force', f.force, 'imp'),
      mesure('Écho', f.echo, 'echo', 6, `${f.echo}${f.echo_provisoire ? '*' : ''}`),
      mesure('Rythme 30 j', f.n30, 'rythme', 5),
    ]),
    el('p', { class: 'note', text: `Force : la plus forte importance parmi ses actualités. Écho : sources indépendantes en 30 jours. Rythme : actualités publiées en 30 jours (5 pour une tendance émergente).${f.echo_provisoire ? ' * Écho provisoire : moins de 30 jours d\'historique.' : ''}` }),
    f.pepite ? el('div', { class: 'encadre pepite', text: `Pépite : sujet encore peu relayé (${pluriel(f.echo, 'source', 'sources')}), mais porté par au moins une actualité importante, fiable et innovante.` }) : null,
    el('h3', { class: 'actualites-titre', text: `Actualités (${n})` }),
  );
  const liste = el('ul', { class: 'actualites' });
  for (const s of f.signaux) {
    const q = qualif(s);
    const corpsA = el('div', { class: 'actualite-corps' });
    const d = el('details', { class: 'actualite', 'data-actualite': s.id }, [
      el('summary', {}, [
        el('span', { class: 'a-titre', text: s.titre_fr }),
        el('span', { class: 'a-ligne' }, [
          el('span', { class: 'a-source', text: [s.origine.source_nom, s.pays, dateCourte(datePub(s))].filter(Boolean).join(' · ') }),
          el('span', { class: `a-fiab${s.fiabilite < 40 ? ' faible' : ''}`, title: `Fiabilité de cette actualité : ${s.fiabilite}/100` }, [jauge(s.fiabilite), el('span', { text: `fiabilité ${s.fiabilite}` })]),
          el('span', { class: q.cls, text: q.lib }),
          s.pepite ? el('span', { class: 'c-pepite', text: 'Pépite' }) : null,
        ]),
      ]),
      corpsA,
    ]);
    let rempli = false;
    const remplir = () => { if (!rempli) { rempli = true; remplirDetail(corpsA, s); } };
    d.addEventListener('toggle', () => { if (d.open) remplir(); });
    if (n === 1) { d.open = true; remplir(); }
    liste.append(el('li', {}, [d]));
  }
  corps.append(liste);
}

/* ---------------- Détail d'un signal ---------------- */
function mesure(lib, val, cls, max = 100, texte) {
  const barre = el('span', { class: 'barre', 'aria-hidden': 'true' }, [el('span')]);
  barre.firstChild.style.width = `${Math.min(100, (val / max) * 100)}%`;
  return el('div', { class: `mesure ${cls}` }, [el('span', { text: lib }), barre, el('strong', { text: texte ?? String(val) })]);
}

const LIB_IMP = { ampleur: 'Ampleur', profondeur: 'Profondeur', nouveaute: 'Nouveauté', proximite: 'Proximité', transferabilite: 'Transférabilité TPE' };
const LIB_FIA = { provenance: 'Provenance', methode: 'Méthode', transparence: 'Transparence' };
const LIB_DIV = { importance: 'importance', fiabilite: 'fiabilité', verdict: 'verdict', pertinence: 'pertinence', nature: 'nature' };

function remplirDetail(corps, s) {
  const t = etat.taxo;
  const verdict = (s.nature || 'innovation') === 'innovation' ? (t.verdict?.[s.verdict] || s.verdict) : (t.nature?.[s.nature] || s.nature);
  const champ = t.champ?.[s.champ_principal]?.libelle || '';
  const axe = s.axe && etat.axes[s.axe];
  ajouter(corps, 
    (s.divergences || []).length ? el('p', { class: 'puce-div', text: `≠ Lectures divergentes (${s.divergences.map((d) => LIB_DIV[d] || d).join(', ')})` }) : null,
    el('p', { class: 'd-meta', text: [champ, s.nb_lectures === 1 ? 'une seule lecture' : 'double lecture', `langue d'origine : ${langue(s.origine.langue)}`].filter(Boolean).join(' · ') }),
    el('div', { class: 'mesures' }, [
      mesure('Importance', s.importance, 'imp'),
      mesure('Fiabilité', s.fiabilite, 'fiab'),
    ]),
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
  $('#reinit-acces').addEventListener('click', () => { a = { ...ACCES_DEFAUT }; try { localStorage.removeItem('sismo-acces'); localStorage.removeItem('sismo-visite'); } catch { /* */ } synchro(); appliquerAcces(a); dessiner(); });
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

/* ---------------- Améliorer la détection ---------------- */
const DEPOT = 'Famickael/sismo';
function domaineDe(url) {
  try { const h = new URL(url).hostname.toLowerCase(); return h.startsWith('www.') ? h.slice(4) : h; } catch { return ''; }
}
function initAmeliorer() {
  const dom = etat.suivies?.domaines || {};
  const n = (etat.suivies?.sources || []).length;
  $('#nb-sources-suivies').textContent = n ? `Sismo suit aujourd'hui ${n} sources.` : '';
  $('#form-proposer').addEventListener('submit', (e) => {
    e.preventDefault();
    const zone = $('#reponse-proposer');
    let brut = $('#adresse-proposee').value.trim();
    if (brut && !/^https?:\/\//i.test(brut)) brut = `https://${brut}`;
    const d = domaineDe(brut);
    if (!d || !d.includes('.') || !/^https?:$/.test(new URL(brut).protocol)) {
      zone.replaceChildren(el('p', { class: 'encadre', text: 'Cette adresse n\'est pas lisible. Exemple : https://www.exemple.fr' }));
      return;
    }
    const suivi = Object.entries(dom).find(([k]) => d === k || d.endsWith(`.${k}`) || k.endsWith(`.${d}`));
    if (suivi) {
      zone.replaceChildren(el('div', { class: 'encadre succes' }, [el('strong', { text: 'Déjà suivi. ' }), `Merci ! Ce site fait déjà partie de la veille (source « ${suivi[1]} »).`]));
      return;
    }
    const lien = `https://github.com/${DEPOT}/issues/new?template=proposition-source.yml&title=${encodeURIComponent(`Proposition de site : ${d}`)}&adresse=${encodeURIComponent(brut)}`;
    zone.replaceChildren(el('div', { class: 'encadre succes' }, [
      el('strong', { text: 'Merci ! ' }),
      `${d} n'est pas encore suivi. Confirmez la proposition sur GitHub : Sismo lira le site à la prochaine passe, vérifiera qu'il entre dans le périmètre et l'ajoutera à la veille s'il est pertinent.`,
      el('p', {}, [el('a', { class: 'bouton-jaune', href: lien, target: '_blank', rel: 'noopener noreferrer', text: 'Envoyer la proposition sur GitHub' })]),
      el('p', { class: 'note', text: 'Un compte GitHub est nécessaire ; la proposition est publique. La réponse arrivera sur le ticket.' }),
    ]));
  });
}

/* ---------------- Visite guidée ---------------- */
const ETAPES_VISITE = [
  { cible: () => $('.mosaique:not([hidden]) .case, .liste:not([hidden]) .case'), titre: 'Les sujets', texte: 'Chaque carreau est un sujet, qui regroupe les actualités repérées dans les sources suivies. Plus il est grand et à gauche (en haut sur téléphone), plus il est fort.' },
  { cible: () => $('.case .c-haut'), titre: 'Les étiquettes', texte: 'Le champ d\'application, puis la nature : un verdict d\'innovation, « Éclairage » pour un résultat de recherche, « Contexte » pour une donnée de situation. Cliquez sur une étiquette pour ne garder que les sujets qui la portent ; recliquez pour l\'enlever.' },
  { cible: () => $('.case .c-bas'), titre: 'Actualités et écho', texte: 'La pile donne le nombre d\'actualités du sujet ; l\'onde et le chiffre, le nombre de sources indépendantes qui en parlent. Un sujet peu repris mais porté par une actualité importante et fiable : c\'est une pépite.' },
  { cible: () => $('.case .c-ranger'), titre: 'À lire plus tard', texte: 'L\'épingle range le sujet dans le dock, en bas de l\'écran, sans l\'ouvrir.' },
  { cible: () => $('.case .carreau'), titre: 'Ouvrir un sujet', texte: 'Un clic ouvre le sujet dans une fenêtre : une ligne par actualité, avec sa source, sa date et sa fiabilité ; elle se déplie sur le détail et le lien vers la source. Déplacez la fenêtre par sa barre de titre, réduisez-la dans le dock ou fermez-la.' },
  { cible: () => $('.axe-importance:not([hidden])'), titre: 'Faire défiler', texte: 'Les sujets vont du plus fort au moins fort, de gauche à droite. Le curseur montre où vous êtes ; un clic sur la flèche y amène.' },
  { cible: () => $('#languettes-gauche'), titre: 'Les réglages', texte: 'Filtres, tendances (les sujets qui montent), synthèse par thématique, fonctionnement et calculs, journal de la dernière passe et accessibilité.' },
  { cible: () => $('#lancer-sismographe'), titre: 'Le sismographe', texte: 'Il enregistre l\'activité du mois, puis dessine la carte des sujets du moment : chaque sujet est un épicentre, d\'autant plus fort qu\'il est important et repris. La carte est recalculée à chaque passe.' },
  { cible: () => $('#languettes-droite [data-panneau="ameliorer"]'), titre: 'Améliorer la détection', texte: 'Proposez un site à suivre : Sismo dit s\'il est déjà suivi, sinon il le vérifie et l\'ajoute à la veille s\'il est pertinent.' },
];
const visite = { i: 0, actifs: [] };
function lireVisite() { try { return localStorage.getItem('sismo-visite') || ''; } catch { return ''; } }
function ecrireVisite(v) { try { localStorage.setItem('sismo-visite', v); } catch { /* navigation privée */ } }
function proposerVisite() {
  if (lireVisite() || !etat.signaux.length) return;
  $('#visite-offre').hidden = false;
}
function lancerVisite() {
  $('#visite-offre').hidden = true;
  fermerTiroir({ rendreFocus: false });
  visite.actifs = ETAPES_VISITE.filter((e) => { const n = e.cible(); return n && visible(n.getBoundingClientRect()); });
  if (!visite.actifs.length) return;
  visite.retour = document.activeElement;
  visite.i = 0;
  $('#visite').hidden = false;
  montrerEtape();
}
function finirVisite() {
  $('#visite').hidden = true;
  ecrireVisite('vue');
  removeEventListener('resize', montrerEtape);
  visite.retour?.focus?.({ preventScroll: true });
}
function montrerEtape() {
  const e = visite.actifs[visite.i];
  const n = e.cible();
  if (!n) { finirVisite(); return; }
  n.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const r = n.getBoundingClientRect(), m = 6;
  Object.assign($('#visite-trou').style, { left: `${r.left - m}px`, top: `${r.top - m}px`, width: `${r.width + 2 * m}px`, height: `${r.height + 2 * m}px` });
  $('#visite-etape').textContent = `${visite.i + 1} sur ${visite.actifs.length}`;
  $('#visite-titre').textContent = e.titre;
  $('#visite-texte').textContent = e.texte;
  $('#visite-prec').hidden = visite.i === 0;
  $('#visite-suiv').textContent = visite.i === visite.actifs.length - 1 ? 'Terminer' : 'Suivant';
  const b = $('#visite-bulle');
  const bw = Math.min(360, innerWidth - 24), bh = b.offsetHeight || 200;
  let x = r.right + 18, y = r.top;
  if (x + bw > innerWidth - 12) x = r.left - bw - 18;
  if (x < 12) { x = Math.min(Math.max(12, r.left), innerWidth - bw - 12); y = r.bottom + 18 + bh > innerHeight ? r.top - bh - 18 : r.bottom + 18; }
  y = Math.min(Math.max(12, y), innerHeight - bh - 12);
  Object.assign(b.style, { left: `${x}px`, top: `${y}px`, width: `${bw}px` });
  $('#visite-titre').focus({ preventScroll: true });
}
function initVisite() {
  $('#visite-commencer').addEventListener('click', () => { addEventListener('resize', montrerEtape); lancerVisite(); });
  $('#visite-plus-tard').addEventListener('click', () => { $('#visite-offre').hidden = true; });
  $('#visite-jamais').addEventListener('click', () => { $('#visite-offre').hidden = true; ecrireVisite('jamais'); });
  $('#visite-passer').addEventListener('click', finirVisite);
  $('#visite-prec').addEventListener('click', () => { visite.i = Math.max(0, visite.i - 1); montrerEtape(); });
  $('#visite-suiv').addEventListener('click', () => { if (visite.i >= visite.actifs.length - 1) finirVisite(); else { visite.i += 1; montrerEtape(); } });
  $('#visite').addEventListener('click', (e) => e.stopPropagation());
  $('#visite-offre').addEventListener('click', (e) => e.stopPropagation());
  $('#visite').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); finirVisite(); }
    else if (e.key === 'ArrowRight') $('#visite-suiv').click();
    else if (e.key === 'ArrowLeft' && visite.i > 0) $('#visite-prec').click();
    else if (e.key === 'Tab') { // le focus reste dans la bulle
      const b = $$('#visite-bulle button:not([hidden]), #visite-titre');
      const i = b.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); b[b.length - 1].focus(); }
      else if (!e.shiftKey && i === b.length - 1) { e.preventDefault(); b[0].focus(); }
    }
  });
  $$('.revoir-visite').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); addEventListener('resize', montrerEtape); lancerVisite(); }));
}

/* ---------------- Sismographe ---------------- */
// Lancement : un stylet enregistre l'activité des 30 derniers jours (une salve par jour, d'autant plus ample que
// les signaux du jour sont nombreux et importants), puis le tracé descend en frise et la carte des sujets apparaît :
// chaque sujet est un épicentre placé dans la région de son champ, avec une onde par signal.
const SISMO = { fenetre: 60, anims: [], raf: 0, premices: null, base: [], timers: [] };
function svgEl(tag, attrs = {}, enfants = []) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  for (const e of enfants) n.append(e);
  return n;
}
function aleaDe(texte) { let h = 2166136261; for (const c of texte) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; }
const isoMoins = (iso, j) => new Date(Date.parse(iso) - j * 864e5).toISOString().slice(0, 10);
// Date qui place un signal dans le temps : sa publication si elle est plausible, sinon sa détection.
const dateDe = (s) => { const p = s.origine?.date_pub || ''; return p.length === 10 && p <= s.date_detection ? p : s.date_detection; };
const moyenne = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
const POIDS_VERDICT = { rupture: 1, amelioration: 0.7, a_instruire: 0.5, deja_connu: 0.1, effet_annonce: 0 };
const libTaxo = (dim, v) => { const t = etat.taxo[dim]?.[v]; return typeof t === 'string' ? t : t?.libelle || v; };

// Les filtres de la personne, en clair.
function libellesFiltres() {
  const f = etat.filtres, l = [];
  for (const dim of ['champ', 'nature', 'verdict', 'domaine', 'objet', 'zone']) for (const v of f[dim]) l.push(libTaxo(dim, v));
  for (const v of f.axe) l.push(`Tendance : ${etat.sujets[v]?.libelle || etat.axes[v]?.libelle || v}`);
  for (const v of f.langue) l.push(`Langue : ${langue(v)}`);
  if (f.texte) l.push(`« ${f.texte} »`);
  if (f.pepites) l.push('Pépites');
  if (f.divergences) l.push('Lectures divergentes');
  if (f.impMin) l.push(`Importance au moins ${f.impMin}`);
  if (f.fiabMin) l.push(`Fiabilité au moins ${f.fiabMin}`);
  if (f.periode !== 90) l.push(`${f.periode} derniers jours`);
  return l;
}

function donneesSismo(base) {
  const fin = etat.info.date || etat.signaux.map((s) => s.date_detection).sort().at(-1);
  const jours = [];
  for (let i = SISMO.fenetre - 1; i >= 0; i--) jours.push(isoMoins(fin, i));
  const debut = jours[0], l14 = isoMoins(fin, 13), l30 = isoMoins(fin, 29);
  const parJour = Object.fromEntries(jours.map((j) => [j, { n: 0, imp: 0 }]));
  const groupes = new Map();
  for (const s of base) {
    const d = dateDe(s);
    if (parJour[d]) { parJour[d].n += 1; parJour[d].imp += s.importance; }
    const cle = s.sujet_id || s.sujet_cle || s.id;
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(s);
  }
  const sujets = [...groupes].map(([cle, l]) => {
    const champs = {};
    for (const s of l) champs[s.champ_principal] = (champs[s.champ_principal] || 0) + 1;
    const imp = moyenne(l.map((s) => s.importance));
    const origines = new Set(l.map((s) => s.origine.domaine_editorial)).size;
    const notesNouv = l.flatMap((s) => Object.values(s.lectures || {}).map((x) => x?.notes_importance?.nouveaute)).filter((x) => typeof x === 'number');
    const nouv = notesNouv.length ? moyenne(notesNouv) : imp / 20;
    const qualite = moyenne(l.map((s) => { const n = s.nature || 'innovation'; return n === 'innovation' ? POIDS_VERDICT[s.verdict] ?? 0.3 : n === 'connaissance' ? 0.5 : 0.2; }));
    const dates = l.map(dateDe);
    const r14 = dates.filter((d) => d >= l14).length, dansFenetre = dates.filter((d) => d >= debut).length;
    const s30 = l.filter((s) => dateDe(s) >= l30), o30 = new Set(s30.map((s) => s.origine.domaine_editorial)).size;
    const elan = Math.min(1, (r14 + 0.5 * (l.length - r14)) / 3);
    const diffusion = origines >= 3 ? 1 : origines === 2 ? 0.8 : 0.45;
    const potentiel = Math.round(100 * (0.3 * imp / 100 + 0.2 * Math.min(5, nouv) / 5 + 0.15 * qualite + 0.2 * elan + 0.15 * diffusion));
    const statut = etat.axes?.[cle]?.statut || '';
    let trajectoire;
    if (statut === 'emergent') trajectoire = 'Déjà tendance émergente : reste à tenir le seuil pour devenir établie.';
    else if (statut === 'etabli') trajectoire = 'Tendance établie.';
    else {
      const manque = Math.max(0, 5 - s30.length), manqueO = Math.max(0, 3 - o30), rythme = dansFenetre / SISMO.fenetre;
      if (!manque && !manqueO) trajectoire = 'Au seuil d\'une tendance émergente : la révision du lundi tranchera.';
      else {
        const j = rythme ? Math.ceil(Math.max(manque, manqueO * 1.5) / rythme) : Infinity;
        trajectoire = j <= 120
          ? `Au rythme observé (${dansFenetre} signa${dansFenetre > 1 ? 'ux' : 'l'} en ${SISMO.fenetre} jours), seuil d'une tendance émergente vers le ${dateFr(isoMoins(fin, -j))}.`
          : `Rythme encore faible (${dansFenetre} signa${dansFenetre > 1 ? 'ux' : 'l'} en ${SISMO.fenetre} jours) : à guetter, sans échéance prévisible.`;
      }
    }
    const pourquoi = [];
    if (imp >= 62) pourquoi.push(`importance ${Math.round(imp)}`);
    if (nouv >= 3.5) pourquoi.push('nouveauté marquée');
    if (l.some((s) => s.verdict === 'rupture')) pourquoi.push('rupture');
    else if (l.some((s) => s.verdict === 'amelioration')) pourquoi.push('amélioration documentée');
    if (l.some((s) => s.pepite)) pourquoi.push('pépite');
    if (r14) pourquoi.push(`${r14} signa${r14 > 1 ? 'ux' : 'l'} ces 14 jours`);
    pourquoi.push(origines >= 2 ? `${origines} sources indépendantes` : 'une seule source : signal faible');
    return {
      cle, signaux: l.sort((a, b) => b.importance - a.importance),
      libelle: etat.sujets?.[cle]?.libelle || l[0].sujet_libelle || l[0].titre_fr,
      champ: Object.entries(champs).sort((a, b) => b[1] - a[1])[0][0],
      imp: Math.round(imp), origines, potentiel, trajectoire, pourquoi, statut,
      niveau: potentiel >= 70 ? 'fort' : potentiel >= 55 ? 'moyen' : 'faible',
      magnitude: imp / 100 * (1 + Math.log2(l.length)) + origines * 0.15,
      nouveau: l.some((s) => s.date_detection === fin),
      innovations: l.filter((s) => (s.nature || 'innovation') === 'innovation').length,
    };
  }).sort((a, b) => b.magnitude - a.magnitude);
  const premices = sujets.filter((x) => x.statut !== 'etabli').sort((a, b) => b.potentiel - a.potentiel || b.imp - a.imp).slice(0, 5);
  premices.forEach((x, i) => { x.rangPremice = i + 1; });
  return { fin, jours, parJour, sujets, premices };
}

function placerSujets(sujets, regions) {
  const places = [];
  const mags = sujets.map((x) => x.magnitude), min = Math.min(...mags), ecart = Math.max(1e-6, Math.max(...mags) - min);
  for (const reg of regions) {
    const liste = sujets.filter((x) => x.champ === reg.cle);
    const rMin = 4, rMax = Math.max(12, Math.min(reg.h, reg.w) * 0.12);
    const deja = [];
    liste.forEach((x) => {
      // Échelle étalée entre le plus faible et le plus fort sujet : l'écart de magnitude se voit.
      x.r = rMin + (rMax - rMin) * ((x.magnitude - min) / ecart) ** 0.9;
      if (x.rangPremice) x.r = Math.max(x.r, 9);
      x.portee = x.r * (1 + Math.max(0, Math.min(3, x.signaux.length - 1)) * 0.5);
      const alea = aleaDe(x.cle);
      let ang = alea() * Math.PI * 2, rayon = 0, essai = 0, cx = reg.cx, cy = reg.cy;
      while (essai++ < 500) {
        cx = reg.cx + Math.cos(ang) * rayon * 1.25; cy = reg.cy + Math.sin(ang) * rayon * 0.8;
        const dedans = cx - x.r > reg.x + 8 && cx + x.r < reg.x + reg.w - 8 && cy - x.r > reg.y + 30 && cy + x.r < reg.y + reg.h - 8;
        if (dedans && deja.every((d) => Math.hypot(d.cx - cx, d.cy - cy) > d.portee + x.portee + 6)) break;
        ang += 2.39996; rayon += 2.2;
      }
      x.cx = cx; x.cy = cy; deja.push(x); places.push(x);
    });
  }
  return places;
}

function etatSismo(texte) { const e = $('#sismo-etat'); e.textContent = texte; e.hidden = !texte; }
function plusTard(f, ms) { SISMO.timers.push(setTimeout(f, ms)); }
function arreterSismo() {
  SISMO.anims.forEach((a) => a.cancel()); SISMO.anims = []; cancelAnimationFrame(SISMO.raf);
  SISMO.timers.forEach(clearTimeout); SISMO.timers = [];
}

function tracerSismo({ animer }) {
  const svg = $('#sismo-svg'), scene = $('#sismo-scene');
  arreterSismo();
  const W = scene.clientWidth, H = scene.clientHeight;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.replaceChildren();
  $('#sismo-detail').hidden = true; $('#sismo-bulle').hidden = true;
  const d = donneesSismo(SISMO.base);
  SISMO.donnees = d;
  const tels = W < 560;

  // --- Frise : le tracé du sismographe ---
  const fx = 24, fw = W - 48;
  const fy = animer ? H * 0.46 : H - 46, fa = animer ? Math.min(150, H * 0.22) : 26;
  const maxJ = Math.max(1, ...d.jours.map((j) => d.parJour[j].imp));
  const pas = fw / d.jours.length;
  const pts = [];
  d.jours.forEach((j, i) => {
    const a = d.parJour[j].imp / maxJ, alea = aleaDe(j);
    const n = 10;
    for (let k = 0; k < n; k++) {
      const t = k / n, x = fx + (i + t) * pas;
      const enveloppe = Math.exp(-((t - 0.35) ** 2) / 0.03); // salve au milieu de la journée
      const bruit = (alea() - 0.5) * 0.06;
      pts.push([x, (Math.sin(t * Math.PI * 9) * a * enveloppe * 0.95 + bruit) * fa]);
    }
  });
  pts.push([fx + fw, 0]);
  const chemin = 'M' + pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L');
  const frise = svgEl('g', { class: 'sismo-frise', transform: `translate(0 ${fy})` });
  const grille = svgEl('g', { class: 'sismo-grille', 'aria-hidden': 'true' });
  let derniereDate = -1e9;
  d.jours.forEach((j, i) => {
    if ((d.jours.length - 1 - i) % 14 !== 0) return; // une date toutes les deux semaines, la dernière comprise
    const x = fx + i * pas;
    grille.append(svgEl('line', { x1: x, x2: x, y1: -fa, y2: fa, class: 'sismo-jour' }));
    if (x - derniereDate < 46) return;
    const t = svgEl('text', { x: x + 3, y: fa + 14, class: 'sismo-date' }); t.textContent = dateCourte(j); grille.append(t);
    derniereDate = x;
  });
  grille.append(svgEl('line', { x1: fx, x2: fx + fw, y1: 0, y2: 0, class: 'sismo-axe' }));
  const trace = svgEl('path', { d: chemin, class: 'sismo-trace' });
  frise.append(grille, trace);
  svg.append(frise);
  $('#sismo-resume').textContent = `Activité de ${SISMO.base.length} signaux sur ${SISMO.fenetre} jours, ${d.sujets.length} sujets. Prémices : ${d.premices.map((x) => `${x.libelle} (potentiel ${x.potentiel})`).join(' ; ') || 'aucune'}.`;

  // --- Carte des sujets : seulement les champs présents dans les filtres ---
  const champs = Object.keys(etat.taxo.champ || {}).filter((c) => d.sujets.some((x) => x.champ === c));
  const haut = 8, basCarte = H - 92;
  const cols = tels || champs.length === 1 ? 1 : 2, lignes = Math.ceil(champs.length / cols);
  const rw = (W - 48 - (cols - 1) * 14) / cols, rh = (basCarte - haut - (lignes - 1) * 14) / Math.max(1, lignes);
  const regions = champs.map((cle, i) => {
    const x = 24 + (i % cols) * (rw + 14), y = haut + Math.floor(i / cols) * (rh + 14);
    return { cle, x, y, w: rw, h: rh, cx: x + rw / 2, cy: y + rh / 2 + 10 };
  });
  const carte = svgEl('g', { class: 'sismo-carte' });
  for (const r of regions) {
    const c = etat.taxo.champ[r.cle];
    const g = svgEl('g', { class: 'sismo-region' });
    const rect = svgEl('rect', { x: r.x, y: r.y, width: r.w, height: r.h, rx: 18 });
    rect.style.setProperty('--teinte', c.couleur);
    const t = svgEl('text', { x: r.x + 16, y: r.y + 24, class: 'sismo-region-nom' }); t.textContent = c.libelle;
    t.style.setProperty('--teinte', c.couleur);
    g.append(rect);
    for (let k = 1; k <= 3; k++) g.append(svgEl('ellipse', { cx: r.cx, cy: r.cy, rx: r.w * 0.16 * k, ry: r.h * 0.13 * k, class: 'sismo-niveau' }));
    g.append(t);
    carte.append(g);
  }
  const places = placerSujets(d.sujets, regions);
  const noms = svgEl('g', { class: 'sismo-noms', 'aria-hidden': 'true' });
  places.forEach((x, rang) => {
    const coul = etat.taxo.champ[x.champ]?.couleur || '#111156';
    const g = svgEl('g', { class: `sismo-epi${x.statut ? ` ${x.statut}` : ''}${x.nouveau ? ' nouveau' : ''}${x.rangPremice ? ' premice' : ''}`, tabindex: '0', role: 'button', 'aria-label': `${x.libelle} : ${x.signaux.length} signaux, ${x.origines} source(s), importance moyenne ${x.imp}, potentiel ${x.potentiel}${x.rangPremice ? `, prémice numéro ${x.rangPremice}` : ''}${x.statut ? `, ${libStatut(x.statut)}` : ''}` });
    g.style.setProperty('--teinte', coul);
    const n = Math.max(0, Math.min(3, x.signaux.length - 1)); // une onde par signal au-delà du premier
    const ondes = [];
    for (let k = n; k >= 1; k--) ondes.push(svgEl('circle', { cx: x.cx, cy: x.cy, r: x.r * (1 + k * 0.5), class: 'sismo-onde' }));
    const coeur = svgEl('circle', { cx: x.cx, cy: x.cy, r: x.r, class: 'sismo-coeur' });
    g.append(...ondes, coeur);
    if (x.nouveau) {
      const rep = svgEl('circle', { cx: x.cx, cy: x.cy, r: x.r, class: 'sismo-replique' });
      rep.style.animationDelay = `${(aleaDe(x.cle + 'r')() * 4).toFixed(2)}s`; // répliques désynchronisées
      g.append(rep);
    }
    if (x.rangPremice) {
      const rg = svgEl('g', { class: 'sismo-rang' });
      rg.append(svgEl('circle', { cx: x.cx + x.r * 0.75, cy: x.cy - x.r * 0.75, r: 9 }));
      const t = svgEl('text', { x: x.cx + x.r * 0.75, y: x.cy - x.r * 0.75 + 3.6, 'text-anchor': 'middle' }); t.textContent = String(x.rangPremice);
      rg.append(t); g.append(rg); x.marque = rg;
    }
    g.addEventListener('pointerenter', () => bulleSismo(x, g));
    g.addEventListener('focus', () => bulleSismo(x, g));
    g.addEventListener('pointerleave', () => { $('#sismo-bulle').hidden = true; });
    g.addEventListener('blur', () => { $('#sismo-bulle').hidden = true; });
    g.addEventListener('click', (e) => { e.stopPropagation(); detailSismo(x); });
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); detailSismo(x); } });
    carte.append(g);
    x.g = g; x.ondes = ondes; x.coeur = coeur; x.rang = rang;
  });
  // Noms : prémices d'abord, puis les sujets les plus forts, posés seulement s'ils ne chevauchent rien.
  const boites = places.map((x) => ({ x1: x.cx - x.r, x2: x.cx + x.r, y1: x.cy - x.r, y2: x.cy + x.r }));
  const libre = (b) => boites.every((o) => b.x2 < o.x1 || b.x1 > o.x2 || b.y2 < o.y1 || b.y1 > o.y2);
  let poses = 0;
  const ordre = [...places].sort((a, b) => (a.rangPremice || 99) - (b.rangPremice || 99) || b.magnitude - a.magnitude);
  for (const x of ordre) {
    if (poses >= (tels ? 5 : 14) || (x.r < 9 && !x.rangPremice)) continue;
    const txt = x.libelle.length > 30 ? `${x.libelle.slice(0, 28)}…` : x.libelle;
    const lw = txt.length * 6.1, reg = regions.find((r) => r.cle === x.champ);
    const cx = Math.max(reg.x + 8 + lw / 2, Math.min(x.cx, reg.x + reg.w - 8 - lw / 2));
    const essais = [x.cy + x.portee + 13, x.cy - x.portee - 5].map((y) => ({ y, b: { x1: cx - lw / 2, x2: cx + lw / 2, y1: y - 11, y2: y + 3 } }));
    const ok = essais.find(({ b }) => b.y2 < reg.y + reg.h - 4 && b.y1 > reg.y + 30 && libre(b));
    if (!ok) continue;
    const t = svgEl('text', { x: cx, y: ok.y, class: `sismo-nom${x.rangPremice ? ' fort' : ''}`, 'text-anchor': 'middle' }); t.textContent = txt;
    noms.append(t); boites.push(ok.b); poses++;
  }
  carte.append(noms);
  svg.append(carte);

  if (!animer) { carte.classList.add('vue'); listePremices(d, false); etatSismo(''); return; }

  // --- Animation : enregistrement, épicentres, puis prémices ---
  $('#sismo-premices').replaceChildren(el('p', { class: 'sismo-attente', text: 'Prémices : calcul après l\'enregistrement…' }));
  etatSismo(`Enregistrement de ${SISMO.base.length} signa${SISMO.base.length > 1 ? 'ux' : 'l'} sur ${SISMO.fenetre} jours…`);
  const L = trace.getTotalLength();
  const DUREE = 2800;
  trace.style.strokeDasharray = `${L}`;
  const stylet = svgEl('g', { class: 'sismo-stylet' }, [svgEl('line', { x1: 0, y1: -fa - 40, x2: 0, y2: 0, class: 'sismo-bras' }), svgEl('circle', { cx: 0, cy: 0, r: 4.5, class: 'sismo-pointe' })]);
  frise.append(stylet);
  carte.style.opacity = '0';
  const a1 = trace.animate([{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: DUREE, easing: 'linear', fill: 'forwards' });
  SISMO.anims.push(a1);
  const debut = performance.now();
  const suivre = (t) => {
    const k = Math.min(1, (t - debut) / DUREE), pt = trace.getPointAtLength(k * L);
    stylet.setAttribute('transform', `translate(${pt.x} ${pt.y})`);
    if (k < 1) SISMO.raf = requestAnimationFrame(suivre);
  };
  SISMO.raf = requestAnimationFrame(suivre);
  a1.finished.then(() => {
    etatSismo(`Repérage des épicentres : ${d.sujets.length} sujet${d.sujets.length > 1 ? 's' : ''}…`);
    stylet.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' });
    const sy = 26 / fa, dy = (H - 46) - fy;
    SISMO.anims.push(frise.animate([{ transform: `translate(0px, ${fy}px) scale(1, 1)` }, { transform: `translate(0px, ${fy + dy}px) scale(1, ${sy})` }], { duration: 700, easing: COURBE, fill: 'forwards' }));
    const a3 = carte.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 250, fill: 'forwards' });
    SISMO.anims.push(a3);
    const pasEpi = Math.min(28, 1400 / Math.max(1, places.length));
    places.forEach((x) => {
      const delai = 350 + x.rang * pasEpi;
      SISMO.anims.push(x.coeur.animate([{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1.25)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 1 }], { duration: 520, delay: delai, easing: 'ease-out', fill: 'backwards' }));
      x.ondes.forEach((o, k) => SISMO.anims.push(o.animate([{ transform: 'scale(.2)', opacity: 0.9 }, { transform: 'scale(1)', opacity: 1 }], { duration: 900, delay: delai + 120 + k * 90, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'backwards' })));
      if (x.marque) x.marque.style.opacity = '0';
    });
    const finEpi = 350 + places.length * pasEpi + 500;
    SISMO.anims.push(noms.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: finEpi, fill: 'backwards' }));
    plusTard(() => {
      etatSismo(`Estimation des prémices parmi ${d.sujets.length} sujet${d.sujets.length > 1 ? 's' : ''}…`);
      d.premices.forEach((x, i) => {
        if (!x.marque) return;
        x.marque.style.opacity = '';
        SISMO.anims.push(x.marque.animate([{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 380, delay: i * 160, easing: 'ease-out', fill: 'backwards' }));
      });
    }, finEpi + 200);
    plusTard(() => { listePremices(d, true); etatSismo(''); carte.classList.add('vue'); }, finEpi + 300 + d.premices.length * 160 + 400);
    a3.finished.then(() => { carte.style.opacity = ''; }).catch(() => {});
  }).catch(() => {});
}

function listePremices(d, animer) {
  const a = $('#sismo-premices'), P = SISMO.premices?.sujets || {};
  const items = d.premices.map((x) => {
    const p = P[x.cle];
    const barre = el('span', { class: 'premice-barre' });
    barre.style.width = `${x.potentiel}%`;
    return el('li', {}, [el('button', { type: 'button', class: `premice ${x.niveau}`, onclick: (e) => { e.stopPropagation(); detailSismo(x); } }, [
      el('span', { class: 'premice-rang', 'aria-hidden': 'true', text: String(x.rangPremice) }),
      el('span', { class: 'premice-corps' }, [
        el('strong', { class: 'premice-nom', text: x.libelle }),
        el('span', { class: 'premice-meta', text: `${etat.taxo.champ[x.champ]?.libelle || ''} · ${x.signaux.length} signa${x.signaux.length > 1 ? 'ux' : 'l'} · ${x.origines} source${x.origines > 1 ? 's' : ''}` }),
        el('span', { class: 'premice-jauge' }, [el('span', { class: 'premice-piste', 'aria-hidden': 'true' }, [barre]), el('span', { class: 'premice-score', text: `Potentiel ${x.potentiel}/100, ${x.niveau}` })]),
        el('span', { class: 'premice-trajet', text: x.trajectoire }),
        p?.annonce ? el('span', { class: 'premice-annonce' }, [el('span', { class: 'premice-lib', text: `Ce que cela pourrait annoncer${p.horizon && p.horizon !== 'incertain' ? ` · horizon ${p.horizon}` : ''}` }), p.annonce]) : null,
        p?.confirmation ? el('span', { class: 'premice-annonce' }, [el('span', { class: 'premice-lib', text: 'À guetter pour confirmer' }), p.confirmation]) : null,
        el('span', { class: 'premice-pourquoi' }, x.pourquoi.map((t) => el('span', { text: t }))),
      ]),
    ])]);
  });
  a.replaceChildren(
    el('h3', { id: 'sismo-premices-titre', text: 'Prémices repérées' }),
    el('p', { class: 'note', text: 'Sujets encore peu installés dont la force, la nouveauté et l\'élan laissent penser qu\'ils peuvent grandir.' }),
    items.length ? el('ol', { class: 'premices' }, items) : el('p', { text: 'Aucune prémice avec ces filtres : élargissez-les pour comparer davantage de sujets.' }),
    el('p', { class: 'note premices-avert', text: `Estimation, pas une certitude : potentiel calculé à partir des notes des lectures (détail dans Fonctionnement, onglet Calculs)${SISMO.premices?.date ? ` ; lecture prospective de Claude à la passe du ${dateFr(SISMO.premices.date)}` : ''}.` }),
  );
  if (animer && !sansAnimation()) a.querySelectorAll('.premices li').forEach((li, i) => SISMO.anims.push(li.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay: i * 110, easing: 'ease-out', fill: 'backwards' })));
}

const libStatut = (st) => ({ surveille: 'à surveiller', emergent: 'tendance émergente', etabli: 'tendance établie', archive: 'archivée' }[st] || '');
function bulleSismo(x, g) {
  const b = $('#sismo-bulle'), scene = $('#sismo-scene').getBoundingClientRect(), r = g.querySelector('.sismo-coeur').getBoundingClientRect();
  b.replaceChildren(
    el('strong', { text: x.rangPremice ? `${x.rangPremice}. ${x.libelle}` : x.libelle }),
    el('span', { text: `${x.signaux.length} signa${x.signaux.length > 1 ? 'ux' : 'l'} · ${x.origines} source${x.origines > 1 ? 's' : ''} · importance moyenne ${x.imp} · potentiel ${x.potentiel}` }),
    el('span', { text: [etat.taxo.champ[x.champ]?.libelle, libStatut(x.statut), x.nouveau ? 'nouveau à la dernière passe' : ''].filter(Boolean).join(' · ') }),
  );
  b.hidden = false;
  const bw = b.offsetWidth, bh = b.offsetHeight;
  let left = r.left - scene.left + r.width / 2 - bw / 2, top = r.top - scene.top - bh - 12;
  if (top < 4) top = r.bottom - scene.top + 12;
  b.style.left = `${Math.max(8, Math.min(left, scene.width - bw - 8))}px`;
  b.style.top = `${top}px`;
}
function detailSismo(x) {
  const a = $('#sismo-detail'), p = SISMO.premices?.sujets?.[x.cle];
  a.replaceChildren(
    el('button', { type: 'button', class: 'bouton-icone sismo-detail-fermer', title: 'Fermer', onclick: (e) => { e.stopPropagation(); a.hidden = true; } }, [icone('M6 6l12 12M18 6L6 18', 'i-croix'), el('span', { class: 'lecteur', text: 'Fermer' })]),
    el('p', { class: 'sismo-detail-champ', text: [etat.taxo.champ[x.champ]?.libelle, libStatut(x.statut), x.rangPremice ? `prémice n° ${x.rangPremice}` : ''].filter(Boolean).join(' · ') }),
    el('h3', { text: x.libelle }),
    el('p', { class: 'note', text: `${x.signaux.length} signa${x.signaux.length > 1 ? 'ux' : 'l'}, ${x.origines} source${x.origines > 1 ? 's' : ''} indépendante${x.origines > 1 ? 's' : ''}, importance moyenne ${x.imp}, potentiel ${x.potentiel}/100.` }),
    el('p', { class: 'premice-trajet', text: x.trajectoire }),
    p?.annonce ? el('p', { class: 'premice-annonce' }, [el('span', { class: 'premice-lib', text: `Ce que cela pourrait annoncer (lecture de Claude)${p.horizon ? ` · horizon ${p.horizon}` : ''}` }), p.annonce]) : null,
    p?.confirmation ? el('p', { class: 'premice-annonce' }, [el('span', { class: 'premice-lib', text: 'À guetter pour confirmer' }), p.confirmation]) : null,
    el('ul', { class: 'meme-sujet' }, x.signaux.map((s) => el('li', {}, [el('button', { type: 'button', text: s.titre_fr, onclick: (e) => { e.stopPropagation(); fermerSismographe(); ouvrirSignal(s.id); } })]))),
  );
  a.hidden = false;
  a.querySelector('h3').tabIndex = -1;
  a.querySelector('h3').focus({ preventScroll: true });
}

async function chargerPremices() {
  if (SISMO.premices) return;
  try {
    const r = await fetch(`data/premices.json?v=${Date.now().toString(36).slice(0, -3)}`);
    SISMO.premices = r.ok ? await r.json() : {};
  } catch { SISMO.premices = {}; }
}
const heureCourte = () => new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

// 1. Annonce : la sismographie portera sur les filtres de la personne.
function lancerSismographe() {
  if (!etat.signaux.length) return;
  fermerTiroir({ rendreFocus: false });
  SISMO.retour = document.activeElement;
  arreterSismo();
  SISMO.base = filtrer();
  const filtres = libellesFiltres(), n = SISMO.base.length;
  const nbSujets = new Set(SISMO.base.map((s) => s.sujet_id || s.sujet_cle || s.id)).size;
  $('#sismo-sous-titre').textContent = filtres.length ? `Sur vos filtres · ${n} signa${n > 1 ? 'ux' : 'l'}` : `Sur l'ensemble de la veille · ${n} signa${n > 1 ? 'ux' : 'l'}`;
  $('#sismo-accueil-titre').textContent = filtres.length ? 'La sismographie va démarrer sur vos filtres' : 'La sismographie va démarrer sur toute la veille';
  $('#sismo-filtres').replaceChildren(...(filtres.length ? filtres : ['Aucun filtre : tous les signaux des 90 derniers jours']).map((t) => el('li', { text: t })));
  const assez = nbSujets >= 2;
  $('#sismo-perimetre').textContent = assez
    ? `${n} signa${n > 1 ? 'ux' : 'l'} et ${nbSujets} sujets seront enregistrés.`
    : `Trop peu de matière avec ces filtres (${n} signa${n > 1 ? 'ux' : 'l'}, ${nbSujets} sujet). Élargissez-les pour que la sismographie compare des sujets.`;
  $('#sismo-demarrer').disabled = !assez;
  $('#sismo-accueil').hidden = false;
  $('#sismo-resultat').hidden = true;
  $('#sismo-legende').hidden = true;
  $('#sismographe').hidden = false;
  document.body.classList.add('sismo-ouvert');
  chargerPremices();
  (assez ? $('#sismo-demarrer') : $('#sismo-modifier')).focus({ preventScroll: true });
}
// 2. Enregistrement puis résultat, propres à ce lancement.
async function demarrerSismographie() {
  await chargerPremices();
  const filtres = libellesFiltres(), n = SISMO.base.length;
  $('#sismo-sous-titre').textContent = `Sismographie du ${dateFr(new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10))} à ${heureCourte()} · ${n} signa${n > 1 ? 'ux' : 'l'} · ${filtres.length ? `filtres : ${filtres.join(', ')}` : 'toute la veille'} · données de la passe du ${dateFr(etat.info.date)}`;
  $('#sismo-accueil').hidden = true;
  $('#sismo-resultat').hidden = false;
  $('#sismo-legende').hidden = false;
  $('#sismo-titre').focus({ preventScroll: true });
  requestAnimationFrame(() => tracerSismo({ animer: !sansAnimation() }));
}
function fermerSismographe() {
  arreterSismo();
  $('#sismographe').hidden = true;
  document.body.classList.remove('sismo-ouvert');
  SISMO.retour?.focus?.({ preventScroll: true });
}
function initSismographe() {
  const o = $('#sismographe');
  $('#sismo-fermer').addEventListener('click', fermerSismographe);
  $('#sismo-demarrer').addEventListener('click', demarrerSismographie);
  $('#sismo-modifier').addEventListener('click', () => { fermerSismographe(); ouvrirTiroir('filtres'); });
  o.addEventListener('click', (e) => { e.stopPropagation(); if (!e.target.closest('.sismo-epi, .sismo-detail, .premice')) $('#sismo-detail').hidden = true; });
  o.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); if (!$('#sismo-detail').hidden) $('#sismo-detail').hidden = true; else fermerSismographe(); }
  });
  let attente;
  addEventListener('resize', () => { if (o.hidden || $('#sismo-resultat').hidden) return; clearTimeout(attente); attente = setTimeout(() => tracerSismo({ animer: false }), 150); });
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
  initVisite();
  for (const id of ['filtres', 'sujets', 'synthese', 'methode', 'journal', 'accessibilite', 'ameliorer']) initTiroir(elPanneau(id), id);
  $$('.languettes [data-panneau]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); basculerTiroir(b.dataset.panneau); }));
  $('#lancer-sismographe').addEventListener('click', (e) => { e.stopPropagation(); lancerSismographe(); });
  initSismographe();
  $('#dock').addEventListener('click', (e) => e.stopPropagation());
  // Clic à côté : le tiroir de réglage se referme (les fenêtres restent, comme sur un bureau).
  document.addEventListener('click', () => fermerTiroir({ rendreFocus: false }));
  addEventListener('resize', () => $$('.fenetre:not([hidden])').forEach(appliquerPos));
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!$('#visite').hidden || !$('#sismographe').hidden) return;
    const k = e.key.toLowerCase();
    const raccourcis = { f: 'filtres', t: 'sujets', s: 'synthese', m: 'methode', j: 'journal', a: 'accessibilite' };
    if (raccourcis[k]) ouvrirTiroir(raccourcis[k]);
    else if (k === 'g') lancerSismographe();
    else if (e.key === 'Escape') {
      if (ui.tiroir) fermerTiroir();
      else { const f = $('.fenetre.active:not([hidden])'); if (f) reduireFenetre(f.id.slice(8)); }
    }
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
