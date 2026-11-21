import test from 'node:test'
import assert from 'node:assert/strict'
import { roadmapProgress } from '../src/roadmapProgress.ts'
const plan = () => ({ target: 'Developer', skills: ['Testing', 'JavaScript'], steps: [
  { title: 'Week 1: understand the role', action: 'Research', completed: false },
  { title: 'Week 2: practise Testing', action: 'Practise tests', completed: false },
  { title: 'Week 3: practise JavaScript', action: 'Practise JS', completed: false },
  { title: 'Week 4: demonstrate your learning', action: 'Project', completed: false },
  { title: 'Week 5: prepare to apply', action: 'Prepare', completed: false },
] })
test('missing and empty roadmaps have zero counts and no invented weeks or skills', () => {
  for (const value of [undefined, null, { target: '', skills: [], steps: [] }]) {
    const progress = roadmapProgress(value)
    assert.deepEqual([progress.total, progress.completed, progress.remaining, progress.percent], [0, 0, 0, 0])
    assert.deepEqual(progress.weeks, []); assert.deepEqual(progress.skills, [])
  }
})
test('new and partial plans derive current status from persisted flags, including out-of-order work', () => {
  const value = plan()
  assert.equal(roadmapProgress(value).percent, 0)
  value.steps[2].completed = true
  value.steps[4].completed = true
  const progress = roadmapProgress(value)
  assert.deepEqual([progress.total, progress.completed, progress.remaining, progress.percent], [5, 2, 3, 40])
  assert.deepEqual(progress.weeks.map(week => week.completed), [0, 0, 1, 0, 1])
  assert.deepEqual(progress.skills.map(skill => [skill.name, skill.percent]), [['Testing', 0], ['JavaScript', 100]])
  assert.equal('completedAt' in progress.milestones[2], false)
  assert.equal('history' in progress, false)
})
test('completion and reversal are recomputed without changing the plan', () => {
  const value = plan()
  value.steps.forEach(step => { step.completed = true })
  const copy = structuredClone(value)
  const progress = roadmapProgress(value)
  assert.deepEqual([progress.percent, progress.completed, progress.remaining], [100, 5, 0])
  assert.ok(progress.skills.every(skill => skill.percent === 100))
  assert.deepEqual(value, copy)
  value.steps[1].completed = false
  assert.equal(roadmapProgress(value).percent, 80)
  assert.equal(roadmapProgress(value).skills[0].percent, 0)
})
test('replacement derives fresh counts and does not carry completion or skill statistics forward', () => {
  const previous = plan(); previous.steps.forEach(step => { step.completed = true })
  const replacement = { target: 'Analyst', skills: ['SQL'], steps: [{ title: 'Week 2: practise SQL', action: 'Query', completed: false }] }
  roadmapProgress(previous)
  const progress = roadmapProgress(replacement)
  assert.equal(progress.percent, 0); assert.equal(progress.remaining, 1)
  assert.deepEqual(progress.skills, [{ name: 'SQL', completed: 0, total: 1, percent: 0 }])
})
test('unlinked skills and legacy milestones do not become fabricated weekly progress', () => {
  const progress = roadmapProgress({ target: 'Legacy', skills: ['SQL'], steps: [{ title: 'Research SQL roles', action: 'Research', completed: true }] })
  assert.equal(progress.percent, 100); assert.equal(progress.weeks.length, 0)
  assert.equal(progress.milestones[0].week, null)
  assert.equal(progress.skills[0].percent, null)
})
