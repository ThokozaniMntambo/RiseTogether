const { Worker } = require('node:worker_threads');
const { identify, uploadError } = require('./cvUploadPolicy');
function extractCv(file, { signal, timeoutMs = 20000 } = {}) {
  const extension = identify(file.filename, file.mime, file.buffer);
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(uploadError('CV_UPLOAD_ABORTED', 'Upload cancelled.', 400));
    const worker = new Worker(require('node:path').join(__dirname, 'cvExtractionWorker.js'), { workerData: { bytes: file.buffer, extension }, env: { NODE_ENV: 'production' }, resourceLimits: { maxOldGenerationSizeMb: 128, stackSizeMb: 4 }, stdout: true, stderr: true });
    worker.stdout.resume(); worker.stderr.resume(); let settled = false;
    const finish = (error, result) => { if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort); worker.terminate().catch(() => {}).then(() => { if (error) reject(error); else resolve({ ...result, format: extension, filename: file.filename.split(/[\\/]/).pop() }); }); };
    const abort = () => finish(uploadError('CV_UPLOAD_ABORTED', 'Upload cancelled.', 400));
    const timer = setTimeout(() => finish(uploadError('CV_EXTRACTION_TIMEOUT', 'Text extraction took too long. Export a simpler CV or paste its text manually.', 422)), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    worker.on('message', data => data.ok ? finish(null, data.result) : finish(uploadError(data.code, data.message, data.status)));
    worker.on('error', () => finish(uploadError('CV_EXTRACTION_FAILED', 'This document exceeded safe parsing resources or could not be read. Export a simpler copy.', 422)));
    worker.on('exit', () => { if (!settled) finish(uploadError('CV_EXTRACTION_FAILED', 'Document extraction ended unexpectedly. Try a simpler file or paste your CV text.', 422)); });
  });
}
module.exports = { extractCv };
