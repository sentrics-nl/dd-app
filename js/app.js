// DD-app — invullen op het dak. Schermen: Vandaag · Inspectie (6 tabbladen) · Instellingen.
import { snelleCheck, magInleveren, PARAGRAFEN } from './check.js';
import * as db from './opslag.js';
import * as bron from './bron.js';
import { verklein } from './fotos.js';
import { pakket } from './invoer.js';

export const APP_VERSIE = '0.4.2';
const TABS = [['project', 'Project'], ['dak', 'Dak'], ['opbouw', 'Opbouw'], ['toetsing', 'Toetsing'], ['fotos', "Foto's"], ['inleveren', 'Controle']];
const KEUZES = [['+', '+'], ['NC1', 'NC1'], ['NC2', 'NC2'], ['NVT', 'n.v.t.']];
const S = { datum: null, stops: [], standaard: null, insp: null, fotos: [null, null, null, null], etiketten: [], parFotos: {}, tab: 'project', sheet: null, bezig: false, inst: { thema: 'auto' } };
const app = document.getElementById('app');

// ---------- hulpjes ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vandaagIso = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const nlDatum = (iso) => new Date(iso + 'T12:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
const tijd = (iso) => new Date(iso).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', hour12: false });
const eersteRegel = (s) => String(s || '').split('\n')[0];
const keuzeTekst = (k) => (k === 'NVT' ? 'n.v.t.' : k);
const keuzeKlasse = (k) => ({ '+': 'k-plus', NC1: 'k-nc', NC2: 'k-nc', NVT: 'k-nvt' }[k] || 'k-leeg');

function zetPad(obj, pad, waarde) {
  const d = pad.split('.');
  let o = obj;
  for (const k of d.slice(0, -1)) o = o[k];
  o[d.at(-1)] = waarde;
}
function leesPad(obj, pad) { return pad.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); }

function toast(tekst, soort = '') {
  const t = document.getElementById('toast');
  t.textContent = tekst; t.className = 'toast zichtbaar ' + soort;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = 'toast'; }, 3200);
}

// ---------- auto-bewaren ----------
let bewaarTimer = null;
let bezigBewaren = 0;
function toonBewaren() {
  const b = document.getElementById('bewaard');
  if (!b) return;
  const bezig = bezigBewaren > 0 || bewaarTimer !== null;
  b.textContent = bezig ? 'Bewaren…' : 'Bewaard ✓';
  b.classList.toggle('ok', !bezig);
}
function bewaar() {
  if (!S.insp) return;
  S.insp.gewijzigd = Date.now();
  clearTimeout(bewaarTimer);
  bewaarTimer = setTimeout(bewaarNu, 300);
  toonBewaren();
}
async function bewaarNu() {
  clearTimeout(bewaarTimer);
  bewaarTimer = null;
  if (!S.insp) return;
  bezigBewaren++;
  toonBewaren();
  try {
    await db.schrijf('inspecties', S.insp.id, S.insp);
  } finally {
    bezigBewaren--;
    toonBewaren();
  }
}
async function bewaarFotos() {
  await db.schrijf('fotos', S.insp.id, S.fotos.map((f) => (f ? { blob: f.blob, naam: f.naam } : null)));
  await db.schrijf('fotos', S.insp.id + '/etiket', S.etiketten.map((f) => ({ blob: f.blob, naam: f.naam, laag: f.laag })));
  await db.schrijf('fotos', S.insp.id + '/par', Object.fromEntries(Object.entries(S.parFotos).map(([p, l]) => [p, l.map((f) => ({ blob: f.blob, naam: f.naam }))])));
  const b = document.getElementById('bewaard');
  if (b) { b.textContent = 'Bewaard ✓'; b.classList.add('ok'); }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') bewaarNu(); else hervatInleveren(); });
window.addEventListener('online', () => hervatInleveren());
// onderbroken inleveren (app op de achtergrond, geen bereik): vanzelf opnieuw proberen
function hervatInleveren() {
  if (S.insp?.inleveren_hervatten && !S.bezig && navigator.onLine !== false && document.visibilityState === 'visible') {
    setTimeout(() => { if (S.insp?.inleveren_hervatten && !S.bezig) { toast('Versturen wordt hervat…', 'groen'); inleveren(); } }, 1500);
  }
}

// ---------- thema ----------
function zetThema() { document.documentElement.dataset.thema = S.inst.thema; }

// ---------- routering ----------
async function route() {
  const [, scherm, id, tab] = (location.hash || '#/vandaag').split('/');
  S.sheet = null;
  if (scherm === 'inspectie' && id) return toonInspectie(decodeURIComponent(id), tab || 'project');
  if (scherm === 'instellingen') return toonInstellingen();
  return toonVandaag();
}
window.addEventListener('hashchange', () => { bewaarNu(); route(); });

function kop({ titel, sub = '', terug = '', rechts = '' }) {
  return `<header class="kop">
    <div class="kop-rij">
      ${terug ? `<a class="kop-terug" href="${terug}" aria-label="Terug naar Vandaag"><span aria-hidden="true">‹</span> Vandaag</a>` : '<span></span>'}
      ${rechts}
    </div>
    <h1>${esc(titel)}</h1>
    ${sub ? `<p class="kop-sub">${sub}</p>` : ''}
  </header>`;
}

// ---------- Vandaag ----------
async function toonVandaag() {
  if (S.insp) await bewaarNu();
  S.insp = null;
  document.title = 'Vandaag — DD-app';
  const instKnop = '<a class="icoonknop" href="#/instellingen" aria-label="Instellingen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5A3.5 3.5 0 1 0 12 8.5a3.5 3.5 0 0 0 0 7Zm7.4-2.5.1-1-.1-1 2.1-1.6-2-3.5-2.5 1a7 7 0 0 0-1.7-1L15 3h-4l-.4 2.7a7 7 0 0 0-1.7 1l-2.5-1-2 3.5L6.5 11l-.1 1 .1 1-2.1 1.6 2 3.5 2.5-1a7 7 0 0 0 1.7 1L11 21h4l.4-2.7a7 7 0 0 0 1.7-1l2.5 1 2-3.5-2.2-1.8Z"/></svg></a>';
  app.innerHTML = kop({ titel: 'Vandaag', sub: esc(nlDatum(S.datum)), rechts: instKnop }) + '<main class="inhoud" id="lijst"><p class="leeg">Laden…</p></main>';
  let data = null, offline = false, inlog = false, fout = '';
  try {
    data = await bron.laadStops(S.datum);
    if (data) await db.schrijf('instellingen', 'stops/' + S.datum, data);
  } catch (e) {
    data = await db.lees('instellingen', 'stops/' + S.datum);
    if (e instanceof bron.InlogNodig) inlog = true; else { offline = true; fout = e.message; }
  }
  S.stops = (data?.stops || []).slice().sort((a, b) => (a.route_volgorde || 0) - (b.route_volgorde || 0));
  const insps = new Map((await db.alles('inspecties')).map((i) => [i.id, i]));
  const lijst = document.getElementById('lijst');
  const inlogBlok = inlog ? `<div class="melding oranje inlog"><p><b>Inloggen bij Google</b> om de planning op te halen en in te leveren.</p>
      ${bron.klaarVoorInlog() ? '<button class="knop-hoofd" data-actie="login">Inloggen met Google</button>' : '<p>Client-ID ontbreekt nog (config.js).</p>'}</div>` : '';
  if (!S.stops.length) {
    if (inlog) { lijst.innerHTML = inlogBlok; return; }
    lijst.innerHTML = `<div class="leeg"><p><b>Geen inspecties voor deze dag.</b></p><p>De dagplanning zet de stops hier neer. Andere dag kiezen kan bij Instellingen.</p></div>`;
    return;
  }
  lijst.innerHTML = inlogBlok + (offline ? `<p class="melding oranje">Geen verbinding — laatst opgehaalde planning.${fout && navigator.onLine ? ' (' + esc(fout) + ')' : ''}</p>` : '') + S.stops.map((st) => {
    const i = insps.get(st.id);
    const status = i?.status === 'ingeleverd' ? ['Ingeleverd ✓', 'st-klaar'] : i ? ['Bezig', 'st-bezig'] : ['Te doen', 'st-open'];
    return `<article class="stop">
      <button class="stop-hoofd" data-actie="open" data-id="${esc(st.id)}" aria-label="Open inspectie ${esc(st.rapportnummer)} ${esc(st.klantnaam)}">
        <span class="stop-volgorde" aria-label="Stop ${esc(st.route_volgorde || '')}">${esc(st.route_volgorde || '')}</span>
        <span class="stop-info">
          <span class="stop-klant">${esc(st.klantnaam)}</span>
          <span class="stop-adres">${esc(st.adres)}, ${esc(st.plaats)}</span>
          <span class="stop-meta">${esc(st.rapportnummer)} · ${esc(st.dd_nummer)}${st.heeft_vorig ? '' : ' · <span class="tag">Nieuwe klant</span>'}</span>
        </span>
        <span class="status ${status[1]}">${status[0]}</span>
      </button>
      ${st.let_op ? `<p class="letop">${esc(st.let_op)}</p>` : ''}
      <div class="stop-links">
        ${st.route_url ? `<a href="${esc(st.route_url)}" target="_blank" rel="noopener">Route</a>` : ''}
        ${st.sat_url ? `<a href="${esc(st.sat_url)}" target="_blank" rel="noopener">Satelliet</a>` : ''}
        ${st.telefoon ? `<a href="tel:${esc(st.telefoon)}">Bellen</a>` : ''}
      </div>
    </article>`;
  }).join('');
}

// ---------- inspectie maken / laden ----------
function nieuweInspectie(stop, vorig, std) {
  const pars = new Map((std?.paragrafen || []).map((p) => [p.paragraaf, p]));
  const vt = new Map((vorig?.toetsing || []).map((r) => [r.paragraaf, r]));
  const toetsing = PARAGRAFEN.map((p) => {
    const s = pars.get(p) || {};
    const v = vt.get(p);
    const keuze = v ? v.keuze : (s.standaard || '+');
    const bevinding = v ? (v.bevinding || '') : ((keuze === 'NVT' ? s.tekst_nvt : s.tekst_plus) || '');
    return { paragraaf: p, onderwerp: s.onderwerp || '', keuze, bevinding, nc_omschrijving: '', standaard: { keuze, bevinding } };
  });
  const leegProject = { soort_project: '', aard_project: '', voorman: '', uitvoerder: '', onderaannemer: '' };
  return {
    id: stop.id, stop, status: 'open', gemaakt: Date.now(),
    bron: vorig ? `vorig rapport ${vorig.bron_rapport || ''}`.trim() : 'standaard (nieuwe klant)',
    vorig_projectnummer: vorig?.projectnummer || '',
    project: { ...leegProject, ...(vorig?.project || {}) },
    dak: {
      dakvlak: stop.dakvlak || vorig?.dak?.dakvlak || '', dakvorm: stop.dakvorm || vorig?.dak?.dakvorm || '',
      oppervlak_m2: stop.oppervlak_m2 ?? '', hoogte_m: '', gereed_pct: '',
    },
    dakopbouw: (stop.dakopbouw?.length ? stop.dakopbouw : vorig?.dakopbouw || []).map((l) => ({ laag: l.laag || '', product: l.product || '' })),
    grondslag: [...(vorig?.grondslag || [])],
    toetsing,
  };
}

async function laadInspectie(id) {
  if (S.insp?.id === id) return S.insp;
  let insp = await db.lees('inspecties', id);
  if (!insp) {
    let stop = S.stops.find((s) => s.id === id);
    if (!stop) { const d = await db.lees('instellingen', 'stops/' + S.datum); stop = d?.stops?.find((s) => s.id === id); }
    if (!stop) return null;
    const vorig = stop.heeft_vorig === false ? null : await bron.laadVorig(stop.klantcode).catch(() => null);
    insp = nieuweInspectie(stop, vorig, S.standaard);
    await db.schrijf('inspecties', id, insp);
  }
  S.insp = insp;
  const f = (await db.lees('fotos', id)) || [null, null, null, null];
  S.fotos.forEach((x) => x?.url && URL.revokeObjectURL(x.url));
  S.fotos = f.map((x) => (x ? { ...x, url: URL.createObjectURL(x.blob) } : null));
  S.etiketten.forEach((x) => URL.revokeObjectURL(x.url));
  S.etiketten = ((await db.lees('fotos', id + '/etiket')) || []).map((x) => ({ ...x, url: URL.createObjectURL(x.blob) }));
  Object.values(S.parFotos).flat().forEach((x) => URL.revokeObjectURL(x.url));
  const pf = (await db.lees('fotos', id + '/par')) || {};
  S.parFotos = Object.fromEntries(Object.entries(pf).map(([p, l]) => [p, l.map((x) => ({ ...x, url: URL.createObjectURL(x.blob) }))]));
  hervatInleveren();
  return insp;
}

const checkInvoer = () => ({ ...S.insp, fotos: S.fotos });
const afwijkend = (r) => r.keuze !== r.standaard.keuze || r.bevinding !== r.standaard.bevinding || r.keuze.startsWith('NC');

// ---------- inspectiescherm ----------
async function toonInspectie(id, tab) {
  const insp = await laadInspectie(id);
  if (!insp) { location.hash = '#/vandaag'; return; }
  S.tab = TABS.some(([t]) => t === tab) ? tab : 'project';
  const st = insp.stop;
  document.title = `${st.rapportnummer} — DD-app`;
  const bezig = bezigBewaren > 0 || bewaarTimer !== null;
  const rechts = `<span id="bewaard" class="bewaard${bezig ? '' : ' ok'}" aria-live="polite">${bezig ? 'Bewaren…' : 'Bewaard ✓'}</span>`;
  app.innerHTML = kop({ titel: st.klantnaam, sub: `${esc(st.rapportnummer)} · ${esc(st.dd_nummer)} · ${esc(st.plaats)}`, terug: '#/vandaag', rechts })
    + `<nav class="tabs" aria-label="Onderdelen">${TABS.map(([t, n]) => `<a href="#/inspectie/${encodeURIComponent(id)}/${t}" class="tab${t === S.tab ? ' actief' : ''}" ${t === S.tab ? 'aria-current="page"' : ''} data-tab="${t}">${n}<span class="tab-tel" data-tel="${t}"></span></a>`).join('')}</nav>`
    + `<main class="inhoud met-balk" id="tabinhoud">${tabInhoud()}</main>`
    + `<div class="balk"><button class="knop-hoofd" id="hoofdknop" data-actie="hoofd">${hoofdTekst()}</button></div>`
    + '<div id="sheet"></div>';
  document.querySelector('.tab.actief')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  werkTellersBij();
}

function hoofdTekst() {
  if (S.bezig) return S.bezigTekst || 'Bezig met inleveren…';
  const i = TABS.findIndex(([t]) => t === S.tab);
  if (i < TABS.length - 1) return `Verder: ${TABS[i + 1][1]}`;
  return S.insp.status === 'ingeleverd' ? 'Opnieuw inleveren' : 'Inleveren';
}

function werkTellersBij() {
  if (!S.insp) return;
  const n = S.fotos.filter(Boolean).length;
  const afw = S.insp.toetsing.filter(afwijkend).length;
  const nl = S.insp.toetsing.filter((r) => r.nagelopen).length, tot = S.insp.toetsing.length;
  const tel = { fotos: `${n}/4`, toetsing: nl === tot ? '✅' : `${nl}/${tot}` };
  void afw;
  for (const el of document.querySelectorAll('[data-tel]')) el.textContent = tel[el.dataset.tel] || '';
}

function tabInhoud() {
  return { project: tabProject, dak: tabDak, opbouw: tabOpbouw, toetsing: tabToetsing, fotos: tabFotos, inleveren: tabControle }[S.tab]();
}
function herteken() {
  const el = document.getElementById('tabinhoud');
  if (el) el.innerHTML = tabInhoud();
  const k = document.getElementById('hoofdknop');
  if (k) { k.textContent = hoofdTekst(); k.disabled = S.bezig; }
  werkTellersBij();
}

// veld met optionele snelkeuzes
function veld(pad, label, { chips = [], hint = '', textarea = false, invoer = 'text', eenheid = '' } = {}) {
  const w = leesPad(S.insp, pad) ?? '';
  const id = 'v-' + pad.replace(/\./g, '-');
  const el = textarea
    ? `<textarea id="${id}" data-pad="${pad}" rows="3">${esc(w)}</textarea>`
    : `<input id="${id}" data-pad="${pad}" value="${esc(w)}" autocomplete="off" ${invoer === 'getal' ? 'inputmode="decimal"' : ''} enterkeyhint="next">`;
  return `<div class="veld">
    <label for="${id}">${esc(label)}</label>
    <div class="veld-invoer${eenheid ? ' met-eenheid' : ''}">${el}${eenheid ? `<span class="eenheid">${eenheid}</span>` : ''}</div>
    ${chips.length ? `<div class="chips" role="group" aria-label="Snelkeuze ${esc(label)}">${chips.map((c) => `<button type="button" class="chip${String(w) === c ? ' aan' : ''}" data-actie="kies" data-pad="${pad}" data-waarde="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
    ${hint ? `<p class="hint">${hint}</p>` : ''}
  </div>`;
}

function tabProject() {
  const st = S.insp.stop, kl = S.standaard?.keuzelijsten || {};
  const rij = (n, w) => (w ? `<div class="info-rij"><dt>${n}</dt><dd>${w}</dd></div>` : '');
  return `<section class="groep">
      <h2>Opdracht</h2>
      <dl class="info">
        ${rij('Opdrachtgever', esc(st.klantnaam))}
        ${rij('Projectlocatie', `${esc(st.adres)}, ${esc(st.plaats)}`)}
        ${rij('Contactpersoon', esc(st.contactpersoon))}
        ${rij('Telefoon', st.telefoon ? `<a href="tel:${esc(st.telefoon)}">${esc(st.telefoon)}</a>` : '')}
        ${rij('Projectnummer', esc(st.projectnummer || S.insp.vorig_projectnummer))}
        ${rij('Rapport', `${esc(st.rapportnummer)} · ${esc(st.dd_nummer)}`)}
        ${rij('Audit-id', st.audit_id ? esc(st.audit_id) : '<span class="rood-tekst">ontbreekt</span>')}
        ${rij('Ingevuld uit', esc(S.insp.bron))}
      </dl>
    </section>
    <section class="groep">
      <h2>Project</h2>
      ${veld('project.soort_project', 'Soort project', { chips: kl.soort_project || [] })}
      ${veld('project.aard_project', 'Aard project', { chips: (kl.aard_project || []).slice(0, 3) })}
      ${veld('project.voorman', 'Voorman')}
      ${veld('project.uitvoerder', 'Uitvoerder')}
      ${veld('project.onderaannemer', 'Onderaannemer', { chips: kl.onderaannemer || [] })}
    </section>`;
}

function tabDak() {
  const kl = S.standaard?.keuzelijsten || {};
  return `<section class="groep">
    <h2>Gegevens dak</h2>
    ${veld('dak.dakvlak', 'Dakvlak')}
    ${veld('dak.dakvorm', 'Dakvorm', { chips: kl.dakvorm || [] })}
    ${veld('dak.oppervlak_m2', 'Dakoppervlak', { invoer: 'getal', eenheid: 'm²' })}
    ${veld('dak.hoogte_m', 'Hoogte dak', { invoer: 'getal', eenheid: 'm' })}
    ${veld('dak.gereed_pct', 'Percentage gereed', { invoer: 'getal', eenheid: '%' })}
    <p class="hint">Alleen een getal typen is genoeg; het rapport krijgt dan “± 500 m2”, “± 9 m”, “75 %”.</p>
  </section>`;
}

function tabOpbouw() {
  const kl = S.standaard?.keuzelijsten || {};
  const lagen = S.insp.dakopbouw.map((l, i) => `<div class="laag">
      <div class="laag-kop">
        <label for="v-dakopbouw-${i}-laag">Laag ${i + 1}</label>
        <div class="laag-knoppen">
          <button type="button" class="icoonknop klein" data-actie="laag-op" data-i="${i}" aria-label="Laag ${i + 1} omhoog" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="icoonknop klein" data-actie="laag-neer" data-i="${i}" aria-label="Laag ${i + 1} omlaag" ${i === S.insp.dakopbouw.length - 1 ? 'disabled' : ''}>↓</button>
          <button type="button" class="icoonknop klein weg" data-actie="laag-weg" data-i="${i}" aria-label="Laag ${i + 1} verwijderen">✕</button>
        </div>
      </div>
      <div class="laag-velden">
        <input id="v-dakopbouw-${i}-laag" class="laag-code" data-pad="dakopbouw.${i}.laag" value="${esc(l.laag)}" list="lagen" autocomplete="off" aria-label="Laagcode ${i + 1}" placeholder="BF">
        <textarea data-pad="dakopbouw.${i}.product" rows="2" aria-label="Product laag ${i + 1}" placeholder="Product met CTG/KOMO">${esc(l.product)}</textarea>
      </div>
    </div>`).join('');
  const grond = S.insp.grondslag.map((g, i) => `<div class="grond">
      <input data-pad="grondslag.${i}" value="${esc(g)}" aria-label="Grondslag ${i + 1}" autocomplete="off">
      <button type="button" class="icoonknop klein weg" data-actie="grond-weg" data-i="${i}" aria-label="Grondslag ${i + 1} verwijderen">✕</button>
    </div>`).join('');
  return `<section class="groep">
      <h2>Dakopbouw <small>van boven naar beneden</small></h2>
      ${lagen || '<p class="leeg-klein">Nog geen lagen.</p>'}
      <datalist id="lagen">${(kl.laag || []).map((l) => `<option value="${esc(l)}">`).join('')}</datalist>
      <button type="button" class="knop-tweede" data-actie="laag-erbij">+ Laag toevoegen</button>
    </section>
    <section class="groep">
      <h2>Etiketfoto's <small>optioneel</small></h2>
      <p class="hint" style="margin:0 4px 10px">Foto van het etiket per laag. Op de Mac komt er een voorstel voor de dakopbouw uit; de app vult zelf niets in.</p>
      ${S.etiketten.length ? `<div class="etiketten">${S.etiketten.map((f, i) => `<div class="etiket">
        <img src="${f.url}" alt="Etiketfoto ${i + 1}">
        <select data-etiket="${i}" aria-label="Laag bij etiketfoto ${i + 1}">
          <option value="">Laag kiezen</option>
          ${S.insp.dakopbouw.map((l, n) => `<option value="${n}" ${f.laag === n ? 'selected' : ''}>Laag ${n + 1}${l.laag ? ' · ' + esc(l.laag) : ''}</option>`).join('')}
        </select>
        <button type="button" class="icoonknop klein weg" data-actie="etiket-weg" data-i="${i}" aria-label="Etiketfoto ${i + 1} verwijderen">✕</button>
      </div>`).join('')}</div>` : ''}
      <input type="file" id="etiket-invoer" accept="image/*" multiple hidden>
      <button type="button" class="knop-tweede" data-actie="etiket-kies">+ Etiketfoto</button>
    </section>
    <section class="groep">
      <h2>Grondslag <small>regels zonder laagcode</small></h2>
      ${grond || '<p class="leeg-klein">Geen.</p>'}
      <button type="button" class="knop-tweede" data-actie="grond-erbij">+ Regel toevoegen</button>
    </section>`;
}

function rijKnop(r, i) {
  return `<button type="button" class="rij${r.nagelopen ? ' nagelopen' : ''}" data-actie="rij" data-i="${i}" aria-label="${r.nagelopen ? 'Nagelopen: ' : ''}${esc(r.onderwerp)}">
    <span class="par">${r.nagelopen ? '<span class="vink" aria-hidden="true">✅</span>' : ''}${r.paragraaf === 'ALG' ? 'Alg.' : '§' + r.paragraaf}</span>
    <span class="rij-tekst"><span class="rij-titel">${esc(r.onderwerp)}</span><span class="rij-bev">${esc(eersteRegel(r.keuze.startsWith('NC') ? r.nc_omschrijving || 'Omschrijving NC ontbreekt' : r.bevinding)) || '<i>geen tekst</i>'}</span></span>
    ${(S.parFotos[r.paragraaf] || []).length ? `<span class="rij-foto" aria-label="${S.parFotos[r.paragraaf].length} foto">📷${S.parFotos[r.paragraaf].length}</span>` : ''}
    <span class="keuze ${keuzeKlasse(r.keuze)}">${keuzeTekst(r.keuze)}</span>
  </button>`;
}

function tabToetsing() {
  const t = S.insp.toetsing;
  const afw = t.map((r, i) => [r, i]).filter(([r]) => afwijkend(r));
  const rest = t.map((r, i) => [r, i]).filter(([r]) => !afwijkend(r));
  const klaar = t.filter((r) => r.nagelopen).length;
  const volgende = t.findIndex((r) => !r.nagelopen);
  return `<p class="uitleg">Alles staat al ingevuld uit ${esc(S.insp.bron)}. Tik een paragraaf aan, pas aan wat vandaag anders is en tik op <b>Bevestigen ✅</b>.</p>
    <div class="voortgang${klaar === t.length ? ' af' : ''}" role="status">
      <div class="voortgang-tekst"><b>${klaar === t.length ? '✅ Alles nagelopen' : `Nagelopen ${klaar} van ${t.length}`}</b>
      ${volgende >= 0 ? `<button type="button" class="knop-link" data-actie="verder-rij" data-i="${volgende}">Verder bij ${t[volgende].paragraaf === 'ALG' ? 'Alg.' : '§' + t[volgende].paragraaf} →</button>` : ''}</div>
      <div class="voortgang-balk" aria-hidden="true"><div style="width:${Math.round(klaar / t.length * 100)}%"></div></div>
    </div>
    ${afw.length ? `<section class="groep"><h2>Afwijkend <small>${afw.length}</small></h2><div class="rijen">${afw.map(([r, i]) => rijKnop(r, i)).join('')}</div></section>` : ''}
    <section class="groep"><h2>${afw.length ? 'Ongewijzigd' : 'Alle paragrafen'} <small>${rest.length}</small></h2><div class="rijen">${rest.map(([r, i]) => rijKnop(r, i)).join('')}</div></section>`;
}

// ---------- bottom sheet toetsing ----------
function stdPar(p) { return (S.standaard?.paragrafen || []).find((x) => x.paragraaf === p) || {}; }

function toonSheet(i) {
  S.sheet = i;
  const r = S.insp.toetsing[i], s = stdPar(r.paragraaf);
  const nc = r.keuze === 'NC1' || r.keuze === 'NC2';
  const zinnen = (r.keuze === 'NVT' ? s.keuzezinnen_nvt : nc ? s.keuzezinnen_nc : s.keuzezinnen_plus) || [];
  const el = document.getElementById('sheet');
  el.innerHTML = `<div class="sheet-achter" data-actie="sheet-dicht"></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-titel">
      <div class="greep" aria-hidden="true"></div>
      <h3 id="sheet-titel">${r.paragraaf === 'ALG' ? 'Algemeen' : '§' + r.paragraaf} <span>${esc(r.onderwerp)}</span></h3>
      <div class="segment" role="radiogroup" aria-label="Beoordeling">
        ${KEUZES.map(([k, n]) => `<button type="button" role="radio" aria-checked="${r.keuze === k}" class="seg ${r.keuze === k ? 'aan ' + keuzeKlasse(k) : ''}" data-actie="keuze" data-k="${k}">${n}</button>`).join('')}
      </div>
      ${nc ? `<div class="veld"><label for="v-nc">Omschrijving non-conformiteit <b class="rood-tekst">verplicht</b></label>
        <textarea id="v-nc" data-pad="toetsing.${i}.nc_omschrijving" rows="3" placeholder="Wat wijkt af van de BRL?">${esc(r.nc_omschrijving)}</textarea></div>` : ''}
      <div class="veld"><label for="v-bev">Bevinding</label>
        <textarea id="v-bev" data-pad="toetsing.${i}.bevinding" rows="5">${esc(r.bevinding)}</textarea></div>
      ${parFotoBlok(r.paragraaf)}
      ${zinnen.length ? `<div class="zinnen"><p class="hint">Vaste teksten — tik om over te nemen</p>${zinnen.slice(0, 6).map((z, n) => `<button type="button" class="zin" data-actie="zin" data-n="${n}">${esc(z)}</button>`).join('')}</div>` : ''}
      <button type="button" class="knop-hoofd" data-actie="sheet-bevestig">Bevestigen ✅</button>
    </div>`;
  document.body.classList.add('sheet-open');
}
// foto's bij een bevinding (in de kolom Bevindingen van de toetsingstabel), max 2 per paragraaf
const MAX_PAR_FOTO = 2;
function parFotoBlok(par) {
  const l = S.parFotos[par] || [];
  return `<div class="veld par-fotos"><label>Foto bij bevinding <small>(max ${MAX_PAR_FOTO}, komt in het rapport onder de bevinding)</small></label>
    <div class="par-foto-rij">${l.map((f, n) => `<figure class="par-foto"><img src="${f.url}" alt="Foto ${n + 1} bij bevinding">
      <button type="button" class="icoonknop klein weg" data-actie="par-foto-weg" data-n="${n}" aria-label="Foto ${n + 1} bij bevinding verwijderen">✕</button></figure>`).join('')}</div>
    ${l.length < MAX_PAR_FOTO ? `<button type="button" class="knop-tweede" data-actie="par-foto-kies">📷 Foto bij bevinding</button>
    <input type="file" id="par-foto-invoer" accept="image/*" ${MAX_PAR_FOTO - l.length > 1 ? 'multiple' : ''} hidden>` : ''}</div>`;
}
async function parFotosGekozen(bestanden) {
  const par = S.insp.toetsing[S.sheet].paragraaf;
  const l = S.parFotos[par] || (S.parFotos[par] = []);
  const ruimte = MAX_PAR_FOTO - l.length;
  if (bestanden.length > ruimte) toast(`Er past nog ${ruimte} foto bij deze bevinding`, 'oranje');
  for (const b of [...bestanden].slice(0, ruimte)) {
    try { const f = await verklein(b); l.push({ ...f, url: URL.createObjectURL(f.blob) }); } catch { toast(`Foto ${b.name} kan niet gelezen worden`, 'rood'); }
  }
  await bewaarFotos();
  toonSheet(S.sheet);
}
function sluitSheet() {
  S.sheet = null;
  document.getElementById('sheet').innerHTML = '';
  document.body.classList.remove('sheet-open');
  herteken();
}
function kiesKeuze(k) {
  const r = S.insp.toetsing[S.sheet], s = stdPar(r.paragraaf);
  const auto = ['', s.tekst_plus, s.tekst_nvt, r.standaard.bevinding].map((x) => (x || '').trim());
  const oud = r.keuze;
  r.keuze = k;
  if (auto.includes((r.bevinding || '').trim())) {
    if (k === r.standaard.keuze) r.bevinding = r.standaard.bevinding;
    else if (k === 'NVT') r.bevinding = s.tekst_nvt || 'Niet van toepassing.';
    else if (k === '+' ) r.bevinding = s.tekst_plus || '';
    else if (oud === 'NVT') r.bevinding = '';
  }
  bewaar();
  toonSheet(S.sheet);
}

// ---------- foto's ----------
function tabFotos() {
  const slots = S.fotos.map((f, i) => f
    ? `<figure class="foto" data-slot="${i}">
        <img src="${f.url}" alt="Foto ${i + 1}" draggable="false">
        <figcaption>Foto ${i + 1}</figcaption>
        <div class="foto-knoppen">
          <button type="button" class="greepknop" data-greep="${i}" aria-label="Foto ${i + 1} slepen">⠿</button>
          <button type="button" class="icoonknop klein" data-actie="foto-op" data-i="${i}" aria-label="Foto ${i + 1} naar voren" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="icoonknop klein" data-actie="foto-neer" data-i="${i}" aria-label="Foto ${i + 1} naar achteren" ${i === 3 ? 'disabled' : ''}>↓</button>
          <button type="button" class="icoonknop klein weg" data-actie="foto-weg" data-i="${i}" aria-label="Foto ${i + 1} verwijderen">✕</button>
        </div>
      </figure>`
    : `<button type="button" class="foto leeg" data-slot="${i}" data-actie="foto-kies" data-i="${i}"><span class="plus">+</span>Foto ${i + 1}</button>`).join('');
  return `<p class="uitleg">Kies 4 foto's voor onderaan het rapport. De volgorde hier is de volgorde in het rapport; sleep of gebruik de pijlen.</p>
    <div class="fotos">${slots}</div>
    <input type="file" id="foto-invoer" accept="image/*" multiple hidden>
    <button type="button" class="knop-tweede" data-actie="foto-kies">Kies uit galerij</button>`;
}

let fotoStart = null;
async function fotosGekozen(bestanden, vanaf) {
  const vrij = [];
  for (let i = 0; i < 4; i++) { const j = (vanaf + i) % 4; if (!S.fotos[j]) vrij.push(j); }
  const lijst = [...bestanden].slice(0, vrij.length);
  if (bestanden.length > vrij.length) toast(`Er passen nog ${vrij.length} foto's bij`, 'oranje');
  for (const [n, b] of lijst.entries()) {
    try {
      const f = await verklein(b);
      S.fotos[vrij[n]] = { ...f, url: URL.createObjectURL(f.blob) };
    } catch { toast(`Foto ${b.name} kan niet gelezen worden`, 'rood'); }
  }
  await bewaarFotos();
  herteken();
}
function wisselFotos(a, b) {
  if (b < 0 || b > 3 || a === b) return;
  [S.fotos[a], S.fotos[b]] = [S.fotos[b], S.fotos[a]];
  bewaarFotos();
  herteken();
}

// slepen met vinger of muis (via de greep)
let sleep = null;
document.addEventListener('pointerdown', (e) => {
  const g = e.target.closest('[data-greep]');
  if (!g) return;
  e.preventDefault();
  sleep = { van: Number(g.dataset.greep), el: g.closest('.foto') };
  sleep.el.classList.add('sleept');
  g.setPointerCapture?.(e.pointerId);
});
document.addEventListener('pointermove', (e) => {
  if (!sleep) return;
  document.querySelectorAll('.foto.doel').forEach((x) => x.classList.remove('doel'));
  const onder = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.dataset?.slot !== undefined && x !== sleep.el);
  onder?.classList.add('doel');
});
document.addEventListener('pointerup', (e) => {
  if (!sleep) return;
  const onder = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.dataset?.slot !== undefined && x !== sleep.el);
  const van = sleep.van;
  sleep.el.classList.remove('sleept');
  sleep = null;
  document.querySelectorAll('.foto.doel').forEach((x) => x.classList.remove('doel'));
  if (onder) wisselFotos(van, Number(onder.dataset.slot));
});

// ---------- controle & inleveren ----------
const TABNAAM = Object.fromEntries(TABS);
function tabControle() {
  const m = snelleCheck(checkInvoer());
  const rood = m.filter((x) => x.ernst === 'rood'), oranje = m.filter((x) => x.ernst === 'oranje');
  const t = S.insp.toetsing;
  const nNc = t.filter((r) => r.keuze.startsWith('NC')).length;
  const melding = (x) => `<li class="check ${x.ernst}">
      <span class="check-code">${x.code}</span>
      <span class="check-tekst">${esc(x.tekst)}</span>
      <a class="check-ga" href="#/inspectie/${encodeURIComponent(S.insp.id)}/${x.tab === 'inleveren' ? 'inleveren' : x.tab}">${TABNAAM[x.tab] || ''}</a>
    </li>`;
  const ing = S.insp.status === 'ingeleverd'
    ? `<p class="melding groen">Ingeleverd om ${tijd(S.insp.ingeleverd_op)}. ${S.insp.ingeleverd_map ? 'Het rapport wordt op de Mac gemaakt.' : ''} Opnieuw inleveren vervangt de vorige versie.</p>` : '';
  return `${ing}
    <section class="groep samenvatting">
      <div class="tegel"><b>${t.filter(afwijkend).length}</b><span>afwijkend</span></div>
      <div class="tegel"><b>${nNc}</b><span>NC</span></div>
      <div class="tegel"><b>${S.fotos.filter(Boolean).length}/4</b><span>foto's</span></div>
    </section>
    <section class="groep">
      <h2>Snelle check</h2>
      ${rood.length ? `<p class="melding rood">${rood.length} ${rood.length === 1 ? 'punt moet' : 'punten moeten'} eerst opgelost worden.</p>` : '<p class="melding groen">Geen blokkerende punten — klaar om in te leveren.</p>'}
      ${m.length ? `<ul class="checks">${[...rood, ...oranje].map(melding).join('')}</ul>` : ''}
      ${oranje.length ? '<p class="hint">Oranje punten mogen; ze worden bij de controle op de Mac meegenomen.</p>' : ''}
    </section>`;
}

async function inleveren() {
  if (S.bezig) return;
  await bewaarNu();
  const m = snelleCheck(checkInvoer());
  if (!magInleveren(m)) {
    if (S.tab !== 'inleveren') location.hash = `#/inspectie/${encodeURIComponent(S.insp.id)}/inleveren`;
    else herteken();
    toast('Eerst de rode punten oplossen', 'rood');
    return;
  }
  S.bezig = true; herteken();
  try {
    const uit = await bron.leverIn(S.insp.id, pakket(S.insp, S.fotos, APP_VERSIE, S.etiketten, S.parFotos), (n, tot) => {
      S.bezigTekst = `Versturen ${n} van ${tot}… app open houden`;
      const k = document.getElementById('hoofdknop'); if (k) k.textContent = S.bezigTekst;
    });
    S.insp.status = 'ingeleverd';
    delete S.insp.inleveren_hervatten;
    S.insp.ingeleverd_op = new Date().toISOString();
    S.insp.ingeleverd_map = uit.map || '';
    await bewaarNu();
    toast('Ingeleverd ✓', 'groen');
  } catch (e) {
    if (e instanceof bron.InlogNodig) toast('Eerst opnieuw inloggen bij Google (Instellingen of Vandaag). Alles blijft bewaard.', 'rood');
    else if (e instanceof bron.NetwerkFout || e instanceof TypeError) {
      S.insp.inleveren_hervatten = true; await bewaarNu();
      toast('Versturen onderbroken (' + e.message + '). De app probeert het vanzelf opnieuw zodra je hier terug bent of weer bereik hebt.', 'rood');
    } else {
      delete S.insp.inleveren_hervatten; await bewaarNu();
      toast('Inleveren lukt niet: ' + e.message + '. Alles blijft bewaard.', 'rood');
    }
  } finally {
    S.bezig = false; S.bezigTekst = ''; herteken();
  }
}

// ---------- instellingen ----------
async function toonInstellingen() {
  if (S.insp) await bewaarNu();
  S.insp = null;
  document.title = 'Instellingen — DD-app';
  const std = S.standaard?.bron;
  app.innerHTML = kop({ titel: 'Instellingen', terug: '#/vandaag' }) + `<main class="inhoud">
    <section class="groep">
      <h2>Weergave</h2>
      <div class="segment" role="radiogroup" aria-label="Thema">
        ${[['auto', 'Automatisch'], ['licht', 'Licht'], ['donker', 'Donker']].map(([k, n]) => `<button type="button" role="radio" aria-checked="${S.inst.thema === k}" class="seg ${S.inst.thema === k ? 'aan' : ''}" data-actie="thema" data-k="${k}">${n}</button>`).join('')}
      </div>
    </section>
    <section class="groep">
      <h2>Google Drive</h2>
      <dl class="info">
        <div class="info-rij"><dt>Bron</dt><dd>${bron.STAND === 'drive' ? 'Google Drive (DD-app)' : 'Testserver op de Mac'}</dd></div>
        ${bron.STAND === 'drive' ? `<div class="info-rij"><dt>Inlog</dt><dd>${bron.ingelogd() ? 'Ingelogd' : 'Niet ingelogd'}</dd></div>` : ''}
      </dl>
      ${bron.STAND === 'drive' ? (bron.ingelogd()
        ? '<button type="button" class="knop-tweede" data-actie="uitloggen">Uitloggen</button>'
        : '<button type="button" class="knop-hoofd" data-actie="login">Inloggen met Google</button>') : ''}
    </section>
    <section class="groep">
      <h2>Planning</h2>
      <div class="veld"><label for="v-datum">Dag</label><div class="veld-invoer"><input type="date" id="v-datum" value="${esc(S.datum)}"></div></div>
      <p class="hint">Standaard vandaag. Een andere dag kiezen is handig om vooruit te kijken.</p>
    </section>
    <section class="groep">
      <h2>Over</h2>
      <dl class="info">
        <div class="info-rij"><dt>App</dt><dd>versie ${APP_VERSIE}</dd></div>
        <div class="info-rij"><dt>Standaardteksten</dt><dd>${std ? `${std.rapporten} rapporten, ${std.van} t/m ${std.tot}` : '—'}</dd></div>
      </dl>
      <button type="button" class="knop-tweede gevaar" data-actie="wis">Alle lokale gegevens wissen</button>
      <p class="hint">Wist ingevulde inspecties en foto's op deze telefoon. Ingeleverde rapporten blijven op de Mac.</p>
    </section>
  </main>`;
}

// ---------- gebeurtenissen ----------
document.addEventListener('input', (e) => {
  const pad = e.target.dataset?.pad;
  if (pad && S.insp) {
    zetPad(S.insp, pad, e.target.value);
    e.target.closest('.veld')?.querySelectorAll('.chip').forEach((c) => c.classList.toggle('aan', c.dataset.waarde === e.target.value));
    bewaar();
    werkTellersBij();
  }
});
document.addEventListener('change', async (e) => {
  if (e.target.dataset?.etiket !== undefined) {
    const v = e.target.value;
    S.etiketten[Number(e.target.dataset.etiket)].laag = v === '' ? null : Number(v);
    await bewaarFotos();
  } else if (e.target.id === 'etiket-invoer') {
    for (const b of e.target.files) {
      try { const f = await verklein(b); S.etiketten.push({ ...f, laag: null, url: URL.createObjectURL(f.blob) }); } catch { toast(`Foto ${b.name} kan niet gelezen worden`, 'rood'); }
    }
    e.target.value = '';
    await bewaarFotos();
    herteken();
  } else if (e.target.id === 'par-foto-invoer') {
    const f = [...e.target.files]; e.target.value = '';
    if (f.length && S.sheet !== null) await parFotosGekozen(f);
  } else if (e.target.id === 'foto-invoer') {
    const f = e.target.files;
    await fotosGekozen(f, fotoStart ?? 0);
    e.target.value = '';
  } else if (e.target.id === 'v-datum' && e.target.value) {
    S.datum = e.target.value;
    S.inst.datum = S.datum === vandaagIso() ? null : S.datum;
    await db.schrijf('instellingen', 'inst', S.inst);
  }
});

document.addEventListener('click', async (e) => {
  const k = e.target.closest('[data-actie]');
  if (!k) return;
  const a = k.dataset.actie, i = Number(k.dataset.i);
  const ins = S.insp;
  switch (a) {
    case 'open': location.hash = `#/inspectie/${encodeURIComponent(k.dataset.id)}/project`; break;
    case 'kies': {
      zetPad(ins, k.dataset.pad, k.dataset.waarde);
      const v = k.closest('.veld');
      const inp = v.querySelector('[data-pad]'); inp.value = k.dataset.waarde;
      v.querySelectorAll('.chip').forEach((c) => c.classList.toggle('aan', c === k));
      bewaar(); break;
    }
    case 'hoofd': {
      const n = TABS.findIndex(([t]) => t === S.tab);
      if (n < TABS.length - 1) location.hash = `#/inspectie/${encodeURIComponent(ins.id)}/${TABS[n + 1][0]}`;
      else inleveren();
      break;
    }
    case 'laag-erbij': ins.dakopbouw.push({ laag: '', product: '' }); bewaar(); herteken();
      document.querySelector(`[data-pad="dakopbouw.${ins.dakopbouw.length - 1}.laag"]`)?.focus(); break;
    case 'laag-weg': ins.dakopbouw.splice(i, 1); bewaar(); herteken(); break;
    case 'laag-op': case 'laag-neer': {
      const j = a === 'laag-op' ? i - 1 : i + 1;
      [ins.dakopbouw[i], ins.dakopbouw[j]] = [ins.dakopbouw[j], ins.dakopbouw[i]]; bewaar(); herteken(); break;
    }
    case 'grond-erbij': ins.grondslag.push(''); bewaar(); herteken();
      document.querySelector(`[data-pad="grondslag.${ins.grondslag.length - 1}"]`)?.focus(); break;
    case 'grond-weg': ins.grondslag.splice(i, 1); bewaar(); herteken(); break;
    case 'rij': case 'verder-rij': toonSheet(i); break;
    case 'sheet-dicht': sluitSheet(); break;
    case 'par-foto-kies': document.getElementById('par-foto-invoer')?.click(); break;
    case 'par-foto-weg': {
      const par = ins.toetsing[S.sheet].paragraaf, l = S.parFotos[par] || [];
      const [weg] = l.splice(Number(k.dataset.n), 1); if (weg) URL.revokeObjectURL(weg.url);
      if (!l.length) delete S.parFotos[par];
      await bewaarFotos(); toonSheet(S.sheet); break;
    }
    case 'sheet-bevestig': ins.toetsing[S.sheet].nagelopen = true; ins.gewijzigd = Date.now(); bewaarNu(); sluitSheet(); break;
    case 'keuze': kiesKeuze(k.dataset.k); break;
    case 'zin': {
      const r = ins.toetsing[S.sheet], s = stdPar(r.paragraaf);
      const nc = r.keuze.startsWith('NC');
      const zinnen = (r.keuze === 'NVT' ? s.keuzezinnen_nvt : nc ? s.keuzezinnen_nc : s.keuzezinnen_plus) || [];
      r.bevinding = zinnen[Number(k.dataset.n)] || r.bevinding;
      document.getElementById('v-bev').value = r.bevinding;
      bewaar(); break;
    }
    case 'foto-kies': fotoStart = Number.isNaN(i) ? 0 : i; document.getElementById('foto-invoer').click(); break;
    case 'etiket-kies': document.getElementById('etiket-invoer').click(); break;
    case 'etiket-weg': URL.revokeObjectURL(S.etiketten[i].url); S.etiketten.splice(i, 1); await bewaarFotos(); herteken(); break;
    case 'foto-weg': URL.revokeObjectURL(S.fotos[i].url); S.fotos[i] = null; await bewaarFotos(); herteken(); break;
    case 'foto-op': wisselFotos(i, i - 1); break;
    case 'foto-neer': wisselFotos(i, i + 1); break;
    case 'thema':
      S.inst.thema = k.dataset.k; zetThema(); await db.schrijf('instellingen', 'inst', S.inst); toonInstellingen(); break;
    case 'login':
      try { await bewaarNu(); bron.login(); } catch (e) { toast('Inloggen lukt niet: ' + e.message, 'rood'); }
      break;
    case 'uitloggen': bron.uitloggen(); toast('Uitgelogd'); toonInstellingen(); break;
    case 'wis':
      if (confirm('Alle ingevulde inspecties en foto\'s op deze telefoon wissen?')) { await db.wisAlles(); toast('Gewist'); }
      break;
    default: break;
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.sheet !== null) sluitSheet(); });

// ---------- start ----------
async function start() {
  S.inst = { thema: 'auto', ...((await db.lees('instellingen', 'inst')) || {}) };
  zetThema();
  S.datum = S.inst.datum || vandaagIso();
  try {
    S.standaard = await bron.laadStandaard();
    await db.schrijf('instellingen', 'standaard', S.standaard);
  } catch { S.standaard = await db.lees('instellingen', 'standaard'); }
  const inlog = bron.verwerkInlogTerugkeer();
  if (inlog?.ok) setTimeout(() => toast('Ingelogd bij Google ✓', 'groen'), 300);
  else if (inlog?.fout) setTimeout(() => toast('Inloggen lukt niet: ' + inlog.fout, 'rood'), 300);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  route();
}
start();
