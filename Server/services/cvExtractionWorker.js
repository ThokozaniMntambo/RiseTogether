const { parentPort, workerData } = require('node:worker_threads');
// Never forward parser diagnostics: they may contain document strings or metadata.
for (const method of ['log', 'warn', 'error', 'info', 'debug']) console[method] = () => {};
globalThis.fetch = () => Promise.reject(new Error('Network disabled for document extraction'));
require('./cvDocumentParser').parseDocument(Buffer.from(workerData.bytes), workerData.extension).then(result => parentPort.postMessage({ ok: true, result })).catch(error => parentPort.postMessage(error?.uploadError ? { ok: false, code: error.code, message: error.message, status: error.status } : { ok: false, code: 'CV_MALFORMED', message: 'The document could not be extracted safely. Export a new PDF, DOCX or TXT copy.', status: 422 }));
