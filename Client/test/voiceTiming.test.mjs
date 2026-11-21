import test from 'node:test'
import assert from 'node:assert/strict'
import { clockTime, interviewTime } from '../src/voiceTiming.ts'
test('voice timer handles pre-connection, elapsed minutes and expiry without negative time', () => {
  assert.deepEqual(interviewTime(0, 0, 1000), { elapsed: 0, remaining: 0 })
  assert.deepEqual(interviewTime(1000, 301000, 62000), { elapsed: 61, remaining: 239 })
  assert.deepEqual(interviewTime(1000, 301000, 400000), { elapsed: 300, remaining: 0 })
  assert.equal(clockTime(300), '05:00'); assert.equal(clockTime(600), '10:00'); assert.equal(clockTime(61), '01:01')
})
