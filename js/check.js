// Snelle check in de app (SPEC §7) — deelverzameling van dd_poort.py.
// Regelcodes en teksten uit DD-regels-v1.md (R00b, R01, R03, R04, R07, R09, R11, R12, R13, R14, R15).
// rood = inleveren geblokkeerd; oranje = wel inleveren.
// Pure functies: draait in de browser én in node (tests/check.test.mjs).

export const PARAGRAFEN = ['ALG', '2.1', '2.2', '2.3', '3.1', '3.2', '3.3', '3.4', '4.1', '4.2', '5.1', '5.2', '5.3', '5.4',
  '6.1', '6.2', '6.3', '6.4', '6.5', '6.6', '7.1', '8.1', '8.2'];

const ENG = /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/;

export function conclusiezin(klant, aantalNc) {
  return aantalNc
    ? `${klant} voldoet aan de eisen gesteld in de norm(en) met uitzondering van de vermelde non-conformiteiten.`
    : `${klant} voldoet aan de eisen gesteld in de norm(en).`;
}

function leeg(v) { return v === undefined || v === null || String(v).trim() === ''; }

// Alle vrije teksten met hun plek (voor R03/R04/R07/R01)
function teksten(insp) {
  const uit = [];
  for (const [k, v] of Object.entries(insp.project || {})) uit.push({ tab: 'project', veld: k, tekst: v });
  for (const [k, v] of Object.entries(insp.dak || {})) uit.push({ tab: 'dak', veld: k, tekst: v });
  (insp.dakopbouw || []).forEach((l, i) => { uit.push({ tab: 'opbouw', veld: `laag ${i + 1}`, tekst: l.product }); });
  (insp.grondslag || []).forEach((g, i) => uit.push({ tab: 'opbouw', veld: `grondslag ${i + 1}`, tekst: g }));
  for (const r of insp.toetsing || []) {
    uit.push({ tab: 'toetsing', veld: r.paragraaf, tekst: r.bevinding });
    if (r.nc_omschrijving) uit.push({ tab: 'toetsing', veld: r.paragraaf, tekst: r.nc_omschrijving });
  }
  return uit.filter((t) => typeof t.tekst === 'string' && t.tekst !== '');
}

/**
 * insp = { stop, project, dak, dakopbouw[], grondslag[], toetsing[{paragraaf, keuzes[] | keuze, bevinding, nc_omschrijving}], fotos[] }
 * Geeft [{code, ernst: 'rood'|'oranje', tab, tekst}]
 */
export function snelleCheck(insp) {
  const uit = [];
  const rood = (code, tab, tekst) => uit.push({ code, ernst: 'rood', tab, tekst });
  const oranje = (code, tab, tekst) => uit.push({ code, ernst: 'oranje', tab, tekst });
  const st = insp.stop || {};

  // R00b voorblad (wat de app kan weten) + trackingcode
  const voorblad = [['Opdrachtgever', st.klantnaam], ['Datum onderzoek', st.datum], ['Projectnummer', st.projectnummer || insp.vorig_projectnummer]];
  const leegVb = voorblad.filter(([, v]) => leeg(v)).map(([n]) => n);
  if (leegVb.length) rood('R00b', 'project', 'voorblad leeg: ' + leegVb.join(', '));
  if (leeg(st.audit_id)) rood('R00b', 'project', 'trackingcode onbekend: audit-id ontbreekt in de stop');

  // verplichte velden project / dak (R15 + nooit verzinnen)
  const proj = [['soort_project', 'Soort project'], ['aard_project', 'Aard project'], ['voorman', 'Voorman'],
    ['uitvoerder', 'Uitvoerder'], ['onderaannemer', 'Onderaannemer']];
  const leegP = proj.filter(([k]) => leeg((insp.project || {})[k])).map(([, n]) => n);
  if (leegP.length) rood('R15', 'project', 'ontbreekt: ' + leegP.join(', '));
  const dak = [['dakvlak', 'Dakvlak'], ['dakvorm', 'Dakvorm'], ['oppervlak_m2', 'Dakoppervlak'], ['hoogte_m', 'Hoogte dak'], ['gereed_pct', '% gereed']];
  const leegD = dak.filter(([k]) => leeg((insp.dak || {})[k])).map(([, n]) => n);
  if (leegD.length) rood('R15', 'dak', 'ontbreekt: ' + leegD.join(', '));
  if (leeg(st.adres) || leeg(st.plaats)) rood('R15', 'project', 'ontbreekt: projectlocatie');
  const lagen = (insp.dakopbouw || []).filter((l) => !leeg(l.laag) || !leeg(l.product));
  if (!lagen.length) rood('R15', 'opbouw', 'ontbreekt: dakopbouw');
  lagen.forEach((l, i) => { if (leeg(l.laag) || leeg(l.product)) rood('R15', 'opbouw', `dakopbouw laag ${i + 1}: laag of product leeg`); });
  // volgorde: in elk echt rapport staat de toplaag (BF) bovenaan
  const bf = lagen.findIndex((l) => /^BF/i.test(String(l.laag).trim()));
  if (bf > 0) oranje('R15', 'opbouw', `dakopbouw staat omgekeerd? Toplaag BF is laag ${bf + 1}; in het rapport hoort BF bovenaan (van boven naar beneden)`);

  // R09 foto's: precies 4
  const n = (insp.fotos || []).filter(Boolean).length;
  if (n !== 4) rood('R09', 'fotos', `${n} van 4 foto's gekozen`);

  // R11 toetsing: per paragraaf precies één keuze
  const perPar = new Map((insp.toetsing || []).map((r) => [r.paragraaf, r]));
  const zonder = [], dubbel = [];
  for (const p of PARAGRAFEN) {
    const r = perPar.get(p);
    const keuzes = r ? (Array.isArray(r.keuzes) ? r.keuzes : (r.keuze ? [r.keuze] : [])) : [];
    if (keuzes.length === 0) zonder.push(p);
    if (keuzes.length > 1) dubbel.push(p);
  }
  if (dubbel.length) rood('R11', 'toetsing', 'meer dan één kruisje in rij(en): ' + dubbel.join(', '));
  if (zonder.length) rood('R11', 'toetsing', 'rij(en) zonder kruisje: ' + zonder.join(', '));
  // nog niet bevestigd (groen vinkje): alleen een geheugensteun, blokkeert niet
  const open = PARAGRAFEN.filter((p) => !perPar.get(p)?.nagelopen);
  if (open.length) oranje('R11', 'toetsing', `${open.length === 1 ? '1 paragraaf' : open.length + ' paragrafen'} nog niet nagelopen: §${open.join(', §')}`);

  // NC zonder omschrijving; R13 aantal NC toetsing = NC-sectie
  const ncRijen = (insp.toetsing || []).filter((r) => ['NC1', 'NC2'].includes(r.keuze));
  const zonderOms = ncRijen.filter((r) => leeg(r.nc_omschrijving)).map((r) => r.paragraaf);
  if (zonderOms.length) rood('R13', 'toetsing', 'NC zonder omschrijving: ' + zonderOms.join(', '));
  const ncSectie = insp.nc || ncRijen.map((r) => ({ type: r.keuze, paragraaf: r.paragraaf }));
  const telT = ['NC1', 'NC2'].map((t) => ncRijen.filter((r) => r.keuze === t).length);
  const telN = ['NC1', 'NC2'].map((t) => ncSectie.filter((x) => x.type === t).length);
  if (telT[0] !== telN[0] || telT[1] !== telN[1]) {
    rood('R13', 'toetsing', `NC in toetsingstabel (NC1 ${telT[0]}, NC2 ${telT[1]}) ≠ NC-tabel (NC1 ${telN[0]}, NC2 ${telN[1]})`);
  }

  // R14 conclusie past bij NC's
  if (insp.conclusie !== undefined) {
    const heeftNc = telT[0] + telT[1] > 0;
    const c = insp.conclusie || '';
    if (heeftNc && !c.includes('met uitzondering')) rood('R14', 'inleveren', 'er zijn NC\'s, maar de conclusie mist "met uitzondering van de vermelde non-conformiteiten"');
    if (!heeftNc && c.includes('met uitzondering')) rood('R14', 'inleveren', 'geen NC\'s, maar de conclusie noemt "met uitzondering"');
  }

  // R03 / R04 / R07 / R01 in alle vrije tekst
  for (const t of teksten(insp)) {
    const s = t.tekst;
    const keuze = s.match(/<[^<>\n]{1,40}>/);
    if (keuze) rood('R03', t.tab, `niet-gekozen keuzeoptie in ${t.veld}: ${keuze[0]}`);
    else if ((t.tab === 'project' || t.tab === 'dak') && /\b(ja|nee|renovatie|nieuwbouw|plat|hellend)\s*\/\s*\w/i.test(s)) {
      rood('R03', t.tab, `keuze niet gemaakt in ${t.veld}: ${s}`);
    } else if (/\bja\s*\/\s*nee\b/i.test(s)) rood('R03', t.tab, `niet-gekozen keuzeoptie in ${t.veld}: ja / nee`);
    const blok = s.match(/\[[^\[\]\n]{1,60}\]/);
    if (blok) rood('R04', t.tab, `invulveld niet ingevuld in ${t.veld}: ${blok[0]}`);
    const xx = s.match(/\b[xX]{3,}\b|\?\?+|\bdd-mm-jaar\b/);
    if (xx || s.trim() === '?') rood('R07', t.tab, `plaatshouder in ${t.veld}: ${xx ? xx[0] : '?'}`);
    if (ENG.test(s) && /\d/.test(s)) oranje('R01', t.tab, `Engelse maandnaam in ${t.veld} (wordt later gecorrigeerd)`);
  }

  // R12 beoordeeld zonder bevindingstekst (oranje)
  const leegBev = (insp.toetsing || []).filter((r) => ['+', 'NC1', 'NC2'].includes(r.keuze) && leeg(r.bevinding)).map((r) => r.paragraaf);
  if (leegBev.length) oranje('R12', 'toetsing', 'beoordeeld zonder bevindingstekst: ' + leegBev.join(', '));

  return uit;
}

export function magInleveren(meldingen) {
  return !meldingen.some((m) => m.ernst === 'rood');
}
