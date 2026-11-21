export type RoadmapStep = { title: string; action: string; completed: boolean }
export type RoadmapPlan = { target: string; skills: string[]; steps: RoadmapStep[]; createdAt?: string }

// Weeks and skill links come from the persisted template titles, including existing plans.
// Never infer completion dates, elapsed weeks, hours studied or skill proficiency.
export function roadmapProgress(plan?: RoadmapPlan | null) {
  const milestones = (plan?.steps || []).map((step, index) => {
    const week = /^Week ([1-9]\d*):/.exec(step.title)
    const practice = /^Week [1-9]\d*: practise (.+)$/.exec(step.title)
    return { ...step, index, week: week ? Number(week[1]) : null, skill: practice?.[1] || null }
  })
  const total = milestones.length
  const completed = milestones.filter(step => step.completed).length
  const weeks = [...new Set(milestones.flatMap(step => step.week === null ? [] : [step.week]))].sort((a, b) => a - b).map(week => {
    const steps = milestones.filter(step => step.week === week)
    return { week, steps, total: steps.length, completed: steps.filter(step => step.completed).length }
  })
  const skills = (plan?.skills || []).map(name => {
    const steps = milestones.filter(step => step.skill === name)
    const done = steps.filter(step => step.completed).length
    return { name, total: steps.length, completed: done, percent: steps.length ? Math.round(done / steps.length * 100) : null }
  })
  return { milestones, weeks, skills, total, completed, remaining: total - completed, percent: total ? Math.round(completed / total * 100) : 0 }
}
