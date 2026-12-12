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
const presents = (enfants) => enfants.filter((x) => x !== null && x !== undefined && x !== false);
const ajouter = (parent, ...enfants) => parent.append(...presents(enfants));
// Comme replaceChildren, sans les éléments absents (replaceChildren écrirait le texte « null » à leur place).
const remplacer = (parent, ...enfants) => parent.replaceChildren(...presents(enfants));
const lienSur = (u) => { try { const p = new URL(u); return ['http:', 'https:'].includes(p.protocol) ? p.href : null; } catch { return null; } };
const dateFr = (d) => d ? new Date(d + (d.length === 10 ? 'T12:00:00' : '')).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
const dateCourte = (d) => d ? new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '';
const LANGUES = { fr: 'français', en: 'anglais', de: 'allemand', es: 'espagnol', it: 'italien', nl: 'néerlandais', pt: 'portugais', sv: 'suédois', da: 'danois', fi: 'finnois', no: 'norvégien', pl: 'polonais', multi: 'plusieurs langues' };
const langue = (c) => LANGUES[(c || '').toLowerCase()] || c || 'inconnue';

const etat = {
  signaux: [], sujets: {}, axes: {}, info: {}, taxo: {},
  parId: new Map(), // signal par identifiant, pour ne pas reparcourir la liste à chaque ouverture
  liens: null,      // index des signaux en lien (indexLiens), construit à la première demande
  comptes: null,    // nombre de signaux par onglet avec les filtres en cours (appliquer)
  onglet: (() => { try { return ['innovation', 'connaissance', 'contexte'].includes(localStorage.getItem('sismo-onglet')) ? localStorage.getItem('sismo-onglet') : 'innovation'; } catch { return 'innovation'; } })(),
  filtres: { texte: '', periode: 30, pepites: false, faibles: false, divergences: false, theme: new Set(), natinnov: new Set(), nature: new Set(), verdict: new Set(), champ: new Set(), domaine: new Set(), objet: new Set(), zone: new Set(), axe: new Set(), langue: new Set(), impMin: 0, fiabMin: 0 },
  visibles: [],
  tri: (() => { try { return localStorage.getItem('sismo-tri') || 'importance'; } catch { return 'importance'; } })(),
  seuils: null,
};

/* ---------------- Chargement ---------------- */
// Les données changent une fois par jour : une version par heure suffit (le navigateur garde le reste en cache).
const VERSION_DONNEES = Math.floor(Date.now() / 36e5).toString(36);
async function charger() {
  const lire = async (f) => { const r = await fetch(`data/${f}?v=${VERSION_DONNEES}`); if (!r.ok) throw new Error(f); return r.json(); };
  try {
    const [s, a, i, t, y, th, pp] = await Promise.all([lire('signaux.json'), lire('axes.json').catch(() => ({ axes: {} })), lire('etat.json').catch(() => ({})), lire('taxonomie.json'), lire('syntheses.json').catch(() => null), lire('thematiques.json').catch(() => ({})), lire('pepites.json').catch(() => ({}))]);
    etat.syntheses = y;
    etat.suivies = await lire('sources.json').catch(() => null);
    etat.signaux = s.signaux || []; etat.sujets = s.sujets || {}; etat.axes = a.axes || {}; etat.info = i; etat.taxo = t;
    etat.pepites = pp?.pepites || {};
    etat.parId = new Map();
    for (const x of etat.signaux) if (!etat.parId.has(x.id)) etat.parId.set(x.id, x);
    etat.liens = null;
    indexerThemes(th);
    calerSeuils();
  } catch (e) {
    console.error('Sismo : chargement des données impossible.', e);
    $('#maj').textContent = 'Données indisponibles pour le moment.';
    return;
  }
  majCompteur();
  construireFiltres();
  construireJournal();
  construireSynthese();
  initAmeliorer();
  appliquer();
  majDefil();
  restaurerDock();
  if (!ouvrirDepuisLien()) proposerVisite();
  addEventListener('hashchange', ouvrirDepuisLien);
}

/* ---------------- Thématiques, natures d'innovation, potentiel ---------------- */
// Thématiques de travail et natures d'innovation : proposées par Claude à partir des signaux et révisées
// chaque lundi (docs/data/thematiques.json). À défaut, on retombe sur le champ et l'objet des lectures.
function indexerThemes(carte) {
  etat.carte = carte && carte.thematiques && Object.keys(carte.thematiques).length ? carte : null;
  etat.themes = etat.carte ? etat.carte.thematiques : etat.taxo.champ || {};
  etat.natures = etat.carte ? etat.carte.natures : Object.fromEntries(Object.entries(etat.taxo.objet || {}).map(([k, v]) => [k, { libelle: typeof v === 'string' ? v : v.libelle }]));
}
const themeDe = (s) => etat.carte?.affectations?.[s.id]?.t || (etat.carte ? '' : s.champ_principal);
const natureInnovDe = (s) => etat.carte?.affectations?.[s.id]?.n || (etat.carte ? '' : (s.objet || [])[0] || '');
const infoTheme = (k) => etat.themes?.[k] || { libelle: 'Non classé', couleur: '#8A8FA8' };
const libNature = (k) => etat.natures?.[k]?.libelle || '';

// Trois onglets (v18), dans la logique d'un système de management de l'innovation :
// Innovations (du nouveau qui crée de la valeur et qui est mis en œuvre quelque part), Connaissances (études,
// données, résultats), Contexte (règles, marché, politiques). Chaque onglet a son propre rangement.
const SEUIL_FORT = 55;   // pic au sismographe
const SEUIL_PREUVE_FAIBLE = 40; // fiabilité en dessous : « Preuve faible » écrit sur le carreau, avant le clic
const SEUIL_FAIBLE = 38; // en dessous : faible impact, masqué par défaut (sauf avant-garde)
const SEUIL_LARGE = 47;
const ONGLETS = {
  innovation: { titre: 'Innovations', tri: 'Innovation', plus: 'Plus innovant', moins: 'Moins innovant' },
  connaissance: { titre: 'Connaissances', tri: 'Importance', plus: 'Plus important', moins: 'Moins important' },
  contexte: { titre: 'Contexte', tri: 'Importance', plus: 'Plus important', moins: 'Moins important' },
};
// Avant le bloc « innovation » des lectures : verdict d'innovation.
const INTENSITE = { rupture: 1, amelioration: 0.7, a_instruire: 0.5, deja_connu: 0.1, effet_annonce: 0 };
const LIB_INTENSITE = { rupture: 'rupture', amelioration: 'amélioration', a_instruire: 'innovation à instruire', deja_connu: 'déjà connu', effet_annonce: 'effet d\'annonce' };
// Bloc « innovation » des lectures : maturité, degré, type.
const MATURITE = {
  idee: { lib: 'Idée', poids: 0.35, def: 'Pas encore mise en œuvre : une proposition, un modèle ou un projet.' },
  experimentation: { lib: 'Expérimentation', poids: 0.75, def: 'Testée quelque part, à petite échelle ou pour une durée limitée.' },
  deploye: { lib: 'Déployée', poids: 1, def: 'Mise en œuvre durablement, au-delà d\'un test.' },
};
const DEGRE = {
  incremental: { lib: 'Amélioration', poids: 0.5, def: 'Améliore une façon de faire qui existe déjà.' },
  radical: { lib: 'Rupture', poids: 1, def: 'Change en profondeur la façon de faire.' },
  essaimage: { lib: 'Essaimage', poids: 0.5, def: 'Reprend une pratique déjà éprouvée ailleurs, sur un nouveau territoire ou pour un nouveau public.' },
};
const TYPE_INNOV = {
  methode: ['Méthode', 'Une nouvelle façon de faire.'], dispositif: ['Dispositif', 'Un parcours ou un programme organisé.'],
  outil: ['Outil', 'Un instrument, numérique ou non.'], organisation: ['Organisation', 'Une nouvelle répartition du travail ou des rôles.'],
  metier: ['Métier ou fonction', 'Un nouveau métier ou une nouvelle fonction.'], service: ['Service', 'Une nouvelle offre rendue aux personnes.'],
  financement: ['Financement', 'Un nouveau modèle économique ou de financement.'],
};
const natureDe = (s) => s.nature || 'innovation';
// Libellé court : « Expérimentation · amélioration », « innovation à instruire », « connaissance », « contexte ».
function libelleDe(s) {
  const b = blocInnov(s);
  if (b) return `${MATURITE[b.maturite].lib} · ${(DEGRE[b.degre] || DEGRE.incremental).lib.toLowerCase()}`;
  const n = natureDe(s);
  return n === 'innovation' ? (LIB_INTENSITE[s.verdict] || 'innovation') : n === 'connaissance' ? 'connaissance' : 'élément de contexte';
}
const blocInnov = (s) => (natureDe(s) === 'innovation' && s.innovation && MATURITE[s.innovation.maturite] ? s.innovation : null);
function noteLectures(s, k) {
  // Une lecture qui juge le signal hors périmètre note tout à 0 : elle ne compte pas.
  const v = Object.values(s.lectures || {}).filter((x) => x?.pertinent !== false).map((x) => x?.notes_importance?.[k]).filter((n) => typeof n === 'number');
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
// Valeur (sur 100) qui donne la place dans l'onglet, et ses parts, pour l'expliquer dans la fiche.
function partsDe(s, nouv, transf) {
  const nature = natureDe(s), n5 = Math.min(5, nouv) / 5, t5 = Math.min(5, transf) / 5, imp = s.importance / 100;
  const b = blocInnov(s);
  if (b) {
    const mat = MATURITE[b.maturite], deg = DEGRE[b.degre] || DEGRE.incremental;
    return { parts: [
      [`Nouveauté ${nouv.toFixed(1)}/5`, 35, n5], [`Degré : ${deg.lib.toLowerCase()}`, 20, deg.poids],
      [`Importance ${s.importance}/100`, 20, imp], [`Maturité : ${mat.lib.toLowerCase()}`, 15, mat.poids],
      [`Transférabilité aux structures de proximité ${transf.toFixed(1)}/5`, 10, t5],
    ], facteur: s.fiabilite < 20 ? 0.8 : 1, raisonFacteur: 'Preuve très faible (fiabilité sous 20) : compte pour 80 %' };
  }
  if (nature === 'innovation') {
    const intens = INTENSITE[s.verdict] ?? 0.4;
    return { parts: [
      [`Intensité : ${LIB_INTENSITE[s.verdict] || 'innovation'}`, 40, intens], [`Nouveauté ${nouv.toFixed(1)}/5`, 30, n5],
      [`Importance ${s.importance}/100`, 15, imp], [`Transférabilité aux structures de proximité ${transf.toFixed(1)}/5`, 15, t5],
    ], facteur: s.fiabilite < 40 ? 0.65 : 1, raisonFacteur: 'Preuve faible (fiabilité sous 40) : compte pour 65 %' };
  }
  const f = s.fiabilite / 100;
  return nature === 'connaissance'
    ? { parts: [[`Importance ${s.importance}/100`, 50, imp], [`Nouveauté ${nouv.toFixed(1)}/5`, 30, n5], [`Fiabilité ${s.fiabilite}/100`, 20, f]], facteur: 1 }
    : { parts: [[`Importance ${s.importance}/100`, 60, imp], [`Nouveauté ${nouv.toFixed(1)}/5`, 20, n5], [`Fiabilité ${s.fiabilite}/100`, 20, f]], facteur: 1 };
}
function potentielDe(s) {
  if (s._pot) return s._pot;
  const nature = natureDe(s);
  const nouv = s.nouveaute ?? noteLectures(s, 'nouveaute') ?? s.importance / 20;
  const transf = noteLectures(s, 'transferabilite') ?? 2.5;
  const { parts, facteur, raisonFacteur } = partsDe(s, nouv, transf);
  const valeur = Math.round(parts.reduce((a, [, poids, v]) => a + poids * v, 0) * facteur);
  const sl = etat.seuils?.[nature] || { grand: SEUIL_FORT, large: SEUIL_LARGE, faible: SEUIL_FAIBLE };
  const fort = valeur >= sl.grand && s.fiabilite >= 40;
  const pep = etat.pepites?.[s.id];
  // Taille (v19) : l'intérêt dans l'onglet. Grand pour les 12 % les plus forts de l'année, large pour les 23 % suivants ;
  // un signal d'avant-garde a au moins un carreau large.
  const taille = valeur >= sl.grand ? 'grand' : valeur >= sl.large || pep ? 'large' : 'simple';
  return (s._pot = { valeur, nouv, transf, parts, facteur, raisonFacteur, fort, taille, faible: valeur < sl.faible, pepite: !!pep, angle: pep?.angle || '' });
}

// Seuils en rangs sur l'année, onglet par onglet. Faible impact : les 35 % du bas (15 % seulement dans
// l'onglet Innovations, peu nombreuses, pour que les dispositifs de terrain restent visibles).
function calerSeuils() {
  const debut = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  etat.seuils = {};
  for (const nature of Object.keys(ONGLETS)) {
    const du = etat.signaux.filter((s) => natureDe(s) === nature && dateDe(s) >= debut);
    du.forEach((s) => { delete s._pot; });
    const v = du.map((s) => potentielDe(s).valeur).sort((a, b) => b - a);
    du.forEach((s) => { delete s._pot; });
    if (v.length < 20) continue;
    const rang = (q) => v[Math.min(v.length - 1, Math.floor(v.length * q))];
    etat.seuils[nature] = { grand: rang(0.12), large: rang(0.35), faible: rang(nature === 'innovation' ? 0.85 : 0.65) };
  }
}

/* ---------------- Filtres ---------------- */
// Signaux qui passent les filtres en cours, tous onglets confondus : calculés une fois par changement de filtre,
// puis partagés entre la mosaïque (filtrer) et les pastilles des onglets (compterOnglets).
function passantLesFiltres() {
  const f = etat.filtres;
  const limite = new Date(Date.now() - f.periode * 864e5).toISOString().slice(0, 10);
  const q = f.texte.trim().toLowerCase();
  return etat.signaux.filter((s) => garde(s, f, limite, q));
}
// Signaux de l'onglet que la période et le seuil de faible impact cachent, les autres filtres restant en place :
// ce que montrerait « 90 jours, tous niveaux ».
function compterMasques() {
  const f = etat.filtres;
  if (f.pepites) return 0;
  const large = { ...f, periode: 90, faibles: true };
  const limite = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10), q = f.texte.trim().toLowerCase();
  const tous = etat.signaux.filter((s) => natureDe(s) === etat.onglet && garde(s, large, limite, q)).length;
  return Math.max(0, tous - etat.visibles.length);
}
function controleMasques() {
  const n = etat.masques || 0;
  if (!n) return null;
  const b = el('button', { type: 'button', class: 'masques', text: `${n} masqué${n > 1 ? 's' : ''} · tout voir`,
    title: 'Signaux à faible impact ou hors de la période choisie. Un clic affiche les 90 jours, tous niveaux.' });
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    Object.assign(etat.filtres, { periode: 90, faibles: true });
    construireFiltres(); appliquer();
    annoncer(`90 jours, tous niveaux : ${etat.visibles.length} signaux affichés.`);
  });
  return b;
}
function filtrer(gardes = passantLesFiltres()) {
  const liste = gardes.filter((s) => natureDe(s) === etat.onglet);
  // Deux tris (bouton à côté du défilement) : par intérêt (place), ou par date (la plus récente à gauche).
  if (etat.tri === 'date') return liste.sort((a, b) => dateDe(b).localeCompare(dateDe(a)) || potentielDe(b).valeur - potentielDe(a).valeur);
  return liste.sort((a, b) => potentielDe(b).valeur - potentielDe(a).valeur || dateDe(b).localeCompare(dateDe(a)));
}
// Nombre de signaux de chaque onglet avec les filtres en cours (pastilles des onglets).
function compterOnglets(gardes = passantLesFiltres()) {
  const n = { innovation: 0, connaissance: 0, contexte: 0 };
  for (const s of gardes) n[natureDe(s)] = (n[natureDe(s)] || 0) + 1;
  return n;
}
// Texte où cherche le filtre « Rechercher », en minuscules, préparé une fois par signal.
const texteRecherche = (s) => (s._texte ??= [s.titre_fr, s.resume_fr, s.origine.titre, s.origine.source_nom, s.sujet_libelle, s.pays].join(' ').toLowerCase());
function garde(s, f, limite, q) {
  const avec = (set, vals) => !set.size || [].concat(vals).some((v) => set.has(v));
  return (
    s.date_detection >= limite &&
    (!f.pepites || potentielDe(s).pepite) && (f.faibles || f.pepites || !potentielDe(s).faible || potentielDe(s).pepite) &&
    avec(f.theme, themeDe(s)) && avec(f.natinnov, natureInnovDe(s)) &&
    (!f.divergences || (s.divergences || []).length) &&
    s.importance >= f.impMin && s.fiabilite >= f.fiabMin &&
    avec(f.nature, s.nature || 'innovation') && avec(f.verdict, s.verdict) && avec(f.champ, s.champ) && avec(f.domaine, s.domaine) && avec(f.objet, s.objet) &&
    avec(f.zone, s.zone) && avec(f.axe, s.axe || '—') && avec(f.langue, (s.origine.langue || '').toLowerCase()) &&
    (!q || texteRecherche(s).includes(q))
  );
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
  c.append(inter('Avant-garde seulement (signaux vraiment innovants)', 'pepites'), inter('Inclure les signaux à faible impact', 'faibles'));

  const nb = (cle) => compter(cle);
  const ord = (obj, n) => Object.entries(obj).map(([k, v]) => [k, typeof v === 'string' ? v : v.libelle, n[k] || 0]).filter((x) => x[2]);
  const nt = {}, nn = {};
  for (const x of etat.signaux) { nt[themeDe(x)] = (nt[themeDe(x)] || 0) + 1; nn[natureInnovDe(x)] = (nn[natureInnovDe(x)] || 0) + 1; }
  c.append(groupePuces('Thématique', 'theme', ord(etat.themes, nt), (v) => infoTheme(v).couleur));
  c.append(groupePuces('Nature de l\'innovation', 'natinnov', ord(etat.natures, nn)));
  c.append(groupePuces('Zone du terrain étudié', 'zone', ord(t.zone, nb('zone'))));
  const nl = {}; for (const s of etat.signaux) { const l = (s.origine.langue || '').toLowerCase(); if (l) nl[l] = (nl[l] || 0) + 1; }
  c.append(groupePuces('Langue d\'origine', 'langue', Object.entries(nl).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, langue(k), n])));
  c.append(curseur('Importance minimale', 'impMin'), curseur('Fiabilité minimale', 'fiabMin'));

  const raz = el('button', { type: 'button', class: 'bouton-texte', text: 'Réinitialiser' });
  raz.addEventListener('click', () => {
    Object.assign(f, { texte: '', periode: 30, pepites: false, faibles: false, divergences: false, impMin: 0, fiabMin: 0 });
    for (const k of ['theme', 'natinnov', 'nature', 'verdict', 'champ', 'domaine', 'objet', 'zone', 'axe', 'langue']) f[k].clear();
    construireFiltres(); appliquer();
  });
  c.append(el('div', { class: 'resultat-filtres' }, [el('span', { id: 'nb-resultats', 'aria-live': 'polite' }), raz]));
}

function nbFiltresActifs() {
  const f = etat.filtres;
  return ['theme', 'natinnov', 'nature', 'verdict', 'champ', 'domaine', 'objet', 'zone', 'axe', 'langue'].reduce((n, k) => n + f[k].size, 0) + (f.faibles ? 1 : 0)
    + (f.texte ? 1 : 0) + (f.pepites ? 1 : 0) + (f.divergences ? 1 : 0) + (f.impMin ? 1 : 0) + (f.fiabMin ? 1 : 0) + (f.periode !== 30 ? 1 : 0);
}

// Pastille de l'en-tête : date de la dernière mise à jour, puis nombre de nouveaux signaux récoltés ce jour-là.
function majCompteur() {
  const maj = etat.info.maj ? new Date(etat.info.maj) : null;
  const jour = etat.info.date || etat.signaux.map((s) => s.date_detection).sort().at(-1) || '';
  const n = etat.signaux.filter((s) => s.date_detection === jour && (!potentielDe(s).faible || potentielDe(s).pepite)).length;
  const nb = `${n} nouveauté${n > 1 ? 's' : ''} à lire`;
  const date = (o) => maj ? maj.toLocaleDateString('fr-FR', o) : '';
  $('#maj')?.replaceChildren(
    el('span', { class: 'maj-long', text: maj ? `Mis à jour le ${date({ day: 'numeric', month: 'long' })}` : '' }),
    el('span', { class: 'maj-court', 'aria-hidden': 'true', text: maj ? `Màj ${date({ day: 'numeric', month: 'short' })}` : '' }),
  );
  $('#maj')?.setAttribute('title', `Dernière mise à jour${maj ? ` le ${date({ day: 'numeric', month: 'long' })} à ${maj.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : ''}. ${nb} ce jour-là, dans les trois onglets (hors signaux à faible impact) ; ${etat.signaux.length} signaux dans toute la veille. Triez par date pour les voir d'abord.`);
}

// Lien vers la page qui explique la logique des trois onglets (système de management de l'innovation).
// Page de Sismo (docs/systeme-innovation.html) ; tant que l'adresse est vide, le « ? » reste caché.
const LIEN_SMI = 'systeme-innovation.html';
function initOngletsVeille() {
  const g = $('#onglets-veille');
  if (!g) return;
  const url = LIEN_SMI && lienSur(new URL(LIEN_SMI, location.href).href);
  $$('#lien-smi, [data-lien-smi]').forEach((a) => { if (url) { a.href = url; a.hidden = false; } });
  for (const b of $$('button[data-onglet]', g)) {
    b.setAttribute('aria-pressed', String(b.dataset.onglet === etat.onglet));
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      b.classList.add('sans-bulle'); // la définition ne doit pas cacher les carreaux après le clic
      changerOnglet(b.dataset.onglet);
    });
    b.addEventListener('mouseleave', () => b.classList.remove('sans-bulle'));
  }
}
function changerOnglet(onglet, { annonce = true } = {}) {
  if (!ONGLETS[onglet] || etat.onglet === onglet) return;
  etat.onglet = onglet;
  try { localStorage.setItem('sismo-onglet', etat.onglet); } catch { /* navigation privée */ }
  $$('#onglets-veille button[data-onglet]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.onglet === onglet)));
  appliquer();
  if ($('#mosaique')) $('#mosaique').scrollLeft = 0;
  if (annonce) annoncer(`${ONGLETS[etat.onglet].titre} : ${etat.visibles.length} signa${etat.visibles.length > 1 ? 'ux' : 'l'}.`);
}
function majOnglets(n) {
  for (const b of $$('#onglets-veille button[data-onglet]')) {
    const nb = b.querySelector('.o-nb');
    if (nb) nb.textContent = String(n[b.dataset.onglet] || 0);
    const k = n[b.dataset.onglet] || 0;
    b.setAttribute('aria-label', `${ONGLETS[b.dataset.onglet].titre}, ${k} signa${k > 1 ? 'ux' : 'l'}`);
  }
}

function appliquer() {
  const gardes = passantLesFiltres();
  etat.visibles = filtrer(gardes);
  etat.comptes = compterOnglets(gardes);
  etat.masques = compterMasques();
  majOnglets(etat.comptes);
  const n = nbFiltresActifs(), cpt = $('#compteur-filtres');
  cpt.hidden = !n; cpt.textContent = n;
  const r = $('#nb-resultats');
  if (r) r.textContent = etat.visibles.length > 1 ? `${etat.visibles.length} signaux affichés` : `${etat.visibles.length} signal affiché`;
  dessiner();
}

/* ---------------- Mosaïque ---------------- */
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
  const ratio = (l2) => (Math.max(L, l2) + 0.05) / (Math.min(L, l2) + 0.05);
  return ratio(1) >= 4.5 ? '#FFFFFF' : ratio(0.0158) >= 4.5 ? '#111156' : '#000000';
}
function couleurs(s) {
  const c = infoTheme(themeDe(s)).couleur || '#4EB3C5';
  return { teinte: c, claire: `color-mix(in srgb, ${c} 16%, white)`, sur: texteSur(c) };
}

// Jauge de fiabilité : 5 barres croissantes, remplies selon la note (sur 100).
function jauge(fiab) {
  const n = Math.max(0, Math.min(5, Math.round(fiab / 20)));
  const j = el('span', { class: `c-jauge niveau-${n}` });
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
  const actif = ['pepites', 'divergences', 'faibles'].includes(cle) ? etat.filtres[cle] : etat.filtres[cle].has(val);
  return el('span', { class: `${cls} filtrant${actif ? ' actif' : ''}`, 'data-filtre': cle, 'data-valeur': val, text: texte });
}
function basculerFiltre(cle, val) {
  const f = etat.filtres;
  if (['pepites', 'divergences', 'faibles'].includes(cle)) f[cle] = !f[cle];
  else f[cle].has(val) ? f[cle].delete(val) : f[cle].add(val);
  construireFiltres();
  appliquer();
  const n = etat.visibles.length;
  annoncer(`${n > 1 ? `${n} signaux affichés` : `${n} signal affiché`}.`);
}
function annoncer(t) { const a = $('#annonce'); if (a) { a.textContent = ''; requestAnimationFrame(() => { a.textContent = t; }); } }

function carreau(s) {
  const c = couleurs(s);
  const th = themeDe(s), na = natureInnovDe(s), pot = potentielDe(s);
  const lth = infoTheme(th).libelle, lna = libNature(na);
  const nbLiees = lieesDe(s).length, echo = s.echo || 1;
  const b = el('button', {
    type: 'button', class: `carreau${pot.pepite ? ' pepite' : ''}`, 'data-id': s.id,
    'aria-label': `${s.titre_fr}. ${lth}${lna ? `, ${lna}` : ''}. ${natureDe(s) === 'innovation' ? 'Intérêt d\'innovation' : 'Importance'} ${pot.valeur}, fiabilité ${s.fiabilite}, signaux en lien : ${nbLiees}, écho ${echo}.${pot.pepite ? ' Avant-garde.' : ''}`,
  }, [
    el('span', { class: 'c-haut', 'aria-hidden': 'true' }, [
      etiquette('c-champ c-theme', 'theme', th, lth),
      lna ? etiquette('puce-natinnov', 'natinnov', na, lna) : null,
    ]),
    el('span', { class: 'c-titre', 'aria-hidden': 'true', text: s.titre_fr }),
    el('span', { class: 'c-resume', 'aria-hidden': 'true', text: s.resume_fr }),
    el('span', { class: 'c-bas', 'aria-hidden': 'true' }, [
      jauge(s.fiabilite),
      s.fiabilite < SEUIL_PREUVE_FAIBLE ? el('span', { class: 'c-preuve', text: 'Preuve faible' }) : null,
      nbLiees ? el('span', { class: 'c-nb', title: `${nbLiees} signa${nbLiees > 1 ? 'ux' : 'l'} en lien` }, [icone(PILE, 'i-pile'), el('span', { text: String(nbLiees) })]) : null,
      el('span', { class: 'c-echo', title: `Écho : ${echo} source${echo > 1 ? 's' : ''} indépendante${echo > 1 ? 's' : ''} sur ce sujet en 30 jours` }, [icone(ONDE, 'i-onde'), el('span', { text: String(echo) })]),
    ]),
  ]);
  b.style.setProperty('--teinte', c.teinte);
  b.style.setProperty('--teinte-claire', c.claire);
  b.style.setProperty('--sur-teinte', c.sur);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    const t = e.target.closest('[data-filtre]');
    if (t) basculerFiltre(t.dataset.filtre, t.dataset.valeur);
    else ouvrirSignal(s.id, b);
  });
  return b;
}

const PILE = 'M4 8h16M6 12h12M8 16h8';
const PUNAISE = 'M9 3h6l-1 6 4 4H6l4-4zM12 13v8';
// Case de la mosaïque : le carreau et son épingle « à lire plus tard », qui le range à droite sans l'ouvrir.
function caseCarreau(s) {
  const b = carreau(s);
  const ep = el('button', { type: 'button', class: 'c-ranger', 'aria-pressed': 'false', 'aria-label': `À lire plus tard : ${s.titre_fr}`, title: 'À lire plus tard : ranger dans le dock' }, [icone(PUNAISE, 'i-punaise')]);
  ep.addEventListener('click', (e) => { e.stopPropagation(); rangerPlusTard(s.id, b); });
  return el('div', { class: 'case', 'data-id': s.id }, [b, ep]);
}

// Grille du glissement dans le temps : trois tailles selon le potentiel (grand 2×2, large 2×1, simple 1×1),
// posées dans l'ordre chronologique à la première place libre : la plus récente à gauche, aucun carreau illisible.
const HAUTEUR_CASE = 165; // hauteur visée d'une case simple, en pixels : plus petit = plus de carreaux à l'écran
function tailleGrille(s) {
  const p = potentielDe(s);
  return p.taille === 'grand' ? [2, 2] : p.taille === 'large' ? [2, 1] : [1, 1];
}
function disposerGrille(tailles, H, Lmax) {
  if (!tailles.length) return { cases: [], largeur: 0 };
  const GAP = innerWidth <= 640 ? 8 : 14;
  const R = Math.max(2, Math.round(H / HAUTEUR_CASE));
  const uh = H / R, uw = Math.max(170, Math.min(250, uh * 1.3, Lmax / 3));
  const occ = [];                                  // occ[col][row] = vrai si occupé
  const libre = (c, r) => !(occ[c] && occ[c][r]);
  let debut = 0;                                   // première colonne qui a encore une place
  const cases = tailles.map(([w, h], i) => {
    for (let c = debut; ; c++) {
      for (let r = 0; r + h <= R; r++) {
        let ok = true;
        for (let dc = 0; dc < w && ok; dc++) for (let dr = 0; dr < h && ok; dr++) ok = libre(c + dc, r + dr);
        if (!ok) continue;
        for (let dc = 0; dc < w; dc++) for (let dr = 0; dr < h; dr++) (occ[c + dc] ||= [])[r + dr] = true;
        while (occ[debut] && occ[debut].filter(Boolean).length >= R) debut++;
        return { i, x: c * uw, y: r * uh, w: w * uw - GAP, h: h * uh - GAP };
      }
    }
  });
  return { cases, largeur: occ.length * uw };
}

function classeTaille(w, h) {
  const a = w * h;
  if (w >= 300 && h >= 240) return 't-xl';
  if (w >= 200 && h >= 160) return 't-l';
  if (a >= 150 * 110) return 't-m';
  if (a >= 105 * 80) return 't-s';
  return 't-xs';
}

// Bouton de tri, discret, à côté du défilement (et en tête du fil sur téléphone).
function controleTri() {
  const g = el('div', { class: 'tri', role: 'group', 'aria-label': 'Trier les signaux' }, [el('span', { class: 'tri-lib', text: 'Trier' })]);
  for (const [k, lib] of [['importance', ONGLETS[etat.onglet].tri], ['date', 'Date']]) {
    const b = el('button', { type: 'button', 'aria-pressed': String(etat.tri === k), text: lib });
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (etat.tri === k) return;
      etat.tri = k;
      try { localStorage.setItem('sismo-tri', k); } catch { /* navigation privée */ }
      appliquer();
      $('#mosaique').scrollLeft = 0;
      annoncer(k === 'date' ? 'Signaux triés par date, le plus récent d\u2019abord.' : `Signaux triés par ${ONGLETS[etat.onglet].tri.toLowerCase()}.`);
    });
    g.append(b);
  }
  return g;
}

// Onglet vide : si d'autres onglets ont des résultats (recherche, filtres), proposer d'y aller.
function remplirVide(vide) {
  const n = etat.comptes || compterOnglets();
  const ailleurs = Object.keys(ONGLETS).filter((k) => k !== etat.onglet && n[k]);
  vide.replaceChildren(...presents([el('span', { text: `Aucun signal dans ${ONGLETS[etat.onglet].titre} avec ces filtres.` }),
    ...ailleurs.map((k) => el('button', { type: 'button', class: 'vide-aller', text: `${n[k]} dans ${ONGLETS[k].titre} →`,
      onclick: (e) => { e.stopPropagation(); changerOnglet(k); } })), controleMasques()]));
}

function dessiner() {
  const mos = $('#mosaique'), liste = $('#liste'), vide = $('#vide');
  const modeListe = document.documentElement.classList.contains('mode-liste');
  const fil = !modeListe && estTelephone();
  vide.hidden = etat.visibles.length > 0;
  if (!vide.hidden) remplirVide(vide);
  mos.hidden = modeListe || fil; liste.hidden = !(modeListe || fil);
  liste.classList.toggle('fil', fil);
  $('.axe-importance').hidden = modeListe || fil;
  if (modeListe || fil) {
    const items = etat.visibles.map((s) => {
      const w = caseCarreau(s), [lg, ht] = tailleGrille(s);
      w.firstChild.classList.add(!fil ? 't-l' : ht === 2 ? 'f-une' : lg === 2 ? 'f-moyen' : 'f-compact');
      return el('li', {}, [w]);
    });
    if (fil && items.length) items.unshift(el('li', { class: 'fil-tri' }, [controleTri(), controleMasques()]));
    if (fil && items.length) items.splice(1, 0, el('li', { class: 'fil-titre', 'aria-hidden': 'true', text: etat.tri === 'date' ? 'Les plus récents d\u2019abord, en grand les plus intéressants' : `${etat.onglet === 'innovation' ? 'Les plus innovants' : 'Les plus importants'} d\u2019abord, et en grand` }));
    liste.replaceChildren(...items);
    marquerOuverts();
    return;
  }
  $('#tri-bureau')?.replaceChildren(...[controleTri(), controleMasques()].filter(Boolean));
  const style = getComputedStyle(mos);
  const H = mos.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const { cases, largeur } = disposerGrille(etat.visibles.map(tailleGrille), H, mos.clientWidth);
  const plan = el('div', { class: 'plan' });
  plan.style.width = `${Math.ceil(largeur)}px`;
  for (const c of cases) {
    const w = caseCarreau(etat.visibles[c.i]);
    w.dataset.date = dateDe(etat.visibles[c.i]);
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
// Les carreaux ont une taille fixe et ne se poussent pas : on mesure d'abord tous les carreaux, puis on écrit
// tous les styles, pour que le navigateur ne refasse pas la mise en page à chaque carreau (deux fois en tout).
function ajusterTitres(racine) {
  const mesures = [...racine.querySelectorAll('.carreau')].map((b) => {
    const t = b.querySelector('.c-titre'), r = b.querySelector('.c-resume');
    const cs = getComputedStyle(b);
    const fixe = [...b.children]
      .filter((x) => x !== t && x !== r && getComputedStyle(x).display !== 'none')
      .reduce((h, x) => h + x.offsetHeight, 0);
    const gap = parseFloat(cs.rowGap) || 4;
    const reste = b.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - fixe - gap * 3;
    const lhT = parseFloat(getComputedStyle(t).lineHeight) || 16;
    const lt = Math.max(1, Math.min(6, Math.floor(reste / lhT)));
    const resumeVisible = r && getComputedStyle(r).display !== 'none';
    return { t, r: resumeVisible ? r : null, reste, gap, lhT, lt, lhR: resumeVisible ? parseFloat(getComputedStyle(r).lineHeight) || 14 : 0 };
  });
  for (const m of mesures) m.t.style.webkitLineClamp = String(m.lt);
  for (const m of mesures) if (m.r) m.reste -= Math.min(m.t.scrollHeight, m.lt * m.lhT) + m.gap; // hauteur du titre une fois limité
  for (const m of mesures) {
    if (!m.r) continue;
    const lr = Math.floor(m.reste / m.lhR);
    m.r.hidden = lr < 1;
    if (lr >= 1) m.r.style.webkitLineClamp = String(Math.min(lr, 8));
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
  if (sismoOuvert()) fermerSismographe({ rendreFocus: false });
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
function initTiroir(p) {
  if (!p) return;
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
  const s = etat.parId.get(sid);
  if (!s) return null;
  f = $('#modele-detail').content.firstElementChild.cloneNode(true);
  f.id = `panneau-${id}`;
  f.setAttribute('aria-labelledby', `${f.id}-titre`);
  const h = f.querySelector('h2');
  h.id = `${f.id}-titre`; h.textContent = s.titre_fr; h.tabIndex = -1;
  const c = couleurs(s);
  f.style.setProperty('--teinte', c.teinte);
  f.style.setProperty('--teinte-claire', c.claire);
  f.style.setProperty('--sur-teinte', c.sur);
  remplirTete(f, s);
  remplirDetail(f.querySelector('.panneau-corps'), s);
  f.hidden = true;
  document.body.append(f);
  f.querySelector('.fermer').addEventListener('click', (e) => { e.stopPropagation(); fermerFenetre(id); });
  f.querySelector('.reduire').addEventListener('click', (e) => { e.stopPropagation(); reduireFenetre(id); });
  f.addEventListener('click', (e) => e.stopPropagation());
  f.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); fermerFenetre(id); } });
  rendreDeplacable(f);
  ui.fenetres.push(id);
  while (ui.fenetres.length > MAX_FENETRES) fermerFenetre(ui.fenetres.find((x) => x !== id), { animer: false });
  return f;
}

function ouvrirSignal(sid, depuis = null) {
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
    fermerFenetre(id); // recliquer sur le carreau d'une fiche ouverte : la fiche se referme et revient à sa place
    return;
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

function restaurerDock() {
  let ids = [];
  try { ids = JSON.parse(localStorage.getItem('sismo-dock') || '[]'); } catch { /* */ }
  ui.restauration = true;
  for (const sid of [].concat(ids).slice(0, MAX_FENETRES)) {
    if (typeof sid === 'string' && etat.parId.has(sid) && creerFenetre(sid)) ui.reduites.add(`signal-${sid}`);
  }
  ui.restauration = false;
  majDock();
  marquerOuverts();
}

function majDock() {
  const dock = $('#dock');
  const presentes = new Map($$('.puce-dock', dock).map((d) => [d.dataset.fenetre, d]));
  for (const id of ui.fenetres.filter((x) => ui.reduites.has(x))) {
    if (presentes.has(id)) { presentes.delete(id); continue; }
    const s = etat.parId.get(id.slice(7));
    const titre = s?.titre_fr || 'Signal';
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
  if (!ui.restauration) {
    try { localStorage.setItem('sismo-dock', JSON.stringify(ui.fenetres.filter((x) => ui.reduites.has(x)).map((x) => x.slice(7)))); } catch { /* navigation privée */ }
  }
}

// En-tête marine du détail : étiquettes, titre, provenance (comme sur la maquette).
function remplirTete(p, s) {
  const tete = p.querySelector('.panneau-tete');
  const pot = potentielDe(s), na = libNature(natureInnovDe(s));
  tete.prepend(el('div', { class: 'tete-etiquettes' }, [
    el('span', { class: 'c-champ', text: infoTheme(themeDe(s)).libelle }),
    na ? el('span', { class: 'puce-natinnov', text: na }) : null,
    pot.pepite ? el('span', { class: 'c-pepite', text: 'Avant-garde' }) : null,
  ]));
  tete.append(el('p', { class: 'tete-meta', text: [s.origine.source_nom, s.pays, dateDe(s) ? `publié le ${dateFr(dateDe(s))}` : null].filter(Boolean).join(' · ') }));
}

// Pourquoi cette place dans l'onglet : la décomposition, lisible.
function explicationPotentiel(s) {
  const p = potentielDe(s), nature = natureDe(s);
  const titre = nature === 'innovation' ? `Intérêt d'innovation : ${p.valeur}/100` : `Importance pour la veille : ${p.valeur}/100`;
  return el('div', { class: `d-section potentiel${p.fort ? ' fort' : ''}` }, [
    el('h3', { text: titre }),
    p.pepite ? el('p', { class: 'encadre pepite' }, [el('strong', { text: 'Pourquoi c\'est d\'avant-garde : ' }), p.angle]) : null,
    el('ul', { class: 'potentiel-parts' }, [
      ...p.parts.map(([lib, poids]) => el('li', { text: `${lib} (${poids} %)` })),
      p.facteur < 1 ? el('li', { text: p.raisonFacteur }) : null,
    ]),
    p.faible && !p.pepite ? el('p', { class: 'note', text: 'Faible impact : masqué par défaut (voir Filtres).' }) : null,
    s.fiabilite < 40 ? el('p', { class: 'note', text: 'Fiabilité sous 40 : pas de pic au sismographe.' }) : null,
  ]);
}

// Les trois questions qui font une innovation : qu'est-ce qui est nouveau, quelle valeur pour qui, mis en œuvre où.
function criteresInnovation(s, { court = false } = {}) {
  const b = blocInnov(s);
  if (!b) return null;
  const mat = MATURITE[b.maturite], deg = DEGRE[b.degre] || DEGRE.incremental;
  const ligne = (q, r, def) => el('div', { class: 'critere' }, [el('dt', { text: q }), el('dd', { text: r || 'Non précisé par la source.' }), def && !court ? el('dd', { class: 'note', text: def }) : null]);
  return el('dl', { class: `criteres${court ? ' courts' : ''}` }, [
    ligne('Qu\'est-ce qui est nouveau ?', b.nouveaute),
    ligne('Quelle valeur, pour qui ?', b.valeur),
    ligne('Mis en œuvre où ?', b.mise_en_oeuvre || (b.maturite === 'idee' ? 'Pas encore essayée : c\'est une idée d\'application.' : '')),
    court || !b.chez_nous ? null : el('div', { class: 'critere chez-nous' }, [el('dt', { text: 'Et chez nous ?' }), el('dd', { text: b.chez_nous }),
      b.question ? el('dd', { class: 'question', text: b.question }) : null]),
    court ? null : el('div', { class: 'critere badges' }, [
      badge('Maturité', mat.lib, mat.def), badge('Degré', deg.lib, deg.def),
      TYPE_INNOV[b.type] ? badge('Type', ...TYPE_INNOV[b.type]) : null,
    ]),
  ]);
}
// Pastille avec sa définition en bulle, au survol, au clavier et au toucher (pas un simple title).
function badge(axe, lib, def) {
  const id = `bd-${Math.random().toString(36).slice(2, 8)}`;
  return el('span', { class: 'd-badge', tabindex: '0', 'aria-describedby': id }, [
    el('span', { class: 'd-axe', text: `${axe} : ` }), lib, el('span', { class: 'bulle', role: 'tooltip', id, text: def }),
  ]);
}

// Signaux en lien : même sujet d'abord, puis même thématique et même nature d'innovation (hors contexte).
// La mosaïque le demande pour chaque carreau : les signaux hors contexte sont donc rangés une seule fois, par sujet
// (ordre des données) et par couple thématique + nature d'innovation (importance décroissante), au lieu de
// reparcourir toute la veille pour chaque signal.
const cleProches = (s) => `${themeDe(s)}\u0000${natureInnovDe(s)}`;
function indexLiens() {
  if (etat.liens) return etat.liens;
  const sujets = new Map(), proches = new Map();
  const ranger = (index, cle, x) => { if (!index.has(cle)) index.set(cle, []); index.get(cle).push(x); };
  for (const x of etat.signaux) {
    if (natureDe(x) === 'contexte') continue;
    if (x.sujet_id) ranger(sujets, x.sujet_id, x);
    ranger(proches, cleProches(x), x);
  }
  for (const liste of proches.values()) liste.sort((a, b) => b.importance - a.importance);
  return (etat.liens = { sujets, proches });
}
function lieesDe(s) {
  if (s._liees) return s._liees;
  const { sujets, proches } = indexLiens();
  const meme = (s.sujet_id ? sujets.get(s.sujet_id) || [] : []).filter((x) => x.id !== s.id);
  const dejaCites = new Set(meme);
  const voisins = natureInnovDe(s) ? (proches.get(cleProches(s)) || []).filter((x) => x.id !== s.id && !dejaCites.has(x)) : [];
  return (s._liees = [...meme, ...voisins]);
}

// Éléments de contexte qui donnent de la profondeur : même sujet d'abord, puis même thématique.
function contextesDe(s) {
  if ((s.nature || 'innovation') === 'contexte') return [];
  const ctx = etat.signaux.filter((x) => x.id !== s.id && x.nature === 'contexte');
  const meme = ctx.filter((x) => x.sujet_id && x.sujet_id === s.sujet_id);
  const theme = ctx.filter((x) => !meme.includes(x) && themeDe(x) === themeDe(s) && (x.objet || []).some((o) => (s.objet || []).includes(o)));
  return [...meme, ...theme.sort((a, b) => b.importance - a.importance)].slice(0, 3);
}

/* ---------------- Détail d'un signal ---------------- */
function mesure(lib, val, cls, max = 100, texte) {
  const barre = el('span', { class: 'barre', 'aria-hidden': 'true' }, [el('span')]);
  barre.firstChild.style.width = `${Math.min(100, (val / max) * 100)}%`;
  return el('div', { class: `mesure ${cls}` }, [el('span', { text: lib }), barre, el('strong', { text: texte ?? String(val) })]);
}

const LIB_IMP = { ampleur: 'Ampleur', profondeur: 'Profondeur', nouveaute: 'Nouveauté', proximite: 'Proximité', transferabilite: 'Transférabilité TPE' };
const LIB_FIA = { provenance: 'Provenance', methode: 'Méthode', transparence: 'Transparence' };
const LIB_DIV = { importance: 'importance', fiabilite: 'fiabilité', verdict: 'verdict', pertinence: 'pertinence', nature: 'nature', maturite: 'maturité', degre: 'degré' };

const FLUX = { innovation: 'flux/innovations.xml', connaissance: 'flux/connaissances.xml', contexte: 'flux/contexte.xml' };
function boutonPartage(s) {
  const zone = el('div', { class: 'partage-zone', hidden: true });
  const b = el('button', { type: 'button', class: 'partager', 'aria-expanded': 'false' }, ['Partager ce signal']);
  b.addEventListener('click', async (e) => {
    e.stopPropagation();
    const url = `${location.origin}${location.pathname}#signal-${s.id}`;
    if (estTelephone() && navigator.share) {
      try { await navigator.share({ title: s.titre_fr, url }); return; } catch { /* annulé : on montre le lien */ }
    }
    const champ = el('input', { type: 'text', readonly: true, value: url, 'aria-label': 'Lien vers ce signal' });
    const etatCopie = el('span', { class: 'note', role: 'status' });
    const flux = new URL(FLUX[natureDe(s)], location.href).href;
    zone.replaceChildren(champ, etatCopie, el('p', { class: 'note' }, [
      `Pour recevoir chaque semaine les meilleurs signaux de l'onglet ${ONGLETS[natureDe(s)].titre}, abonnez votre lecteur de flux à : `,
      el('a', { href: flux, target: '_blank', rel: 'noopener noreferrer', text: 'flux RSS' }), '.']));
    zone.hidden = false; b.setAttribute('aria-expanded', 'true');
    champ.select();
    try { await navigator.clipboard.writeText(url); etatCopie.textContent = 'Lien copié.'; } catch { etatCopie.textContent = 'Copiez le lien ci-dessus.'; }
  });
  return el('div', { class: 'partage' }, [b, zone]);
}

// Lien direct (#signal-…) : ouvre la fiche dans son onglet.
function ouvrirDepuisLien() {
  const m = location.hash.match(/^#signal-([a-z0-9]{6,40})$/);
  if (!m) return false;
  const s = etat.parId.get(m[1]);
  if (!s) { ouvrirDepuisArchives(m[1]); return true; }
  changerOnglet(natureDe(s), { annonce: false });
  ouvrirSignal(s.id);
  return true;
}
// Un signal sorti de l'affichage (plus de 90 jours) reste citable : son lien direct le retrouve dans les archives
// mensuelles, du mois le plus récent au premier mois de la veille. Il est ouvert en fiche, sans carreau.
function moisArchives() {
  const fin = new Date(), debut = /^\d{4}-\d{2}/.test(etat.info.premier_jour || '') ? etat.info.premier_jour.slice(0, 7) : fin.toISOString().slice(0, 7);
  const l = [];
  for (let a = fin.getUTCFullYear(), mo = fin.getUTCMonth() + 1; l.length < 60; mo -= 1) {
    if (mo < 1) { mo = 12; a -= 1; }
    const cle = `${a}-${String(mo).padStart(2, '0')}`;
    if (cle < debut) break;
    l.push(cle);
  }
  return l;
}
async function ouvrirDepuisArchives(sid) {
  for (const mois of moisArchives()) {
    let liste;
    try { const r = await fetch(`data/archives/${mois}.json?v=${VERSION_DONNEES}`); if (!r.ok) continue; liste = (await r.json()).signaux; } catch { continue; }
    const s = Array.isArray(liste) && liste.find((x) => x && x.id === sid);
    if (!s || etat.parId.has(sid)) continue;
    s._archive = true;
    etat.parId.set(sid, s);
    changerOnglet(natureDe(s), { annonce: false });
    ouvrirSignal(sid);
    annoncer('Signal archivé : il n\u2019est plus dans la mosaïque, sa fiche reste consultable.');
    return true;
  }
  annoncer('Ce signal est introuvable, même dans les archives.');
  return false;
}

function remplirDetail(corps, s) {
  const t = etat.taxo;
  const nature = s.nature || 'innovation';
  const axe = s.axe && etat.axes[s.axe];
  // 1. L'essentiel : résumé, source, pourquoi c'est innovant, potentiel, contexte.
  const url = lienSur(s.origine.url);
  const o = s.origine;
  const meta = [o.source_nom, o.date_pub ? dateFr(o.date_pub) : null, `langue : ${langue(o.langue)}`, o.auteurs].filter(Boolean).join(' · ');
  const carte = url
    ? el('a', { class: 'origine', href: url, target: '_blank', rel: 'noopener noreferrer' }, [
        el('span', { class: 'o-titre', text: o.titre }), el('span', { class: 'o-meta', text: meta }),
        el('span', { class: 'o-lien', text: 'Lire la source ↗' }), el('span', { class: 'lecteur', text: ' (nouvel onglet)' }),
      ])
    : el('div', { class: 'origine' }, [el('span', { class: 'o-titre', text: o.titre }), el('span', { class: 'o-meta', text: meta })]);
  const partage = boutonPartage(s);
  const titreInnov = nature === 'innovation' ? 'Pourquoi c\'est une innovation' : nature === 'connaissance' ? 'Ce que cela éclaire pour les pratiques' : 'Ce qui change autour de nous';
  const ctx = contextesDe(s);
  const liees = lieesDe(s);
  const bouton = (x, avant) => el('li', {}, [el('button', { type: 'button', onclick: (e) => { e.stopPropagation(); ouvrirSignal(x.id); } }, [avant, x.titre_fr])]);
  // Pour situer et En lien : deux onglets, Pour situer d'abord (s'il y a du contexte).
  const onglets = [
    ctx.length ? ['situer', 'Pour situer', [
      el('p', { class: 'note', text: 'Des éléments de contexte de la veille qui éclairent ce signal.' }),
      el('ul', { class: 'meme-sujet' }, ctx.map((x) => bouton(x, null))),
    ]] : null,
    liees.length ? ['lien', `En lien (${liees.length})`, [
      el('p', { class: 'note', text: 'Même sujet, puis même thématique et même nature d\'innovation.' }),
      el('ul', { class: 'meme-sujet' }, liees.slice(0, 8).map((x) => bouton(x, x.sujet_id === s.sujet_id ? el('span', { class: 'lien-sujet', text: 'Même sujet · ' }) : null))),
    ]] : null,
  ].filter(Boolean);
  let blocOnglets = null;
  if (onglets.length) {
    const uid = `${s.id}-${Math.random().toString(36).slice(2, 7)}`;
    const liste = el('div', { class: 'd-onglets', role: 'tablist', 'aria-label': 'Pour aller plus loin' });
    const panneaux = onglets.map(([k, , contenu], i) => el('div', { class: 'd-onglet-panneau', role: 'tabpanel', id: `op-${uid}-${k}`, 'aria-labelledby': `ob-${uid}-${k}`, hidden: i > 0 }, contenu));
    const boutons = onglets.map(([k, lib], i) => {
      const b = el('button', { type: 'button', role: 'tab', id: `ob-${uid}-${k}`, 'aria-controls': `op-${uid}-${k}`, 'aria-selected': String(i === 0), tabindex: i === 0 ? '0' : '-1', text: lib });
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        boutons.forEach((x, j) => { x.setAttribute('aria-selected', String(j === i)); x.tabIndex = j === i ? 0 : -1; panneaux[j].hidden = j !== i; });
      });
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault(); const j = (i + (e.key === 'ArrowRight' ? 1 : boutons.length - 1)) % boutons.length; boutons[j].click(); boutons[j].focus();
      });
      return b;
    });
    liste.append(...boutons);
    blocOnglets = el('div', { class: 'd-section d-plus' }, [liste, ...panneaux]);
  }
  // Ordre : en bref, pourquoi c'est innovant, importance, source, puis pour situer / en lien.
  ajouter(corps,
    s._archive ? el('p', { class: 'd-archive', text: 'Signal archivé : il n\u2019est plus dans la mosaïque, sa fiche reste consultable par ce lien.' }) : null,
    el('div', { class: 'd-section' }, [el('h3', { text: 'En bref' }), el('p', { text: s.resume_fr })]),
    el('div', { class: 'd-section' }, [
      el('h3', { text: titreInnov }),
      nature === 'innovation' && (s.divergences || []).includes('nature')
        ? el('p', { class: 'note nature-discutee', text: 'Nature discutée : une seule des deux lectures y voit une innovation ; l\'autre la classe en connaissance ou en contexte. Les deux avis sont dans « En savoir plus sur la lecture ».' })
        : null,
      blocInnov(s) ? null : s.affirmation ? el('p', { text: s.affirmation }) : null,
      criteresInnovation(s) || el('div', { class: 'encadre' }, [el('strong', { text: `${libelleDe(s)[0].toUpperCase()}${libelleDe(s).slice(1)} : ` }), s.verdict_raison]),
    ]),
    explicationPotentiel(s),
    el('div', { class: 'd-section' }, [el('h3', { text: 'Source' }), carte, partage]),
    blocOnglets,
  );

  // 2. En savoir plus sur la lecture : notes, double lecture, classement, historique.
  const plus = el('details', { class: 'en-savoir-plus' }, [el('summary', { text: 'En savoir plus sur la lecture de ce signal' })]);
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
      ...(cols.some(([k]) => L[k].innovation) ? [
        ligne('Maturité', (x) => MATURITE[x.innovation?.maturite]?.lib || '–'),
        ligne('Degré', (x) => DEGRE[x.innovation?.degre]?.lib || '–'),
        ligne('Type', (x) => TYPE_INNOV[x.innovation?.type]?.[0] || '–'),
      ] : []),
      ligne('Pertinent', (x) => (x.pertinent ? 'oui' : 'non')),
    ]),
  ]);
  const raisons = el('dl', { class: 'raisons' });
  for (const [k, lib] of cols) {
    raisons.append(el('dt', { text: lib }), el('dd', { text: `Importance : ${L[k].raison_importance}` }), el('dd', { text: `Fiabilité : ${L[k].raison_fiabilite}` }), el('dd', { text: `Verdict : ${L[k].verdict_raison}` }));
  }
  const dims = el('div', { class: 'etiquettes' });
  for (const c of s.champ) dims.append(el('span', { class: 'etiquette-dim', text: `Champ : ${t.champ?.[c]?.libelle || c}` }));
  for (const d of s.domaine) dims.append(el('span', { class: 'etiquette-dim', text: `Domaine : ${t.domaine?.[d] || d}` }));
  for (const d of s.objet) dims.append(el('span', { class: 'etiquette-dim', text: `Objet : ${t.objet?.[d] || d}` }));
  const hist = el('ol', { class: 'historique' }, (s.historique || []).map((h) => el('li', {}, [el('time', { datetime: h.date, text: dateCourte(h.date) }), h.detail])));
  ajouter(plus,
    (s.divergences || []).length ? el('p', { class: 'puce-div', text: `≠ Lectures divergentes (${s.divergences.map((d) => LIB_DIV[d] || d).join(', ')})` }) : null,
    el('p', { class: 'd-meta', text: [s.nb_lectures === 1 ? 'une seule lecture' : 'double lecture', `langue d'origine : ${langue(o.langue)}`, `détecté le ${dateFr(s.date_detection)}`].join(' · ') }),
    el('div', { class: 'mesures' }, [
      mesure('Importance', s.importance, 'imp'),
      mesure('Fiabilité', s.fiabilite, 'fiab'),
      mesure('Écho', s.echo, 'echo', 6, `${s.echo}${s.echo_provisoire ? '*' : ''}`),
    ]),
    el('p', { class: 'note', text: `Écho : sources indépendantes qui parlent du même sujet sur 30 jours${s.echo_provisoire ? ' (provisoire : moins de 30 jours d\'historique)' : ''}.` }),
    el('div', { class: 'd-section' }, [el('h3', { text: 'Double lecture' }), table, raisons]),
    el('div', { class: 'd-section' }, [el('h3', { text: 'Classement' }), dims,
      el('p', { class: 'note', text: `Thématique : ${infoTheme(themeDe(s)).libelle} · nature de l'innovation : ${libNature(natureInnovDe(s)) || '–'} · sujet : ${s.sujet_libelle}${axe ? ` · sujet repris (${axe.statut === 'etabli' ? 'durablement' : 'plusieurs sources'})` : ''}` })]),
    el('div', { class: 'd-section' }, [el('h3', { text: 'Historique' }), hist]),
  );
  corps.append(plus);
}

/* ---------------- Synthèse par thématique ---------------- */
function construireSynthese() {
  const c = $('#corps-synthese'), y = etat.syntheses;
  if (!y || !Object.keys(y.syntheses || {}).length) { c.replaceChildren(el('p', { class: 'note', text: 'Pas encore de tendances.' })); return; }
  const champs = [...Object.keys(etat.themes || {}), ...Object.keys(etat.taxo.champ || {})].filter((k, i, l) => y.syntheses[k] && l.indexOf(k) === i);
  if (!champs.length) { c.replaceChildren(el('p', { class: 'note', text: 'Pas encore de tendances.' })); return; }
  const libTheme = (k) => y.syntheses[k]?.libelle || infoTheme(k).libelle || etat.taxo.champ?.[k]?.libelle || k;
  const coulTheme = (k) => etat.themes?.[k]?.couleur || etat.taxo.champ?.[k]?.couleur || '#8A8FA8';
  const zone = el('div', { class: 'synthese' });
  const puces = el('div', { class: 'puces-themes', role: 'group', 'aria-label': 'Thématique' });
  const montrer = (k) => {
    $$('button', puces).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === k)));
    const x = y.syntheses[k], parId = etat.parId;
    remplacer(zone,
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
      el('p', { class: 'note', text: `D'après ${x.nb_signaux} signaux d'importance 50 ou plus, sur ${y.fenetre_jours} jours. Rédigé le ${dateFr(y.date)} par Claude à partir des seuls signaux cités : à vérifier dans les sources.` }),
    );
  };
  for (const k of champs) {
    const b = el('button', { type: 'button', 'data-theme': k, text: libTheme(k), onclick: (e) => { e.stopPropagation(); montrer(k); } });
    b.style.setProperty('--teinte', coulTheme(k));
    puces.append(b);
  }
  c.replaceChildren(
    el('p', { class: 'intro-sujets', text: 'Ce qui bouge dans chaque thématique ce mois-ci, analysé par Claude. Chaque idée est une innovation (une pratique qui change) ou une connaissance nouvelle (un résultat qui éclaire les pratiques), avec ses signaux.' }),
    puces, zone,
  );
  montrer(champs[0]);
}

function construireJournal() {
  const i = etat.info, c = $('#corps-journal');
  if (!c) return;
  if (!i.date) { c.replaceChildren(el('p', { text: 'Pas encore de mise à jour.' })); return; }
  const r = i.recolte || {}, l = i.lectures || {};
  c.replaceChildren(
    el('h3', { text: `Mise à jour du ${dateFr(i.date)}` }),
    el('ul', {}, [
      el('li', { text: `Récolte : ${r.elements} éléments nouveaux, ${r.sources_ok} sources lues sur ${r.sources}.` }),
      el('li', { text: `Lecture 1 (Claude) : ${l.l1?.lus ?? 0} signaux lus.` }),
      el('li', { text: `Lecture 2 (Codex) : ${l.l2?.lus ?? 0} signaux lus.` }),
      el('li', { text: `Résultat : ${i.nouveaux} nouveaux signaux retenus, ${i.ecartes} écartés (hors périmètre ou douteux), ${i.total_affiches} affichés.` }),
      etat.syntheses?.date ? el('li', { text: `Tendances : rédigées le ${dateFr(etat.syntheses.date)}.` }) : null,
    ]),
  );
  const echecs = [...new Map((r.journal || []).filter((j) => j.statut !== 'ok').map((j) => [j.source, j])).values()];
  if (echecs.length) {
    c.append(el('h3', { text: 'Sources non lues aujourd\'hui' }), el('ul', {}, echecs.map((j) => el('li', { text: `${j.source} : ${j.statut === 'non_lu' ? 'non lue aujourd\'hui, nouvel essai demain' : j.statut === 'vide' ? `aucun article nouveau${j.jours_vides > 1 ? ` (${j.jours_vides} jours de suite)` : ''}` : j.statut === 'desactive' ? `désactivée (${j.erreur || 'source inaccessible'})` : 'échec de lecture'}` }))));
  }
  if ((i.injections_suspectees || []).length) {
    c.append(el('p', { class: 'note', text: `${i.injections_suspectees.length} page(s) écartée(s) car leur contenu semblait douteux.` }));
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
      `${d} n'est pas encore suivi. Envoyez la proposition sur GitHub : Sismo l'examinera à la prochaine mise à jour et l'ajoutera s'il convient.`,
      el('p', {}, [el('a', { class: 'bouton-jaune', href: lien, target: '_blank', rel: 'noopener noreferrer', text: 'Envoyer la proposition sur GitHub' })]),
      el('p', { class: 'note', text: 'Il faut un compte GitHub (gratuit) ; la proposition est publique. La réponse s\'affichera sous votre proposition.' }),
    ]));
  });
}

/* ---------------- Visite guidée ---------------- */
const ETAPES_VISITE = [
  { cible: () => $('#onglets-veille'), titre: 'Trois onglets', texte: 'Innovations : du nouveau qui crée de la valeur et qui est mis en œuvre quelque part. Connaissances : études et données qui éclairent les pratiques. Contexte : règles, marché et politiques qui changent autour de nous. Survolez un onglet pour sa définition.' },
  { cible: () => $('.mosaique:not([hidden]) .case, .liste:not([hidden]) .case'), titre: 'Les signaux', texte: 'Chaque carreau est un signal. Les plus intéressants sont à gauche, en grand. Survolez-le un instant pour lire son résumé.' },
  { cible: () => $('.case .c-haut'), titre: 'Thématique et nature', texte: 'La couleur et la première étiquette disent la thématique de travail ; la seconde, la nature de l\'innovation (IA, méthode, dispositif, règle…). Le quart d\'anneau jaune signale l\'avant-garde : un signal vraiment innovant, qui sort de l\'ordinaire. Cliquez sur une étiquette pour filtrer.' },
  { cible: () => $('.case .c-bas'), titre: 'Fiabilité, liens et écho', texte: 'Les barres de fiabilité disent la solidité de la preuve apportée par ce document ; « preuve faible » s\'affiche quand elle est fragile. Puis le nombre de signaux en lien et l\'écho.' },
  { cible: () => $('.case .c-ranger'), titre: 'À lire plus tard', texte: 'L\'épingle range le signal dans le dock, en bas de l\'écran, sans l\'ouvrir.' },
  { cible: () => $('.case .carreau'), titre: 'Ouvrir un signal', texte: 'Un clic l\'ouvre dans une fenêtre : résumé, ce qui est nouveau, la valeur et où c\'est mis en œuvre, la source et des éléments de contexte. Déplacez-la, réduisez-la dans le dock ou fermez-la.' },
  { cible: () => $('.axe-importance:not([hidden])'), titre: 'Trier et faire défiler', texte: 'Triez par importance ou par date, sur les 30 derniers jours ; faites défiler vers la droite pour voir la suite.' },
  { cible: () => $('#languettes-gauche .infos'), titre: 'Informations et réglages', texte: 'Fonctionnement (calculs, sources et journal de la dernière mise à jour) et accessibilité.' },
  { cible: () => $('#lancer-sismographe'), titre: 'Le sismographe', texte: 'Une ligne par thématique : chaque signal y fait une oscillation, et les signaux à fort potentiel d\'innovation font un pic. Il signale aussi l\'apparition d\'une nouvelle thématique ou d\'une nouvelle nature d\'innovation.' },
  { cible: () => $('#languettes-gauche [data-panneau="synthese"]'), titre: 'Les tendances', texte: 'Pour chaque thématique, l\'analyse des grands mouvements du mois, rédigée par Claude à partir des signaux.' },
  { cible: () => $('#languettes-gauche [data-panneau="ameliorer"]'), titre: 'Améliorer la détection', texte: 'Proposez un site à suivre : Sismo dit s\'il est déjà suivi ; sinon, vous l\'envoyez avec un compte GitHub et il est examiné.' },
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
const SISMO = { fenetre: 60, anims: [], raf: 0, premices: null, base: [], timers: [], vue: 'sismogramme' };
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
const libTaxo = (dim, v) => { const t = etat.taxo[dim]?.[v]; return typeof t === 'string' ? t : t?.libelle || v; };

// Les filtres de la personne, en clair.
function libellesFiltres() {
  const f = etat.filtres, l = [];
  for (const v of f.theme) l.push(infoTheme(v).libelle);
  for (const v of f.natinnov) l.push(libNature(v));
  for (const dim of ['champ', 'nature', 'verdict', 'domaine', 'objet', 'zone']) for (const v of f[dim]) l.push(libTaxo(dim, v));
  for (const v of f.axe) l.push(`Sujet : ${etat.sujets[v]?.libelle || etat.axes[v]?.libelle || v}`);
  for (const v of f.langue) l.push(`Langue : ${langue(v)}`);
  if (f.texte) l.push(`« ${f.texte} »`);
  if (f.pepites) l.push('Avant-garde');
  if (f.faibles) l.push('Signaux à faible impact inclus');
  if (f.divergences) l.push('Lectures divergentes');
  if (f.impMin) l.push(`Importance au moins ${f.impMin}`);
  if (f.fiabMin) l.push(`Fiabilité au moins ${f.fiabMin}`);
  if (f.periode !== 30) l.push(`${f.periode} derniers jours`);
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
    for (const s of l) champs[themeDe(s) || '—'] = (champs[themeDe(s) || '—'] || 0) + 1;
    const imp = moyenne(l.map((s) => s.importance));
    const origines = new Set(l.map((s) => s.origine.domaine_editorial)).size;
    const notesNouv = l.flatMap((s) => Object.values(s.lectures || {}).map((x) => x?.notes_importance?.nouveaute)).filter((x) => typeof x === 'number');
    const nouv = notesNouv.length ? moyenne(notesNouv) : imp / 20;
    const qualite = moyenne(l.map((s) => { const n = s.nature || 'innovation'; return n === 'innovation' ? INTENSITE[s.verdict] ?? 0.3 : n === 'connaissance' ? 0.5 : 0.2; }));
    const dates = l.map(dateDe);
    const r14 = dates.filter((d) => d >= l14).length, dansFenetre = dates.filter((d) => d >= debut).length;
    const s30 = l.filter((s) => dateDe(s) >= l30), o30 = new Set(s30.map((s) => s.origine.domaine_editorial)).size;
    const elan = Math.min(1, (r14 + 0.5 * (l.length - r14)) / 3);
    const diffusion = origines >= 3 ? 1 : origines === 2 ? 0.8 : 0.45;
    const potentiel = Math.round(100 * (0.3 * imp / 100 + 0.2 * Math.min(5, nouv) / 5 + 0.15 * qualite + 0.2 * elan + 0.15 * diffusion));
    const statut = etat.axes?.[cle]?.statut || '';
    let trajectoire;
    if (statut === 'emergent') trajectoire = 'Déjà émergent : doit se maintenir pour devenir installé.';
    else if (statut === 'etabli') trajectoire = 'Sujet installé.';
    else {
      const manque = Math.max(0, 5 - s30.length), manqueO = Math.max(0, 3 - o30), rythme = dansFenetre / SISMO.fenetre;
      if (!manque && !manqueO) trajectoire = 'Au seuil d\'un sujet émergent : confirmation lundi.';
      else {
        const j = rythme ? Math.ceil(Math.max(manque, manqueO * 1.5) / rythme) : Infinity;
        trajectoire = j <= 120
          ? `Au rythme observé (${dansFenetre} signa${dansFenetre > 1 ? 'ux' : 'l'} en ${SISMO.fenetre} jours), pourrait devenir émergent vers le ${dateFr(isoMoins(fin, -j))}.`
          : `Rythme encore faible (${dansFenetre} signa${dansFenetre > 1 ? 'ux' : 'l'} en ${SISMO.fenetre} jours) : à guetter, sans échéance prévisible.`;
      }
    }
    const pourquoi = [];
    if (imp >= 62) pourquoi.push(`importance ${Math.round(imp)}`);
    if (nouv >= 3.5) pourquoi.push('nouveauté marquée');
    if (l.some((s) => s.verdict === 'rupture')) pourquoi.push('rupture');
    else if (l.some((s) => s.verdict === 'amelioration')) pourquoi.push('amélioration documentée');
    if (l.some((s) => potentielDe(s).pepite)) pourquoi.push('avant-garde');
    if (r14) pourquoi.push(`${r14} signa${r14 > 1 ? 'ux' : 'l'} ces 14 jours`);
    pourquoi.push(origines >= 2 ? `${origines} sources indépendantes` : 'une seule source');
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

// Sismogramme : une ligne par thématique, le temps en abscisse. Chaque signal fait une oscillation
// d'autant plus ample qu'il est important ; un signal à fort potentiel d'innovation fait un pic.
// L'apparition d'une thématique ou d'une nature d'innovation est marquée par un repère daté.
const LIB_EV = { nouvelle_thematique: 'Nouvelle thématique', nouvelle_nature: 'Nouvelle nature d\'innovation', thematique_retiree: 'Thématique retirée', nature_retiree: 'Nature retirée', thematique_renommee: 'Thématique renommée' };
function tracerGramme(d, W, H, tels) {
  const g = svgEl('g', { class: 'sismo-gramme' });
  const parTheme = new Map();
  for (const s of SISMO.base) { if (dateDe(s) < d.jours[0]) continue; const k = themeDe(s) || '—'; if (!parTheme.has(k)) parTheme.set(k, []); parTheme.get(k).push(s); }
  const ordre = [...Object.keys(etat.themes || {}).filter((k) => parTheme.has(k)), ...[...parTheme.keys()].filter((k) => !etat.themes?.[k])];
  const gauche = tels ? 10 : 18, droite = 14, haut = 40, bas = 30;
  const fw = W - gauche - droite, nj = d.jours.length, lh = (H - haut - bas) / Math.max(1, ordre.length);
  const j0 = Date.parse(d.jours[0]);
  const xDe = (iso) => gauche + Math.min(nj - 0.5, Math.max(0.5, (Date.parse(iso) - j0) / 864e5 + 0.5)) / nj * fw;
  const grille = svgEl('g', { class: 'sismo-grille', 'aria-hidden': 'true' });
  let der = -1e9;
  d.jours.forEach((j, i) => {
    if ((nj - 1 - i) % 14) return;
    const x = gauche + (i + 0.5) / nj * fw;
    grille.append(svgEl('line', { x1: x, x2: x, y1: haut - 8, y2: H - bas, class: 'sismo-jour' }));
    if (x - der < 46) return;
    const t = svgEl('text', { x: x + 3, y: H - bas + 16, class: 'sismo-date' }); t.textContent = dateCourte(j); grille.append(t);
    der = x;
  });
  g.append(grille);
  // Repères : une thématique ou une nature apparaît, disparaît ou change de nom.
  const evs = (etat.carte?.evenements || []).filter((e) => LIB_EV[e.type] && e.date >= d.jours[0] && e.date <= d.fin);
  const nouvellesT = new Map(evs.filter((e) => e.type === 'nouvelle_thematique').map((e) => [e.id, e.date]));
  evs.forEach((e, k) => {
    const x = xDe(e.date), gaucheTexte = x > W * 0.55;
    const m = svgEl('g', { class: `sismo-evt ${e.type}`, tabindex: '0', role: 'img', 'aria-label': `${LIB_EV[e.type]} : ${e.libelle}, le ${dateFr(e.date)}. ${e.detail || ''}` });
    m.append(svgEl('line', { x1: x, x2: x, y1: haut - 22 + (k % 2) * 12, y2: H - bas, class: 'sismo-evt-ligne' }));
    const t = svgEl('text', { x: gaucheTexte ? x - 5 : x + 5, y: haut - 24 + (k % 2) * 12, 'text-anchor': gaucheTexte ? 'end' : 'start', class: 'sismo-evt-nom' });
    t.textContent = `${LIB_EV[e.type]} : ${e.libelle}`;
    m.append(t);
    g.append(m);
  });
  const lignes = [], points = [];
  ordre.forEach((k, i) => {
    const y0 = haut + lh * (i + 0.5), amp = Math.min(lh * 0.44, 64);
    const info = infoTheme(k), actus = parTheme.get(k);
    const voie = svgEl('g', { class: 'sismo-voie' });
    voie.style.setProperty('--teinte', info.couleur);
    const nom = `${info.libelle} (${actus.length})`;
    const lab = svgEl('text', { x: gauche, y: y0 - lh / 2 + 12, class: 'sismo-voie-nom' });
    lab.textContent = nom;
    voie.append(svgEl('line', { x1: gauche, x2: gauche + fw, y1: y0, y2: y0, class: 'sismo-voie-axe' }), lab);
    const w = Math.max(5, (fw / nj) * 1.3);
    const salves = actus.map((s) => { const p = potentielDe(s); return { s, p, x: xDe(dateDe(s)), a: amp * 0.7 * Math.pow(p.valeur / 100, 1.3), ph: aleaDe(s.id)() * 6, h: amp * (0.85 + 0.3 * Math.min(1, (p.valeur - SEUIL_FORT) / 30)) }; });
    const alea = aleaDe(k), pts = [];
    for (let x = gauche; x <= gauche + fw; x += 1.5) {
      let y = (alea() - 0.5) * 1.4;
      for (const b of salves) {
        const u = (x - b.x) / w;
        if (Math.abs(u) > 3) continue;
        y += b.a * Math.exp(-u * u * 1.1) * Math.sin(u * Math.PI * 2.2 + b.ph);
        if (b.p.fort) y += b.h * Math.exp(-(u * u) / 0.02);
      }
      pts.push(`${x.toFixed(1)},${(y0 - Math.max(-lh * 0.45, Math.min(amp * 1.2, y))).toFixed(1)}`);
    }
    const trace = svgEl('path', { d: `M${pts.join('L')}`, class: 'sismo-voie-trace' });
    voie.append(trace);
    if (nouvellesT.has(k)) { // avant son apparition, la ligne est voilée
      const xa = xDe(nouvellesT.get(k));
      voie.append(svgEl('rect', { x: gauche, y: y0 - lh / 2, width: Math.max(0, xa - gauche), height: lh, class: 'sismo-avant' }));
    }
    for (const b of salves) {
      const fort = b.p.fort;
      const cy = fort ? y0 - b.h - 2 : y0 - b.a * 0.75;
      const pt = svgEl('g', { class: `sismo-actu${fort ? ' pic' : ''}${b.p.pepite ? ' pepite' : ''}`, tabindex: fort ? '0' : '-1', role: 'button', 'aria-label': `${b.s.titre_fr} : importance et potentiel d'innovation ${b.p.valeur}${b.p.pepite ? ', avant-garde' : fort ? ', fort potentiel' : ''}` });
      pt.append(svgEl('circle', { cx: b.x, cy, r: fort ? 11 : 7, class: 'sismo-zone' }), svgEl('circle', { cx: b.x, cy, r: fort ? 5.5 : 2.6, class: 'sismo-point' }));
      pt.addEventListener('pointerenter', () => bulleActu(b.s, pt));
      pt.addEventListener('focus', () => bulleActu(b.s, pt));
      pt.addEventListener('pointerleave', () => { $('#sismo-bulle').hidden = true; });
      pt.addEventListener('blur', () => { $('#sismo-bulle').hidden = true; });
      pt.addEventListener('click', (e) => { e.stopPropagation(); detailActu(b.s); });
      pt.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); detailActu(b.s); } });
      voie.append(pt);
      points.push({ noeud: pt, x: b.x, fort });
    }
    g.append(voie);
    lignes.push(trace);
  });
  if (!ordre.length) { const t = svgEl('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', class: 'sismo-date' }); t.textContent = 'Aucun signal sur 60 jours avec ces filtres.'; g.append(t); }
  return { g, lignes, points, gauche, fw, haut, bas };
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
  const nFort = SISMO.base.filter((s) => dateDe(s) >= d.jours[0] && potentielDe(s).fort).length;
  $('#sismo-resume').textContent = `Sismogramme de ${SISMO.base.length} signaux sur ${SISMO.fenetre} jours, ${nFort} pic${nFort > 1 ? 's' : ''} de fort potentiel d'innovation. Prémices : ${d.premices.map((x) => `${x.libelle} (potentiel du sujet ${x.potentiel})`).join(' ; ') || 'aucune'}.`;
  const gramme = tracerGramme(d, W, H, tels);

  // --- Carte des sujets, par thématique ---
  const champs = Object.keys(etat.themes || {}).filter((c) => d.sujets.some((x) => x.champ === c));
  const haut = 8, basCarte = H - 12;
  const cols = tels || champs.length === 1 ? 1 : champs.length > 4 ? 3 : 2, lignes = Math.ceil(champs.length / cols);
  const rw = (W - 48 - (cols - 1) * 14) / cols, rh = (basCarte - haut - (lignes - 1) * 14) / Math.max(1, lignes);
  const regions = champs.map((cle, i) => {
    const x = 24 + (i % cols) * (rw + 14), y = haut + Math.floor(i / cols) * (rh + 14);
    return { cle, x, y, w: rw, h: rh, cx: x + rw / 2, cy: y + rh / 2 + 10 };
  });
  const carte = svgEl('g', { class: 'sismo-carte vue' });
  for (const r of regions) {
    const c = infoTheme(r.cle);
    const g = svgEl('g', { class: 'sismo-region' });
    const rect = svgEl('rect', { x: r.x, y: r.y, width: r.w, height: r.h, rx: 18 });
    rect.style.setProperty('--teinte', c.couleur);
    const t = svgEl('text', { x: r.x + 16, y: r.y + 24, class: 'sismo-region-nom' }); const maxc = Math.floor((r.w - 28) / 7.2); t.textContent = c.libelle.length > maxc ? `${c.libelle.slice(0, maxc - 1)}…` : c.libelle;
    t.style.setProperty('--teinte', c.couleur);
    g.append(rect);
    for (let k = 1; k <= 3; k++) g.append(svgEl('ellipse', { cx: r.cx, cy: r.cy, rx: r.w * 0.16 * k, ry: r.h * 0.13 * k, class: 'sismo-niveau' }));
    g.append(t);
    carte.append(g);
  }
  const places = placerSujets(d.sujets.filter((x) => champs.includes(x.champ)), regions);
  const noms = svgEl('g', { class: 'sismo-noms', 'aria-hidden': 'true' });
  places.forEach((x, rang) => {
    const coul = infoTheme(x.champ).couleur || '#111156';
    const g = svgEl('g', { class: `sismo-epi${x.statut ? ` ${x.statut}` : ''}${x.nouveau ? ' nouveau' : ''}${x.rangPremice ? ' premice' : ''}`, tabindex: '0', role: 'button', 'aria-label': `${x.libelle} : ${x.signaux.length} signaux, ${x.origines} source(s), importance moyenne ${x.imp}, potentiel ${x.potentiel}${x.rangPremice ? `, prémice numéro ${x.rangPremice}` : ''}` });
    g.style.setProperty('--teinte', coul);
    const n = Math.max(0, Math.min(3, x.signaux.length - 1));
    const ondes = [];
    for (let k = n; k >= 1; k--) ondes.push(svgEl('circle', { cx: x.cx, cy: x.cy, r: x.r * (1 + k * 0.5), class: 'sismo-onde' }));
    const coeur = svgEl('circle', { cx: x.cx, cy: x.cy, r: x.r, class: 'sismo-coeur' });
    g.append(...ondes, coeur);
    if (x.nouveau) {
      const rep = svgEl('circle', { cx: x.cx, cy: x.cy, r: x.r, class: 'sismo-replique' });
      rep.style.animationDelay = `${(aleaDe(x.cle + 'r')() * 4).toFixed(2)}s`;
      g.append(rep);
    }
    if (x.rangPremice) {
      const rg = svgEl('g', { class: 'sismo-rang' });
      rg.append(svgEl('circle', { cx: x.cx + x.r * 0.75, cy: x.cy - x.r * 0.75, r: 9 }));
      const t = svgEl('text', { x: x.cx + x.r * 0.75, y: x.cy - x.r * 0.75 + 3.6, 'text-anchor': 'middle' }); t.textContent = String(x.rangPremice);
      rg.append(t); g.append(rg);
    }
    g.addEventListener('pointerenter', () => bulleSismo(x, g));
    g.addEventListener('focus', () => bulleSismo(x, g));
    g.addEventListener('pointerleave', () => { $('#sismo-bulle').hidden = true; });
    g.addEventListener('blur', () => { $('#sismo-bulle').hidden = true; });
    g.addEventListener('click', (e) => { e.stopPropagation(); detailSismo(x); });
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); detailSismo(x); } });
    carte.append(g);
    x.rang = rang;
  });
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
  svg.append(gramme.g, carte);
  const voir = () => {
    gramme.g.style.display = SISMO.vue === 'carte' ? 'none' : '';
    carte.style.display = SISMO.vue === 'carte' ? '' : 'none';
    $$('#sismo-vues button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vue === SISMO.vue)));
    $$('#sismo-legende li[data-vue]').forEach((li) => { li.hidden = li.dataset.vue !== SISMO.vue; });
  };
  voir();
  if (!animer || SISMO.vue === 'carte') { listePremices(d, false); etatSismo(''); return; }

  // --- Animation : le stylet enregistre toutes les thématiques à la fois, les pics surgissent à leur passage ---
  $('#sismo-premices').replaceChildren(el('p', { class: 'sismo-attente', text: 'Prémices : calcul après l\'enregistrement…' }));
  etatSismo(`Enregistrement de ${SISMO.base.length} signa${SISMO.base.length > 1 ? 'ux' : 'l'} sur ${SISMO.fenetre} jours, par thématique…`);
  const DUREE = 3000;
  gramme.lignes.forEach((tr) => {
    const L = tr.getTotalLength();
    tr.style.strokeDasharray = `${L}`;
    SISMO.anims.push(tr.animate([{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: DUREE, easing: 'linear', fill: 'forwards' }));
  });
  const stylet = svgEl('line', { x1: gramme.gauche, x2: gramme.gauche, y1: gramme.haut - 8, y2: H - gramme.bas, class: 'sismo-bras' });
  gramme.g.append(stylet);
  SISMO.anims.push(stylet.animate([{ transform: 'translateX(0px)' }, { transform: `translateX(${gramme.fw}px)` }], { duration: DUREE, easing: 'linear', fill: 'forwards' }));
  gramme.points.forEach((p) => {
    const delai = ((p.x - gramme.gauche) / gramme.fw) * DUREE;
    SISMO.anims.push(p.noeud.animate(p.fort
      ? [{ opacity: 0, transform: 'scale(.2)' }, { opacity: 1, transform: 'scale(1.5)', offset: 0.6 }, { opacity: 1, transform: 'scale(1)' }]
      : [{ opacity: 0 }, { opacity: 1 }], { duration: p.fort ? 600 : 250, delay: delai, easing: 'ease-out', fill: 'backwards' }));
  });
  plusTard(() => { etatSismo(`Pics de fort potentiel d'innovation : ${nFort}. Estimation des prémices…`); stylet.remove(); }, DUREE + 100);
  plusTard(() => { listePremices(d, true); etatSismo(''); }, DUREE + 900);
}

// Bulle du sismographe : au-dessus du repère survolé, centrée ; dessous si la place manque en haut.
function montrerBulleSismo(repere, lignes) {
  const b = $('#sismo-bulle'), scene = $('#sismo-scene').getBoundingClientRect(), r = repere.getBoundingClientRect();
  b.replaceChildren(...lignes);
  b.hidden = false;
  const bw = b.offsetWidth, bh = b.offsetHeight;
  const left = r.left - scene.left + r.width / 2 - bw / 2;
  let top = r.top - scene.top - bh - 12;
  if (top < 4) top = r.bottom - scene.top + 12;
  b.style.left = `${Math.max(8, Math.min(left, scene.width - bw - 8))}px`;
  b.style.top = `${top}px`;
}
// Fiche du sismographe (un pic ou un sujet) : bouton Fermer, contenu, puis le focus va au titre.
function montrerDetailSismo(...contenu) {
  const a = $('#sismo-detail');
  remplacer(a,
    el('button', { type: 'button', class: 'bouton-icone sismo-detail-fermer', title: 'Fermer', onclick: (e) => { e.stopPropagation(); a.hidden = true; } }, [icone('M6 6l12 12M18 6L6 18', 'i-croix'), el('span', { class: 'lecteur', text: 'Fermer' })]),
    ...contenu,
  );
  a.hidden = false;
  a.querySelector('h3').tabIndex = -1;
  a.querySelector('h3').focus({ preventScroll: true });
}
function bulleActu(s, g) {
  const p = potentielDe(s), nature = libNature(natureInnovDe(s));
  montrerBulleSismo(g.querySelector('.sismo-point'), [
    el('strong', { text: s.titre_fr }),
    el('span', { text: `${infoTheme(themeDe(s)).libelle}${nature ? ` · ${nature}` : ''} · ${dateCourte(dateDe(s))}` }),
    el('span', { text: `Importance et potentiel ${p.valeur}${p.pepite ? ' · avant-garde' : p.fort ? ' · fort potentiel' : ''}` }),
  ]);
}
// Au clic sur un pic : pourquoi ce signal peut avoir un fort impact.
function detailActu(s) {
  const p = potentielDe(s), L1 = s.lectures?.l1 || s.lectures?.l2 || {}, echo = s.echo || 1;
  const parts = [`importance ${s.importance}/100`, `nouveauté ${p.nouv.toFixed(1)}/5`, libelleDe(s), `transférabilité ${p.transf.toFixed(1)}/5`, `fiabilité ${s.fiabilite}/100`, `${echo} source${echo > 1 ? 's' : ''} sur ce sujet`];
  montrerDetailSismo(
    el('p', { class: 'sismo-detail-champ', text: [infoTheme(themeDe(s)).libelle, libNature(natureInnovDe(s)), dateFr(dateDe(s))].filter(Boolean).join(' · ') }),
    el('h3', { text: s.titre_fr }),
    el('p', { class: `sismo-potentiel${p.fort ? ' fort' : ''}`, text: `${natureDe(s) === 'innovation' ? 'Intérêt d\'innovation' : 'Importance pour la veille'} ${p.valeur}/100${p.pepite ? ' · avant-garde' : p.fort ? ' · fort potentiel' : ''}` }),
    p.pepite ? el('p', { class: 'encadre pepite' }, [el('strong', { text: 'Pourquoi c\'est d\'avant-garde : ' }), p.angle]) : null,
    el('p', { class: 'premice-annonce' }, [el('span', { class: 'premice-lib', text: p.fort ? 'Pourquoi un fort potentiel' : 'Ce qu\'apporte ce signal' }), s.verdict_raison || s.affirmation || s.resume_fr]),
    L1.raison_importance ? el('p', { class: 'premice-annonce' }, [el('span', { class: 'premice-lib', text: 'Ce qui fait son importance' }), L1.raison_importance]) : null,
    el('ul', { class: 'sismo-parts' }, parts.map((t) => el('li', { text: t }))),
    el('button', { type: 'button', class: 'bouton-jaune', text: 'Ouvrir le signal', onclick: (e) => { e.stopPropagation(); fermerSismographe(); ouvrirSignal(s.id); } }),
  );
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
        el('span', { class: 'premice-meta', text: `${infoTheme(x.champ).libelle || ''} · ${x.signaux.length} signa${x.signaux.length > 1 ? 'ux' : 'l'} · ${x.origines} source${x.origines > 1 ? 's' : ''}` }),
        el('span', { class: 'premice-jauge' }, [el('span', { class: 'premice-piste', 'aria-hidden': 'true' }, [barre]), el('span', { class: 'premice-score', text: `Potentiel du sujet ${x.potentiel}/100, ${x.niveau}` })]),
        el('span', { class: 'premice-trajet', text: x.trajectoire }),
        p?.annonce ? el('span', { class: 'premice-annonce' }, [el('span', { class: 'premice-lib', text: `Ce que cela pourrait annoncer${p.horizon && p.horizon !== 'incertain' ? ` · horizon ${p.horizon}` : ''}` }), p.annonce]) : null,
        p?.confirmation ? el('span', { class: 'premice-annonce' }, [el('span', { class: 'premice-lib', text: 'À guetter pour confirmer' }), p.confirmation]) : null,
        el('span', { class: 'premice-pourquoi' }, x.pourquoi.map((t) => el('span', { text: t }))),
      ]),
    ])]);
  });
  a.replaceChildren(
    el('h3', { id: 'sismo-premices-titre', text: 'Prémices repérées' }),
    el('p', { class: 'note', text: 'Des sujets encore discrets qui pourraient grandir.' }),
    items.length ? el('ol', { class: 'premices' }, items) : el('p', { text: 'Aucune prémice avec ces filtres : élargissez-les pour comparer davantage de sujets.' }),
    el('p', { class: 'note premices-avert', text: `Estimation, pas une certitude (calcul détaillé dans Fonctionnement › Calculs)${SISMO.premices?.date ? ` ; lecture prospective de Claude du ${dateFr(SISMO.premices.date)}` : ''}.` }),
  );
  if (animer && !sansAnimation()) a.querySelectorAll('.premices li').forEach((li, i) => SISMO.anims.push(li.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay: i * 110, easing: 'ease-out', fill: 'backwards' })));
}

const libStatut = (st) => ({ surveille: 'à surveiller', emergent: 'sujet émergent', etabli: 'sujet installé', archive: 'archivé' }[st] || '');
function bulleSismo(x, g) {
  montrerBulleSismo(g.querySelector('.sismo-coeur'), [
    el('strong', { text: x.rangPremice ? `${x.rangPremice}. ${x.libelle}` : x.libelle }),
    el('span', { text: `${x.signaux.length} signa${x.signaux.length > 1 ? 'ux' : 'l'} · ${x.origines} source${x.origines > 1 ? 's' : ''} · importance moyenne ${x.imp} · potentiel ${x.potentiel}` }),
    el('span', { text: [infoTheme(x.champ).libelle, libStatut(x.statut), x.nouveau ? 'nouveau aujourd\'hui' : ''].filter(Boolean).join(' · ') }),
  ]);
}
function detailSismo(x) {
  const p = SISMO.premices?.sujets?.[x.cle];
  montrerDetailSismo(
    el('p', { class: 'sismo-detail-champ', text: [infoTheme(x.champ).libelle, libStatut(x.statut), x.rangPremice ? `prémice n° ${x.rangPremice}` : ''].filter(Boolean).join(' · ') }),
    el('h3', { text: x.libelle }),
    el('p', { class: 'note', text: `${x.signaux.length} signa${x.signaux.length > 1 ? 'ux' : 'l'}, ${x.origines} source${x.origines > 1 ? 's' : ''} indépendante${x.origines > 1 ? 's' : ''}, importance moyenne ${x.imp}, potentiel ${x.potentiel}/100.` }),
    el('p', { class: 'premice-trajet', text: x.trajectoire }),
    p?.annonce ? el('p', { class: 'premice-annonce' }, [el('span', { class: 'premice-lib', text: `Ce que cela pourrait annoncer (lecture de Claude)${p.horizon ? ` · horizon ${p.horizon}` : ''}` }), p.annonce]) : null,
    p?.confirmation ? el('p', { class: 'premice-annonce' }, [el('span', { class: 'premice-lib', text: 'À guetter pour confirmer' }), p.confirmation]) : null,
    el('ul', { class: 'meme-sujet' }, x.signaux.map((s) => el('li', {}, [el('button', { type: 'button', text: s.titre_fr, onclick: (e) => { e.stopPropagation(); fermerSismographe(); ouvrirSignal(s.id); } })]))),
  );
}

async function chargerPremices() {
  if (SISMO.premices) return;
  try {
    const r = await fetch(`data/premices.json?v=${VERSION_DONNEES}`);
    SISMO.premices = r.ok ? await r.json() : {};
  } catch { SISMO.premices = {}; }
}

// Ouverture : la sismographie porte directement sur les filtres de la personne (rappelés dans l'en-tête, avec
// « Modifier les filtres »). Rouvert avec les mêmes filtres, le sismographe montre le même résultat, sans rejouer.
function lancerSismographe() {
  if (!etat.signaux.length) return;
  fermerTiroir({ rendreFocus: false });
  SISMO.retour = document.activeElement;
  const base = filtrer();
  const cle = JSON.stringify([libellesFiltres(), base.map((s) => s.id)]);
  const meme = SISMO.cle === cle && !$('#sismo-resultat').hidden;
  const o = $('#sismographe'), bouton = $('#lancer-sismographe');
  o.hidden = false;
  bouton.setAttribute('aria-expanded', 'true');
  document.body.classList.add('sismo-ouvert');
  // Comme les autres panneaux : il sort de son bouton, dans sa couleur, et y rentre à la fermeture.
  const jeton = (o._jeton = (o._jeton || 0) + 1);
  o.classList.add('en-morph');
  const sortie = morph(formeLanguette(bouton, 'gauche'), formeSismo(o)).then(() => { if (o._jeton === jeton) o.classList.remove('en-morph'); });
  if (meme) {
    requestAnimationFrame(() => tracerSismo({ animer: false }));
    $('#sismo-titre').focus({ preventScroll: true });
    return;
  }
  arreterSismo();
  SISMO.base = base;
  SISMO.cle = cle;
  const n = base.length, nbSujets = new Set(base.map((s) => s.sujet_id || s.sujet_cle || s.id)).size;
  if (nbSujets < 2) {
    SISMO.cle = null;
    $('#sismo-sous-titre').textContent = `${n} signa${n > 1 ? 'ux' : 'l'} avec vos filtres`;
    $('#sismo-perimetre').textContent = `Trop peu de matière avec ces filtres (${n} signa${n > 1 ? 'ux' : 'l'}, ${nbSujets} sujet). Élargissez-les pour que la sismographie compare des sujets.`;
    $('#sismo-accueil').hidden = false;
    $('#sismo-resultat').hidden = true;
    $('#sismo-legende').hidden = true;
    $('#sismo-vues').hidden = true;
    $('#sismo-modifier').focus({ preventScroll: true });
    return;
  }
  $('#sismo-accueil').hidden = true;
  $('#sismo-resultat').hidden = true;
  sortie.then(() => { if (o._jeton === jeton) demarrerSismographie(); });
}
const formeSismo = (o) => ({ rect: o.getBoundingClientRect(), rayon: estTelephone() ? '24px 24px 0 0' : '0 28px 8px 0', fond: '#FBFAF6', tete: o.querySelector('.sismo-tete').offsetHeight, teinte: '#FBFAF6' });
const sismoOuvert = () => !$('#sismographe').hidden;
// 2. Enregistrement puis résultat, propres à ce lancement.
async function demarrerSismographie() {
  await chargerPremices();
  const filtres = libellesFiltres(), n = SISMO.base.length;
  $('#sismo-sous-titre').replaceChildren(
    `${n} signa${n > 1 ? 'ux' : 'l'} · ${filtres.length ? `vos filtres : ${filtres.join(', ')}` : `toute la veille, ${SISMO.fenetre} derniers jours`} · `,
    el('button', { type: 'button', class: 'bouton-lien', text: 'Modifier les filtres', onclick: (e) => { e.stopPropagation(); fermerSismographe({ rendreFocus: false }); ouvrirTiroir('filtres'); } }),
  );
  $('#sismo-accueil').hidden = true;
  $('#sismo-resultat').hidden = false;
  $('#sismo-legende').hidden = false;
  $('#sismo-vues').hidden = false;
  SISMO.vue = 'sismogramme';
  $('#sismo-titre').focus({ preventScroll: true });
  requestAnimationFrame(() => tracerSismo({ animer: !sansAnimation() }));
}
function fermerSismographe({ rendreFocus = true } = {}) {
  const o = $('#sismographe'), bouton = $('#lancer-sismographe');
  if (o.hidden) return;
  arreterSismo();
  const de = formeSismo(o);
  o.hidden = true;
  o._jeton = (o._jeton || 0) + 1;
  o.classList.remove('en-morph');
  bouton.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('sismo-ouvert');
  morph(de, formeLanguette(bouton, 'gauche'));
  if (rendreFocus) bouton.focus({ preventScroll: true });
}
function initSismographe() {
  const o = $('#sismographe');
  $('#sismo-fermer').addEventListener('click', fermerSismographe);
  $('#sismo-modifier').addEventListener('click', () => { fermerSismographe({ rendreFocus: false }); ouvrirTiroir('filtres'); });
  $$('#sismo-vues button').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); SISMO.vue = b.dataset.vue; tracerSismo({ animer: false }); }));
  o.addEventListener('click', (e) => { e.stopPropagation(); if (!e.target.closest('.sismo-epi, .sismo-actu, .sismo-detail, .premice')) $('#sismo-detail').hidden = true; });
  o.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); if (!$('#sismo-detail').hidden) $('#sismo-detail').hidden = true; else fermerSismographe(); }
  });
  let attente;
  addEventListener('resize', () => { if (o.hidden || $('#sismo-resultat').hidden) return; clearTimeout(attente); attente = setTimeout(() => tracerSismo({ animer: false }), 150); });
}

/* ---------------- Aperçu au survol ---------------- */
// Après un temps d'arrêt sur un carreau (souris seulement), un aperçu montre le résumé, sans rien ouvrir.
const APERCU_DELAI = 1200;
function initApercu() {
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const bulle = el('div', { class: 'apercu', id: 'apercu', role: 'tooltip', hidden: '' });
  document.body.append(bulle);
  let minuterie = null, courant = null;
  const cacher = () => { clearTimeout(minuterie); minuterie = null; courant = null; bulle.hidden = true; };
  const montrer = (c) => {
    const s = etat.parId.get(c.dataset.id);
    if (!s || !document.contains(c) || c.classList.contains('ouvert')) return;
    const p = potentielDe(s);
    bulle.replaceChildren(...[
      el('p', { class: 'apercu-titre', text: s.titre_fr }),
      blocInnov(s) ? criteresInnovation(s, { court: true }) : el('p', { text: s.resume_fr || s.affirmation || '' }),
      p.pepite ? el('p', { class: 'apercu-pepite' }, [el('strong', { text: 'Avant-garde : ' }), p.angle]) : null,
      el('p', { class: 'apercu-meta', text: [s.origine?.source_nom, dateDe(s) ? dateFr(dateDe(s)) : null].filter(Boolean).join(' · ') }),
    ].filter(Boolean));
    bulle.hidden = false;
    const r = c.getBoundingClientRect(), b = bulle.getBoundingClientRect(), m = 10;
    let x = r.right + m;
    if (x + b.width > innerWidth - m) x = r.left - b.width - m;
    if (x < m) x = Math.min(innerWidth - b.width - m, Math.max(m, r.left));
    let y = Math.min(Math.max(m, r.top), innerHeight - b.height - m);
    if (x === Math.max(m, r.left) && r.left - b.width - m < m) y = r.bottom + m > innerHeight - b.height ? Math.max(m, r.top - b.height - m) : r.bottom + m;
    Object.assign(bulle.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px` });
  };
  document.addEventListener('mouseover', (e) => {
    const c = e.target.closest?.('.carreau');
    if (c === courant) return;
    cacher();
    if (!c || !c.dataset.id || c.closest('.fenetre, #dock')) return;
    courant = c;
    minuterie = setTimeout(() => montrer(c), APERCU_DELAI);
  });
  for (const ev of ['mousedown', 'keydown', 'wheel']) document.addEventListener(ev, cacher, { passive: true });
  $('#mosaique').addEventListener('scroll', cacher, { passive: true });
}

/* ---------------- Barre de défilement ---------------- */
// Une vraie barre : flèches, curseur qu'on fait glisser, et le sens aux deux bouts (plus innovant → moins innovant, ou les dates).
function majDefil() {
  const m = $('#mosaique'), d = $('#defil');
  if (!m || !d) return;
  const total = m.scrollWidth, vu = m.clientWidth, x0 = m.scrollLeft, x1 = x0 + vu;
  const rien = total <= vu + 2;
  $('.axe-importance')?.classList.toggle('sans-defil', rien);
  d.style.left = `${(x0 / total) * 100}%`;
  d.style.width = `${Math.min(100, (vu / total) * 100)}%`;
  const prec = $('#defil-prec'), suiv = $('#defil-suiv');
  if (prec) prec.disabled = x0 < 4;
  if (suiv) suiv.disabled = x1 >= total - 4;
  const deb = $('#axe-debut'), fin = $('#axe-fin');
  if (!deb || !fin) return;
  if (etat.tri !== 'date') { deb.textContent = ONGLETS[etat.onglet].plus; fin.textContent = ONGLETS[etat.onglet].moins; return; }
  // Tri par date : dates du premier et du dernier carreau visibles, on voit le temps glisser.
  const vus = [];
  for (const c of m.querySelectorAll('.case[data-date]')) {
    const g = parseFloat(c.style.left), l = parseFloat(c.style.width);
    if (g + l > x0 && g < x1) vus.push(c.dataset.date);
  }
  vus.sort();
  const court = (x) => new Date(`${x}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  deb.textContent = vus.length ? (x0 < 4 ? `Plus récent · ${court(vus.at(-1))}` : court(vus.at(-1))) : 'Plus récent';
  fin.textContent = vus.length ? (x1 >= total - 4 ? `${court(vus[0])} · Plus ancien` : court(vus[0])) : 'Plus ancien';
}
function initDefil() {
  const m = $('#mosaique'), piste = $('.axe-importance .fleche');
  const doux = () => (document.documentElement.classList.contains('sans-animation') ? 'auto' : 'smooth');
  $('#defil-prec')?.addEventListener('click', (e) => { e.stopPropagation(); m.scrollBy({ left: -m.clientWidth * 0.8, behavior: doux() }); });
  $('#defil-suiv')?.addEventListener('click', (e) => { e.stopPropagation(); m.scrollBy({ left: m.clientWidth * 0.8, behavior: doux() }); });
  // Glisser le curseur (ou cliquer sur la piste) amène la mosaïque à cet endroit.
  const aller = (x) => { const r = piste.getBoundingClientRect(); m.scrollLeft = ((x - r.left) / r.width) * m.scrollWidth - m.clientWidth / 2; };
  piste.addEventListener('pointerdown', (e) => { e.stopPropagation(); piste.setPointerCapture(e.pointerId); piste.classList.add('saisi'); aller(e.clientX); });
  piste.addEventListener('pointermove', (e) => { if (piste.hasPointerCapture(e.pointerId)) aller(e.clientX); });
  const lacher = (e) => { piste.classList.remove('saisi'); if (piste.hasPointerCapture(e.pointerId)) piste.releasePointerCapture(e.pointerId); };
  piste.addEventListener('pointerup', lacher);
  piste.addEventListener('pointercancel', lacher);
  piste.addEventListener('click', (e) => e.stopPropagation());
}

/* ---------------- Démarrage ---------------- */
function init() {
  initAcces();
  initOnglets();
  initOngletsVeille();
  initVisite();
  for (const id of ['filtres', 'synthese', 'methode', 'accessibilite', 'ameliorer']) initTiroir(elPanneau(id));
  $$('.languettes [data-panneau]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); basculerTiroir(b.dataset.panneau); }));
  $('#lancer-sismographe').addEventListener('click', (e) => { e.stopPropagation(); if (sismoOuvert()) fermerSismographe(); else lancerSismographe(); });
  initSismographe();
  initApercu();
  $('#dock').addEventListener('click', (e) => e.stopPropagation());
  // Clic à côté : le tiroir de réglage se referme (les fenêtres restent, comme sur un bureau).
  document.addEventListener('click', () => { fermerTiroir({ rendreFocus: false }); fermerSismographe({ rendreFocus: false }); });
  addEventListener('resize', () => $$('.fenetre:not([hidden])').forEach(appliquerPos));
  document.addEventListener('keydown', (e) => {
    if (e.target.matches?.('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!$('#visite').hidden) return;
    const k = e.key.toLowerCase();
    const raccourcis = { f: 'filtres', t: 'synthese', s: 'synthese', m: 'methode', a: 'accessibilite' };
    if (raccourcis[k]) ouvrirTiroir(raccourcis[k]);
    else if (k === 'j') { ouvrirTiroir('methode'); $('#onglet-journal')?.click(); }
    else if (k === 'g') { if (sismoOuvert()) fermerSismographe(); else lancerSismographe(); }
    else if (e.key === 'Escape') {
      if (sismoOuvert()) fermerSismographe();
      else if (ui.tiroir) fermerTiroir();
      else { const f = $('.fenetre.active:not([hidden])'); if (f) fermerFenetre(f.id.slice(8)); }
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
  initDefil();
  let attente;
  addEventListener('resize', () => { clearTimeout(attente); attente = setTimeout(() => { dessiner(); majDefil(); }, 120); });
  charger();
}
init();
