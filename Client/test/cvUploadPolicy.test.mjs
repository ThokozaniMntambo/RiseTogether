import test from 'node:test'
import assert from 'node:assert/strict'
import { cvFileError, cvDocumentName, MAX_CV_FILE_BYTES } from '../src/cvUploadPolicy.ts'
test('CV file picker accepts supported PDF/DOCX/TXT files up to 5 MB', () => {
  for (const [name, type] of [['CV.pdf', 'application/pdf'], ['CV.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'], ['CV.txt', 'text/plain'], ['CV.DOCX', ''], ['CV.pdf', 'application/octet-stream']]) assert.equal(cvFileError({ name, type, size: MAX_CV_FILE_BYTES }), '')
})
test('picker rejects missing, mismatched, oversized and unsupported file metadata before uploading', () => {
  for (const change of [{ size: 0 }, { size: MAX_CV_FILE_BYTES + 1 }, { name: 'CV.docm' }, { name: 'CV.doc' }, { name: 'CV.exe' }, { type: 'text/html' }]) assert.ok(cvFileError({ name: 'CV.pdf', type: 'application/pdf', size: 100, ...change }))
})
test('document names are bounded and usable for private reuse', () => {
  assert.equal(cvDocumentName('Graduate CV.docx'), 'Graduate CV')
  assert.equal(cvDocumentName('a.pdf'), 'My CV')
  assert.equal(cvDocumentName('x'.repeat(200) + '.pdf').length, 80)
})
