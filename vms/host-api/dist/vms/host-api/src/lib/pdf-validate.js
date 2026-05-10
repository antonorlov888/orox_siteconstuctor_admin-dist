"use strict";
// PDF-only enforcement: magic-byte + content-type.
// %PDF- is the canonical file header for all PDF versions.
Object.defineProperty(exports, "__esModule", { value: true });
exports.PDF_MAGIC = void 0;
exports.hasPdfMagic = hasPdfMagic;
exports.isPdfContentType = isPdfContentType;
exports.PDF_MAGIC = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d]); // "%PDF-"
function hasPdfMagic(buf) {
    if (buf.length < exports.PDF_MAGIC.length)
        return false;
    for (let i = 0; i < exports.PDF_MAGIC.length; i++) {
        if (buf[i] !== exports.PDF_MAGIC[i])
            return false;
    }
    return true;
}
function isPdfContentType(contentType) {
    if (!contentType)
        return false;
    // Strip boundary/params and lowercase.
    const main = contentType.split(';')[0].trim().toLowerCase();
    return main === 'application/pdf';
}
//# sourceMappingURL=pdf-validate.js.map