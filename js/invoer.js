// Bouwt invoer.json (maak/invoer.schema.json, versie 1.0) uit een inspectie in de app.

const schoon = (v) => (v === undefined || v === null ? '' : String(v).trim());

// "500" -> 500 (dd_maak maakt er "± 500 m2" van); "± 500 m2" blijft tekst.
function getal(v) {
  const s = schoon(v);
  if (/^\d+([.,]\d+)?$/.test(s)) return Number(s.replace(',', '.'));
  return s;
}

// bestandsnaam van een foto bij een bevinding: par_3.2_1.jpeg, par_ALG_2.jpeg
export const parFotoNaam = (par, n) => `par_${par}_${n}.jpeg`;

export function maakInvoer(insp, appVersie, etiketten = [], parFotos = {}) {
  const st = insp.stop;
  const stop = {
    rapportnummer: st.rapportnummer, dd_nummer: st.dd_nummer, datum: st.datum,
    klant: schoon(st.klantnaam), project_adres: schoon(st.adres), project_plaats: schoon(st.plaats),
  };
  const opt = {
    bestandsnaam_klant: st.bestandsnaam_klant, contactpersoon: st.contactpersoon,
    projectnummer: st.projectnummer || insp.vorig_projectnummer, audit_id: st.audit_id,
  };
  for (const [k, v] of Object.entries(opt)) if (schoon(v)) stop[k] = schoon(v);
  const adres = (st.klant_adres || []).map(schoon).filter(Boolean);
  if (adres.length) stop.klant_adres = adres.slice(0, 2);

  const project = {};
  for (const k of ['soort_project', 'aard_project', 'voorman', 'uitvoerder', 'onderaannemer']) project[k] = schoon(insp.project[k]);
  const dak = {
    dakvlak: schoon(insp.dak.dakvlak), dakvorm: schoon(insp.dak.dakvorm),
    oppervlak_m2: getal(insp.dak.oppervlak_m2), hoogte_m: getal(insp.dak.hoogte_m), gereed_pct: getal(insp.dak.gereed_pct),
  };
  const dakopbouw = insp.dakopbouw.map((l) => ({ laag: schoon(l.laag), product: schoon(l.product) })).filter((l) => l.laag || l.product);
  const grondslag = insp.grondslag.map(schoon).filter(Boolean);
  const toetsing = insp.toetsing.map((r) => {
    const t = { paragraaf: r.paragraaf, keuze: r.keuze, bevinding: (r.bevinding || '').replace(/\s+$/, '') };
    const n = (parFotos[r.paragraaf] || []).length;
    if (n) t.fotos = Array.from({ length: n }, (_, j) => parFotoNaam(r.paragraaf, j + 1));
    return t;
  });
  const nc = insp.toetsing.filter((r) => r.keuze === 'NC1' || r.keuze === 'NC2')
    .map((r) => ({ type: r.keuze, paragraaf: r.paragraaf, omschrijving: schoon(r.nc_omschrijving) }));
  const fotos = [1, 2, 3, 4].map((i) => ({ bestand: `foto_${i}.jpeg`, volgorde: i }));
  const uit = { versie: '1.0', app_versie: appVersie, stop, project, dak, dakopbouw, grondslag, toetsing, nc, fotos };
  if (etiketten.length) {
    uit.etiketfotos = etiketten.map((e, i) => (Number.isInteger(e.laag) ? { bestand: `etiket_${i + 1}.jpeg`, laag: e.laag } : { bestand: `etiket_${i + 1}.jpeg` }));
  }
  return uit;
}

// Alle bestanden voor de brievenbus
export function pakket(insp, fotos, appVersie, etiketten = [], parFotos = {}) {
  const invoer = maakInvoer(insp, appVersie, etiketten, parFotos);
  const blob = new Blob([JSON.stringify(invoer, null, 1)], { type: 'application/json' });
  return [{ naam: 'invoer.json', blob }, ...fotos.map((f, i) => ({ naam: `foto_${i + 1}.jpeg`, blob: f.blob })),
    ...etiketten.map((e, i) => ({ naam: `etiket_${i + 1}.jpeg`, blob: e.blob })),
    ...Object.entries(parFotos).flatMap(([p, l]) => l.map((f, j) => ({ naam: parFotoNaam(p, j + 1), blob: f.blob })))];
}
