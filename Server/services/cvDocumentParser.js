const { uploadError, normalizeText, MAX_TEXT_CHARS } = require('./cvUploadPolicy');
const { TextDecoder } = require('node:util');
const { crc32 } = require('node:zlib');
function decode(buffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  catch { throw uploadError('CV_ENCODING', 'Use a UTF-8 text document. Export a new TXT or DOCX copy.'); }
}
function parseXml(buffer, handlers = {}) {
  const source = decode(buffer);
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw uploadError('CV_UNSAFE_DOCUMENT', 'Documents with XML entity or document-type declarations are not supported. Export a new DOCX copy.');
  const { SaxesParser } = require('saxes');
  const parser = new SaxesParser({ xmlns: true });
  let depth = 0;
  parser.on('opentag', tag => { if (++depth > 100) throw uploadError('CV_DOCUMENT_COMPLEX', 'This document is too complex to extract safely. Export a simpler CV.'); handlers.open?.(tag); });
  parser.on('closetag', tag => { handlers.close?.(tag); depth--; });
  parser.on('text', value => handlers.text?.(value));
  parser.on('cdata', value => handlers.text?.(value));
  parser.on('error', () => { throw uploadError('CV_MALFORMED', 'This document contains malformed XML. Export a new DOCX copy.'); });
  parser.write(source).close();
}
function readDocx(buffer) {
  return new Promise((resolve, reject) => {
    require('yauzl').fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true }, (error, zip) => {
      if (error) return reject(uploadError('CV_MALFORMED', 'This DOCX archive is malformed. Export a new copy.'));
      const parts = new Map(), names = new Set(); let expanded = 0, stopped = false;
      const fail = error => { if (stopped) return; stopped = true; zip.close(); reject(error?.uploadError ? error : uploadError('CV_MALFORMED', 'This DOCX archive could not be read safely. Export a new copy.')); };
      zip.on('error', fail);
      zip.on('entry', entry => {
        try {
          const name = entry.fileName;
          if (names.has(name) || names.size >= 200 || name.length > 240 || name.split('/').includes('..') || name.startsWith('/')) throw uploadError('CV_DOCUMENT_COMPLEX', 'The DOCX archive structure is unsupported. Export a new copy.');
          names.add(name); expanded += entry.uncompressedSize;
          if (entry.generalPurposeBitFlag & 1) throw uploadError('CV_ENCRYPTED', 'Encrypted DOCX archives cannot be extracted. Export an unencrypted copy.');
          if (expanded > 20 * 1024 * 1024 || entry.uncompressedSize > 10 * 1024 * 1024 || (entry.uncompressedSize > 1024 * 1024 && entry.uncompressedSize / Math.max(1, entry.compressedSize) > 200)) throw uploadError('CV_DOCUMENT_COMPLEX', 'This DOCX expands beyond safe extraction limits. Export a smaller CV.');
          if (/vbaProject|word\/(activeX|embeddings)\/|\.(exe|dll|js|vbs|ps1)$/i.test(name)) throw uploadError('CV_UNSAFE_DOCUMENT', 'Macros, embedded objects and executable document content are not supported. Export a plain DOCX, PDF or TXT copy.');
          const needed = ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/settings.xml'].includes(name) || /^word\/(header|footer)\d+\.xml$/.test(name);
          if (!needed) { zip.readEntry(); return; }
          if (entry.uncompressedSize > 2 * 1024 * 1024) throw uploadError('CV_DOCUMENT_COMPLEX', 'A document text part exceeds safe extraction limits. Export a shorter CV.');
          zip.openReadStream(entry, (error, stream) => {
            if (error) return fail(error);
            const chunks = []; let size = 0;
            stream.on('data', chunk => { size += chunk.length; if (size > 2 * 1024 * 1024) { stream.destroy(); fail(uploadError('CV_DOCUMENT_COMPLEX', 'The DOCX text exceeds safe extraction limits.')); } else chunks.push(chunk); });
            stream.on('error', fail);
            stream.on('end', () => { if (stopped) return; const data = Buffer.concat(chunks); if (size !== entry.uncompressedSize || crc32(data) !== entry.crc32) return fail(uploadError('CV_MALFORMED', 'This DOCX contains a damaged text part. Export a new copy.')); parts.set(name, data); zip.readEntry(); });
          });
        } catch (error) { fail(error); }
      });
      zip.on('end', () => { if (!stopped) { stopped = true; zip.close(); resolve(parts); } });
      zip.readEntry();
    });
  });
}
async function docxText(buffer) {
  const parts = await readDocx(buffer);
  if (!['[Content_Types].xml', '_rels/.rels', 'word/document.xml'].every(name => parts.has(name))) throw uploadError('CV_FILE_CONTENT', 'This ZIP file is not a supported DOCX document.');
  let mainType = false, relationship = false;
  const attr = (tag, name) => tag.attributes[name]?.value || '';
  parseXml(parts.get('[Content_Types].xml'), { open: tag => {
    for (const value of Object.values(tag.attributes)) if (/macroEnabled|vbaProject|oleObject|activeX/i.test(value.value)) throw uploadError('CV_UNSAFE_DOCUMENT', 'Macro-enabled or embedded-object documents are unsupported. Export a plain DOCX copy.');
    if (tag.local === 'Override' && attr(tag, 'PartName') === '/word/document.xml' && attr(tag, 'ContentType') === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml') mainType = true;
  } });
  parseXml(parts.get('_rels/.rels'), { open: tag => { if (tag.local === 'Relationship' && /\/officeDocument$/.test(attr(tag, 'Type')) && ['word/document.xml', '/word/document.xml'].includes(attr(tag, 'Target')) && attr(tag, 'TargetMode') !== 'External') relationship = true; } });
  if (!mainType || !relationship) throw uploadError('CV_FILE_CONTENT', 'This archive is not a standard macro-free DOCX document.');
  if (parts.has('word/settings.xml')) parseXml(parts.get('word/settings.xml'), { open: tag => { if (tag.local === 'documentProtection') throw uploadError('CV_ENCRYPTED', 'Protected Word documents are unsupported. Export an unprotected copy.'); } });
  const wordUris = ['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main'];
  const ordered = [...parts.keys()].filter(name => /^word\/(header|footer)\d+\.xml$/.test(name)).sort();
  ordered.splice(ordered.findIndex(name => name.includes('footer')) < 0 ? ordered.length : ordered.findIndex(name => name.includes('footer')), 0, 'word/document.xml');
  let output = '', inText = 0, documentRoot = false;
  const append = value => { output += value; if (output.length > MAX_TEXT_CHARS + 1000) throw uploadError('CV_TEXT_TOO_LONG', 'The extracted CV is too long. Export a shorter document; text has not been truncated.'); };
  for (const name of ordered) {
    parseXml(parts.get(name), {
      open: tag => { if (name === 'word/document.xml' && tag.local === 'document' && wordUris.includes(tag.uri)) documentRoot = true; if (!wordUris.includes(tag.uri)) return; if (tag.local === 't') inText++; if (tag.local === 'tab') append('\t'); if (tag.local === 'br') append('\n'); },
      text: value => { if (inText) append(value); },
      close: tag => { if (!wordUris.includes(tag.uri)) return; if (tag.local === 't') inText--; if (tag.local === 'p') append('\n'); if (tag.local === 'tc') append('\t'); },
    }); append('\n');
  }
  if (!documentRoot) throw uploadError('CV_MALFORMED', 'This DOCX document has an unsupported structure.');
  return { text: normalizeText(output), warnings: ['DOCX layout, images and formatting are not preserved. Review the extracted reading order.'] };
}
async function pdfText(buffer) {
  if (!/%%EOF\s*$/.test(buffer.subarray(-1024).toString('latin1'))) throw uploadError('CV_MALFORMED', 'The PDF is incomplete or malformed. Export a new copy.');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, useWorkerFetch: false, useSystemFonts: false, disableFontFace: true, useWasm: false, isOffscreenCanvasSupported: false, isImageDecoderSupported: false, stopAtErrors: true, verbosity: 0 });
  let document;
  try {
    document = await task.promise;
    if ((await document.getPermissions()) !== null) throw uploadError('CV_ENCRYPTED', 'Password-protected or encrypted PDFs cannot be extracted. Export an unencrypted copy.');
    if (document.numPages > 30) throw uploadError('CV_DOCUMENT_COMPLEX', 'Choose a CV with no more than 30 pages.');
    let text = '', emptyPages = 0;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber), content = await page.getTextContent();
      let pageText = '';
      for (const item of content.items) { if (typeof item.str === 'string') pageText += item.str + (item.hasEOL ? '\n' : ' '); if (pageText.length + text.length > MAX_TEXT_CHARS + 1000) throw uploadError('CV_TEXT_TOO_LONG', 'The extracted PDF text is too long. Export a shorter CV.'); }
      if (!pageText.trim()) emptyPages++;
      text += pageText + '\n'; page.cleanup();
    }
    if (!text.trim()) throw uploadError('CV_SCANNED_PDF', 'This PDF has no extractable text and may be scanned or image-only. OCR is not available. Export a text-based PDF/DOCX or paste your CV manually.');
    return { text: normalizeText(text), pages: document.numPages, warnings: [...(emptyPages ? [`${emptyPages} page(s) had no extractable text and may be scanned. No OCR was performed.`] : []), 'PDF columns and reading order may differ from the original. Review and edit the text before continuing.'] };
  } catch (error) {
    if (error?.uploadError) throw error;
    if (error?.name === 'PasswordException') throw uploadError('CV_ENCRYPTED', 'Password-protected or encrypted PDFs cannot be extracted. Export an unencrypted copy.');
    throw uploadError('CV_MALFORMED', 'This PDF could not be read safely. Export a new unencrypted text-based copy.');
  } finally { await task.destroy(); }
}
async function parseDocument(buffer, extension) {
  if (extension === 'pdf') return pdfText(buffer);
  if (extension === 'docx') return docxText(buffer);
  const text = decode(buffer);
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) throw uploadError('CV_FILE_CONTENT', 'This TXT file contains binary or unsupported control data. Use a UTF-8 text export.');
  return { text: normalizeText(text), warnings: [] };
}
module.exports = { parseDocument };
