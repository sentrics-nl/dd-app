// Waar de app zijn gegevens haalt en heen brengt.
// Twee standen:
//  - 'lokaal': testserver (scripts/dev_server.mjs) — voor de geautomatiseerde tests.
//  - 'drive' : Google Drive van admin@sentrics.nl (map DD-app/) — op github.io, of lokaal met ?drive=1.
import { naarBase64 } from './fotos.js';
import { CLIENT_ID, SCOPE, DRIVE_MAP, ACCOUNT } from './config.js';

const q = new URLSearchParams(location.search);
if (q.has('drive')) localStorage.setItem('dd-stand', q.get('drive') === '0' ? 'lokaal' : 'drive');
export const STAND = localStorage.getItem('dd-stand') || (location.hostname.endsWith('github.io') ? 'drive' : 'lokaal');

export class InlogNodig extends Error { constructor() { super('Inloggen bij Google nodig'); this.name = 'InlogNodig'; } }

// ---------- lokaal ----------
async function json(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}
export const laadStandaard = () => json('standaard.json');

// ---------- Google-inlog (OAuth via doorsturen, alleen een access token; geen secret) ----------
// Geen pop-up: in een geïnstalleerde app op Android en in sommige browsers worden pop-ups geblokkeerd.
// De app gaat naar Google en komt terug op dezelfde pagina met #access_token=... (redirect-URI moet in Google Cloud staan).
const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
function bewaardToken() {
  try {
    const t = JSON.parse(localStorage.getItem('dd-token') || 'null');
    return t && t.verloopt > Date.now() + 60_000 ? t.token : null;
  } catch { return null; }
}
export const ingelogd = () => STAND === 'lokaal' || !!bewaardToken();
export const klaarVoorInlog = () => !!CLIENT_ID;
export const terugAdres = () => location.origin + location.pathname.replace(/index\.html$/, '');

export function login() {
  if (!CLIENT_ID) throw new Error('Client-ID ontbreekt in config.js');
  const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  sessionStorage.setItem('dd-inlog', JSON.stringify({ state, terug: location.hash || '#/vandaag' }));
  const p = new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: terugAdres(), response_type: 'token', scope: SCOPE,
    include_granted_scopes: 'true', login_hint: ACCOUNT, state,
  });
  if (!localStorage.getItem('dd-ooit-ingelogd')) p.set('prompt', 'consent');
  location.assign(`${AUTH}?${p}`);
}

// Bij het starten van de app: komt de pagina net terug van Google? Dan token bewaren en de oude route herstellen.
// Geeft {ok:true} of {fout:'...'} terug, of null als er niets te verwerken was.
export function verwerkInlogTerugkeer() {
  const h = location.hash.slice(1);
  if (!/(^|&)(access_token|error)=/.test(h)) return null;
  const p = new URLSearchParams(h);
  let bewaard = {};
  try { bewaard = JSON.parse(sessionStorage.getItem('dd-inlog') || '{}'); } catch { /* leeg */ }
  sessionStorage.removeItem('dd-inlog');
  history.replaceState(null, '', location.pathname + location.search + (bewaard.terug || '#/vandaag'));
  if (p.get('error')) return { fout: p.get('error') === 'access_denied' ? 'geen toestemming gegeven' : p.get('error') };
  if (!bewaard.state || p.get('state') !== bewaard.state) return { fout: 'inlog niet herkend (state), probeer opnieuw' };
  if (!String(p.get('scope') || '').includes('auth/drive')) return { fout: 'geen toestemming voor Google Drive' };
  localStorage.setItem('dd-token', JSON.stringify({ token: p.get('access_token'), verloopt: Date.now() + (Number(p.get('expires_in')) || 3600) * 1000 }));
  localStorage.setItem('dd-ooit-ingelogd', '1');
  return { ok: true };
}

export function uitloggen() {
  const t = bewaardToken();
  localStorage.removeItem('dd-token');
  if (t) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(t), { method: 'POST' }).catch(() => {});
}

// ---------- Drive ----------
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const MAP = 'application/vnd.google-apps.folder';

// Eén verzoek met tijdslimiet. Een iPhone zet de pagina stil als je even een andere app opent;
// zonder limiet wacht de app daarna eindeloos. Netwerkfouten en 5xx/429: tot 3 pogingen.
const pauze = (ms) => new Promise((r) => setTimeout(r, ms));
// verbinding weg of geen antwoord: de app mag het later vanzelf opnieuw proberen
export class NetwerkFout extends Error {}
async function haal(url, opties, limietMs) {
  for (let poging = 1; ; poging++) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), limietMs);
    try {
      const r = await fetch(url, { ...opties, signal: ac.signal });
      if ((r.status >= 500 || r.status === 429) && poging < 3) { await pauze(1500 * poging); continue; }
      return r;
    } catch (e) {
      if (poging >= 3) throw new NetwerkFout(ac.signal.aborted ? 'geen antwoord van Google Drive (verbinding of app op de achtergrond)' : 'geen verbinding');
      await pauze(1500 * poging);
    } finally { clearTimeout(t); }
  }
}

async function drive(pad, opties = {}, basis = API) {
  const token = bewaardToken();
  if (!token) throw new InlogNodig();
  const r = await haal(basis + pad, { ...opties, headers: { Authorization: `Bearer ${token}`, ...(opties.headers || {}) } }, basis === UPLOAD ? 90000 : 30000);
  if (r.status === 401) { localStorage.removeItem('dd-token'); throw new InlogNodig(); }
  if (!r.ok) {
    let t = await r.text().catch(() => '');
    try { t = JSON.parse(t)?.error?.message || t; } catch { /* tekst houden */ }
    throw new Error(`Drive ${r.status}${t ? ': ' + String(t).slice(0, 160) : ''}`);
  }
  return r;
}
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function zoek(naam, ouder, isMap) {
  const qq = `name='${esc(naam)}' and '${ouder}' in parents and trashed=false` + (isMap === undefined ? '' : isMap ? ` and mimeType='${MAP}'` : ` and mimeType!='${MAP}'`);
  const r = await drive(`/files?q=${encodeURIComponent(qq)}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=10&spaces=drive`);
  return (await r.json()).files || [];
}

const mapCache = new Map();
// pad als lijst mapnamen onder DD-app/, bv. ['brievenbus', 'DD-000-0-B26-1']
async function mapId(delen, maken = false) {
  let ouder = 'root';
  const volledig = [DRIVE_MAP, ...delen];
  for (let i = 0; i < volledig.length; i++) {
    const sleutel = volledig.slice(0, i + 1).join('/');
    if (mapCache.has(sleutel)) { ouder = mapCache.get(sleutel); continue; }
    const gevonden = (await zoek(volledig[i], ouder, true))[0];
    if (gevonden) ouder = gevonden.id;
    else if (maken) {
      const r = await drive('/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: volledig[i], mimeType: MAP, parents: [ouder] }) });
      ouder = (await r.json()).id;
    } else return null;
    mapCache.set(sleutel, ouder);
  }
  return ouder;
}

async function leesJson(delen, bestand) {
  const map = await mapId(delen);
  if (!map) return null;
  const f = (await zoek(bestand, map, false))[0];
  if (!f) return null;
  return (await drive(`/files/${f.id}?alt=media`)).json();
}

async function schrijfBestand(map, naam, blob, bestaand) {
  const meta = bestaand ? { name: naam } : { name: naam, parents: [map] };
  const grens = 'ddapp' + Math.random().toString(36).slice(2);
  const body = new Blob([
    `--${grens}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${grens}\r\nContent-Type: ${blob.type || 'application/octet-stream'}\r\n\r\n`, blob, `\r\n--${grens}--`,
  ]);
  const pad = bestaand ? `/files/${bestaand}?uploadType=multipart&fields=id` : '/files?uploadType=multipart&fields=id';
  await drive(pad, { method: bestaand ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${grens}` }, body }, UPLOAD);
}

// ---------- wat de app gebruikt ----------
export async function laadStops(datum) {
  if (STAND === 'lokaal') return json(`data/stops/${datum}.json`);
  return leesJson(['stops'], `${datum}.json`);
}

export async function laadVorig(klantcode) {
  if (STAND === 'lokaal') return json(`data/vorige/${klantcode}.json`);
  return leesJson(['archief', klantcode], 'vorig.json');
}

// bestanden: [{naam, blob}] — invoer.json + foto_1..4.jpeg + etiket_n.jpeg
// invoer.json gaat als laatste: de Mac verwerkt een map pas als die er is en alle foto's erbij staan.
export async function leverIn(rapportnaam, bestanden, voortgang = () => {}) {
  if (STAND === 'lokaal') {
    const lijst = [];
    for (const b of bestanden) lijst.push({ naam: b.naam, base64: await naarBase64(b.blob) });
    const r = await fetch('api/brievenbus', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rapportnaam, bestanden: lijst }),
    });
    const uit = await r.json().catch(() => ({ ok: false, fout: `status ${r.status}` }));
    if (!r.ok || !uit.ok) throw new Error(uit.fout || `status ${r.status}`);
    return uit;
  }
  const map = await mapId(['brievenbus', rapportnaam], true);
  const r = await drive(`/files?q=${encodeURIComponent(`'${map}' in parents and trashed=false`)}&fields=files(id,name,size)&pageSize=100`);
  const lijst = (await r.json()).files || [];
  const bestaand = new Map(lijst.map((f) => [f.name, f.id]));
  const grootte = new Map(lijst.map((f) => [f.name, Number(f.size)]));
  // eerst een oude invoer.json weghalen, zodat de Mac geen half vervangen map oppakt
  if (bestaand.has('invoer.json')) {
    await drive(`/files/${bestaand.get('invoer.json')}`, { method: 'DELETE' });
    bestaand.delete('invoer.json');
  }
  const volgorde = [...bestanden.filter((b) => b.naam !== 'invoer.json'), ...bestanden.filter((b) => b.naam === 'invoer.json')];
  for (const [n, b] of volgorde.entries()) {
    voortgang(n + 1, volgorde.length, b.naam);
    // foto die al (even groot) op Drive staat, bv. na een onderbroken poging: niet opnieuw sturen
    if (b.naam !== 'invoer.json' && bestaand.has(b.naam) && grootte.get(b.naam) === b.blob.size) continue;
    await schrijfBestand(map, b.naam, b.blob, bestaand.get(b.naam));
  }
  const nieuw = new Set(bestanden.map((b) => b.naam));
  for (const [naam, id] of bestaand) if (!nieuw.has(naam)) await drive(`/files/${id}`, { method: 'DELETE' });
  // na een herhaalpoging kan een bestand dubbel staan: per naam alleen de nieuwste houden
  const r2 = await drive(`/files?q=${encodeURIComponent(`'${map}' in parents and trashed=false`)}&fields=files(id,name)&orderBy=modifiedTime%20desc&pageSize=100`);
  const gezien = new Set();
  for (const f of (await r2.json()).files || []) {
    if (gezien.has(f.name)) await drive(`/files/${f.id}`, { method: 'DELETE' }); else gezien.add(f.name);
  }
  return { ok: true, map: `DD-app/brievenbus/${rapportnaam}` };
}
