// PDF-only enforcement: magic-byte + content-type.
// %PDF- is the canonical file header for all PDF versions.

export const PDF_MAGIC = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d]); // "%PDF-"

export function hasPdfMagic(buf: Buffer): boolean {
  if (buf.length < PDF_MAGIC.length) return false;
  for (let i = 0; i < PDF_MAGIC.length; i++) {
    if (buf[i] !== PDF_MAGIC[i]) return false;
  }
  return true;
}

export function isPdfContentType(contentType: string | undefined): boolean {
  if (!contentType) return false;
  // Strip boundary/params and lowercase.
  const main = contentType.split(';')[0].trim().toLowerCase();
  return main === 'application/pdf';
}
