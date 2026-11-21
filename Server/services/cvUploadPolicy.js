const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_TEXT_CHARS = 32000, MAX_TEXT_BYTES = 65536;
const MIME = { pdf: ['application/pdf'], docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/zip'], txt: ['text/plain'] };
function uploadError(code, message, status = 422) { return Object.assign(new Error(message), { uploadError: true, code, status }); }
function identify(filename, mime, buffer) {
  if (typeof filename !== 'string' || filename.length > 180 || /[\x00-\x1f\x7f]/.test(filename)) throw uploadError('CV_FILE_TYPE', 'Choose a PDF, DOCX or UTF-8 TXT file.');
  const extension = filename.split('.').pop().toLowerCase();
  if (!Object.hasOwn(MIME, extension) || (mime && mime !== 'application/octet-stream' && !MIME[extension].includes(mime))) throw uploadError('CV_FILE_TYPE', 'The file extension and declared type must match PDF, DOCX or TXT.');
  if (!buffer.length) throw uploadError('CV_EMPTY_FILE', 'This file is empty. Choose a CV with readable text.');
  if (buffer.length > MAX_FILE_BYTES) throw uploadError('CV_FILE_TOO_LARGE', 'Choose a CV no larger than 5 MB.', 413);
  const pdf = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const zip = buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4]));
  const ole = buffer.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]));
  if (extension === 'docx' && ole) throw uploadError('CV_ENCRYPTED', 'Encrypted or legacy Word documents are unsupported. Export an unencrypted DOCX or TXT copy.');
  if ((extension === 'pdf' && !pdf) || (extension === 'docx' && !zip) || (extension === 'txt' && (pdf || zip || ole || buffer.subarray(0, 2).toString() === 'MZ'))) throw uploadError('CV_FILE_CONTENT', 'The file content does not match its extension. Export a new PDF, DOCX or TXT copy.');
  return extension;
}
function normalizeDocumentText(text) {
  return text.normalize('NFC')
    .replace(/\r\n?|[\u0085\u2028\u2029]/g, '\n')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u00ad\ufeff]/g, '')
    .replace(/[ \t\u00a0\u2000-\u200a\u202f]+/g, ' ')
    .replace(/ *\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}
function normalizeText(text) {
  const cleaned = normalizeDocumentText(text);
  if (!cleaned) throw uploadError('CV_NO_TEXT', 'No readable text was found. Use a text-based document or paste your CV manually.');
  if (cleaned.length > MAX_TEXT_CHARS || Buffer.byteLength(cleaned, 'utf8') > MAX_TEXT_BYTES) throw uploadError('CV_TEXT_TOO_LONG', 'The extracted text exceeds 32,000 characters or 64 KiB. Export a shorter CV; content has not been silently truncated.');
  return cleaned;
}
module.exports = { MAX_FILE_BYTES, MAX_TEXT_CHARS, MAX_TEXT_BYTES, identify, normalizeDocumentText, normalizeText, uploadError };
