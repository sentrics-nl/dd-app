// Foto's verkleinen in de telefoon: langste zijde max 1600 px, JPEG 80 %.
export const MAX = 1600;

export async function verklein(bestand) {
  const bmp = await createImageBitmap(bestand, { imageOrientation: 'from-image' });
  const f = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * f), h = Math.round(bmp.height * f);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8));
  return { blob, breedte: w, hoogte: h, naam: bestand.name || 'foto.jpeg' };
}

export function naarBase64(blob) {
  return new Promise((ok, fout) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1]);
    r.onerror = () => fout(r.error);
    r.readAsDataURL(blob);
  });
}
