import test from 'node:test'
import assert from 'node:assert/strict'
import { canRecruit, cvFileError, externalApplicationLink } from '../src/applicationForm.ts'
test('only verified staff roles expose employer navigation', () => {
  for (const role of [undefined, '', 'seeker', 'Employer', 'user', 'superadmin']) assert.equal(canRecruit(role), false)
  assert.equal(canRecruit('employer'), true); assert.equal(canRecruit('admin'), true)
})
test('CV import accepts bounded text files and rejects binary/oversized documents', () => {
  assert.equal(cvFileError({ name: 'CV.txt', size: 65536, type: 'text/plain' }), '')
  assert.equal(cvFileError({ name: 'CV.TXT', size: 2000, type: '' }), '')
  for (const change of [{ name: 'CV.pdf' }, { size: 5 * 1024 * 1024 + 1 }, { type: 'application/x-msdownload' }, { name: 'CV.txt.exe' }]) assert.ok(cvFileError({ name: 'CV.txt', size: 3000, type: 'text/plain', ...change }))
})
test('external applications use only validated Adzuna redirect destinations', () => {
  assert.equal(externalApplicationLink('https://www.adzuna.co.za/jobs/land/ad/123'), 'https://www.adzuna.co.za/jobs/land/ad/123')
  for (const url of [null, 'javascript:alert(1)', 'https://adzuna.co.za.evil.example/', 'https://user:pass@adzuna.co.za/', 'https://adzuna.co.za/?app_key=secret', 'https://evil.example/']) assert.equal(externalApplicationLink(url), null)
})
