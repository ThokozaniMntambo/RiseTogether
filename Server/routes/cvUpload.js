const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const Busboy = require('busboy');
const { MAX_FILE_BYTES, uploadError } = require('../services/cvUploadPolicy');
const { extractCv } = require('../services/cvExtraction');
router.use(require('../middleware/auth'));
router.use(rateLimit({ windowMs: 60000, limit: 6, keyGenerator: req => String(req.user.id), standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Too many CV uploads. Wait one minute before trying again.' } }));
let processing = false;
function receive(req, signal) {
  return new Promise((resolve, reject) => {
    if (!/^multipart\/form-data(?:;|$)/i.test(req.get('content-type') || '')) return reject(uploadError('CV_UPLOAD_FORMAT', 'Upload one PDF, DOCX or TXT file as multipart form data.', 415));
    if (Number(req.get('content-length')) > MAX_FILE_BYTES + 65536) return reject(uploadError('CV_FILE_TOO_LARGE', 'Choose one CV no larger than 5 MB.', 413));
    let parser;
    try { parser = Busboy({ headers: req.headers, limits: { files: 1, fields: 0, parts: 2, fileSize: MAX_FILE_BYTES + 1, fieldNameSize: 64, headerPairs: 50 } }); }
    catch { return reject(uploadError('CV_UPLOAD_FORMAT', 'The upload form is malformed.', 400)); }
    let selected, failure, total = 0, settled = false;
    const finish = (error, file) => { if (settled) return; settled = true; clearTimeout(timer); req.off('data', count); signal.removeEventListener('abort', abort); if (error) { req.unpipe(parser); parser.destroy(); req.resume(); reject(error); } else resolve(file); };
    const abort = () => finish(uploadError('CV_UPLOAD_ABORTED', 'Upload cancelled.', 400));
    const count = data => { total += data.length; if (total > MAX_FILE_BYTES + 65536) finish(uploadError('CV_FILE_TOO_LARGE', 'Choose one CV no larger than 5 MB.', 413)); };
    const timer = setTimeout(() => finish(uploadError('CV_UPLOAD_TIMEOUT', 'The upload timed out. Try again with a stable connection.', 408)), 15000);
    parser.on('file', (name, stream, info) => {
      const chunks = []; let bytes = 0;
      if (name !== 'file' || selected) failure = uploadError('CV_UPLOAD_FORMAT', 'Upload exactly one CV in the file field.', 400);
      const file = selected = { filename: info.filename || '', mime: info.mimeType, buffer: null };
      stream.on('limit', () => { failure = uploadError('CV_FILE_TOO_LARGE', 'Choose a CV no larger than 5 MB.', 413); });
      stream.on('data', chunk => { bytes += chunk.length; if (bytes > MAX_FILE_BYTES) failure = uploadError('CV_FILE_TOO_LARGE', 'Choose a CV no larger than 5 MB.', 413); if (!failure) chunks.push(chunk); });
      stream.on('error', () => finish(uploadError('CV_UPLOAD_FORMAT', 'The upload could not be read.', 400)));
      stream.on('end', () => { if (!failure) file.buffer = Buffer.concat(chunks); });
    });
    for (const event of ['filesLimit', 'fieldsLimit', 'partsLimit']) parser.on(event, () => { failure = uploadError('CV_UPLOAD_FORMAT', 'Upload one CV file without additional fields.', 400); });
    parser.on('error', () => finish(uploadError('CV_UPLOAD_FORMAT', 'The upload is incomplete or malformed.', 400)));
    parser.on('close', () => finish(failure || (!selected?.buffer ? uploadError('CV_UPLOAD_FORMAT', 'Choose one CV file to upload.', 400) : null), selected));
    signal.addEventListener('abort', abort, { once: true }); req.on('data', count); req.pipe(parser);
  });
}
router.post('/', async (req, res) => {
  if (processing) { req.resume(); return res.status(503).json({ code: 'CV_EXTRACTION_BUSY', message: 'Another document is being processed. Please wait and retry.' }); }
  processing = true; const controller = new AbortController(); const abort = () => controller.abort(); const close = () => { if (!res.writableEnded) controller.abort(); }; req.once('aborted', abort); res.once('close', close);
  let file;
  try { file = await receive(req, controller.signal); const result = await extractCv(file, { signal: controller.signal }); if (!res.destroyed) res.json({ extracted: result, saved: false }); }
  catch (error) { if (!res.destroyed) { if ([413, 408].includes(error.status)) res.set('Connection', 'close'); res.status(error.uploadError ? error.status : 422).json({ code: error.uploadError ? error.code : 'CV_EXTRACTION_FAILED', message: error.uploadError ? error.message : 'The document could not be extracted safely. Try a new copy or paste your CV text.' }); } }
  finally { file?.buffer?.fill(0); processing = false; req.off('aborted', abort); res.off('close', close); }
});
module.exports = router;
