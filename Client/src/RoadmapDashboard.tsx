import { useId, useState } from 'react'
import { Check, ChevronRight, Flag, Layers, Target } from 'lucide-react'
import { roadmapProgress } from './roadmapProgress'
import type { RoadmapPlan } from './roadmapProgress'
import './RoadmapDashboard.css'

type Props = { plan: RoadmapPlan; busy?: boolean; onToggle?: (index: number, completed: boolean) => void }
export default function RoadmapDashboard({ plan, busy = false, onToggle }: Props) {
  const progress = roadmapProgress(plan)
  const [selection, setSelection] = useState(0)
  const [filter, setFilter] = useState<'all' | 'remaining' | 'completed'>('all')
  const id = useId()
  const selected = progress.milestones[selection] || progress.milestones[0]
  const visible = progress.milestones.filter(step => filter === 'all' || (filter === 'completed' ? step.completed : !step.completed))
  if (!progress.total) return <div className="roadmap-empty"><Target aria-hidden="true"/><h2>Your next chapter starts here</h2><p>Create a learning plan to see your milestones, skills and weekly status.</p></div>
  return <section className="roadmap-dashboard" aria-label="Roadmap progress dashboard">
    <header className="roadmap-heading"><div><span className="roadmap-eyebrow">YOUR LEARNING JOURNEY</span><h2>{plan.target}</h2><p>Small steps. Visible progress.</p></div><span className="roadmap-snapshot"><span aria-hidden="true"/>Current plan snapshot</span></header>
    <p className="roadmap-data-note">Based on your saved completion marks. Weeks show the planned sequence, not when work was completed. No historical activity is inferred.</p>
    <div className="roadmap-summary">
      <article className="roadmap-card roadmap-overall"><div className="roadmap-ring" style={{ background: `conic-gradient(var(--indicator) ${progress.percent}%, var(--border) 0)` }} role="img" aria-label={`${progress.percent}% overall roadmap completion`}><div><strong data-roadmap-percentage>{progress.percent}%</strong><span>complete</span></div></div><div><h3>Overall completion</h3><p>{progress.completed} of {progress.total} steps completed</p><span className="roadmap-muted">{progress.remaining ? 'Keep building your momentum.' : 'Every milestone in this plan is complete.'}</span></div></article>
      <article className="roadmap-card roadmap-count"><span className="roadmap-icon"><Check aria-hidden="true"/></span><strong>{progress.completed}</strong><h3>Completed milestones</h3><p>Marked complete by you</p></article>
      <article className="roadmap-card roadmap-count"><span className="roadmap-icon"><Flag aria-hidden="true"/></span><strong>{progress.remaining}</strong><h3>Remaining milestones</h3><p>{progress.remaining ? 'Ready for your next step' : 'Your plan is complete'}</p></article>
    </div>
    <div className="roadmap-chart-grid">
      <section className="roadmap-card" aria-labelledby={`${id}-weekly`}><div className="roadmap-card-title"><div><span className="roadmap-eyebrow">PLAN BY WEEK</span><h3 id={`${id}-weekly`}>Weekly learning progress</h3></div><Layers aria-hidden="true"/></div><p className="roadmap-muted">Current completion of each planned week. Select a week to inspect its milestone.</p>
        <div className="roadmap-weeks">{progress.weeks.map(week => <button type="button" key={week.week} className="roadmap-week" aria-pressed={selected?.week === week.week} aria-controls={`${id}-detail`} aria-label={`Week ${week.week}: ${week.completed} of ${week.total} milestones completed`} onClick={() => setSelection(week.steps[0].index)}><span className="roadmap-week-track" aria-hidden="true"><span style={{ height: `${week.completed / week.total * 100}%` }}/><b>{Math.round(week.completed / week.total * 100)}%</b></span><strong>W{week.week}</strong><span>{week.completed}/{week.total}</span></button>)}</div>
        {!progress.weeks.length && <p>No week labels are stored for this plan. See the milestone timeline below.</p>}
        {selected && <div id={`${id}-detail`} className="roadmap-week-detail" aria-live="polite"><span className="roadmap-status">{selected.completed ? 'Completed' : 'Remaining'}</span><strong>{selected.title}</strong><p>{selected.action}</p></div>}
      </section>
      <section className="roadmap-card" aria-labelledby={`${id}-skills`}><div className="roadmap-card-title"><div><span className="roadmap-eyebrow">SKILL FOCUS</span><h3 id={`${id}-skills`}>Skill-by-skill completion</h3></div><Target aria-hidden="true"/></div><p className="roadmap-muted">Completion of each linked practice milestone. This is self-reported practice, not a skill proficiency score.</p><div className="roadmap-skills">{progress.skills.map((skill, index) => <div className="roadmap-skill" key={`${skill.name}-${index}`}><div><strong>{skill.name}</strong><span>{skill.percent === null ? 'No linked milestone' : `${skill.percent}%`}</span></div>{skill.total > 0 && <><progress aria-label={`${skill.name} practice milestone completion`} value={skill.completed} max={skill.total}/><small>{skill.completed} of {skill.total} practice milestones complete</small></>}</div>)}</div>{!progress.skills.length && <p>No skills are stored for this plan.</p>}<div className="roadmap-insight"><Flag aria-hidden="true"/><p>Role research, your project and application preparation also count toward overall completion.</p></div></section>
    </div>
    <section className="roadmap-card roadmap-timeline" aria-labelledby={`${id}-timeline`}><div className="roadmap-timeline-header"><div><span className="roadmap-eyebrow">YOUR NEXT STEPS</span><h3 id={`${id}-timeline`}>Planned milestone timeline</h3><p className="roadmap-muted">Follow the sequence at your own pace.{onToggle ? ' Mark a milestone complete when you finish it.' : ' Update completion in your Learning Roadmap.'}</p></div><div className="roadmap-filters" role="group" aria-label="Filter milestones">{(['all', 'remaining', 'completed'] as const).map(value => <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === 'all' ? 'All' : value === 'remaining' ? 'Remaining' : 'Completed'}</button>)}</div></div>
      <ol className="roadmap-milestones">{visible.map(step => <li key={step.index} className={step.completed ? 'is-complete' : ''}><span className="roadmap-node" aria-hidden="true">{step.completed ? <Check/> : step.index + 1}</span><div className="roadmap-milestone-body"><span className="roadmap-status">{step.week === null ? `Milestone ${step.index + 1}` : `Week ${step.week}`} · {step.completed ? 'Completed' : 'Remaining'}</span>{onToggle ? <label className="step-check"><input type="checkbox" checked={step.completed} disabled={busy} onChange={event => onToggle(step.index, event.target.checked)}/><strong>{step.title}</strong></label> : <h4>{step.title}</h4>}<p>{step.action}</p>{step.skill && <span className="roadmap-skill-tag">{step.skill}<ChevronRight aria-hidden="true"/></span>}</div></li>)}</ol>
      {!visible.length && <p className="roadmap-filter-empty">{filter === 'completed' ? 'No completed milestones yet. Your progress will appear as you finish each step.' : 'No remaining milestones. All steps in this plan are complete.'}</p>}
    </section>
  </section>
}
