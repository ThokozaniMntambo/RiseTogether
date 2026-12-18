import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, ArrowUpRight, BriefcaseBusiness, Compass,
  GraduationCap, Map, Menu, MessagesSquare, Sparkles, Sprout, X,
} from 'lucide-react'
import { api, useAuth } from './auth'
import { ThemeToggle } from './theme'

import { ExploreDemo } from './Demo'
import { modules } from './navigation'

const copyrightYear = new Date().getFullYear()

export function Brand() {
  return <Link className="brand" to="/" aria-label="RiseTogether home">
    <span className="brand-icon"><Sprout size={22} aria-hidden="true"/></span>
    Rise<span className="brand-light">Together</span><span className="brand-dot">.</span>
  </Link>
}

const stages = [
  { title: 'Discover your direction', text: 'Explore careers with AI coaching.', icon: Compass },
  { title: 'Prepare with confidence', text: 'Refine your CV and rehearse with Alex.', icon: MessagesSquare },
  { title: 'Find your next opportunity', text: 'Explore roles and put your skills to work.', icon: BriefcaseBusiness },
]

export function Landing() {
  const [open, setOpen] = useState(false)
  const { user, portfolio } = useAuth()
  const start = user ? '/dashboard' : '/register'

  return <>
    <header className="site-header">
      <div className="container nav">
        <Brand/>
        <nav id="site-navigation" aria-label="Main navigation" className={`site-links ${open ? 'open' : ''}`}>
          <a href="#possibilities" onClick={() => setOpen(false)}>Platform</a>
          <a href="#how-it-works" onClick={() => setOpen(false)}>How it works</a>
          {user ? <Link to="/dashboard">Dashboard</Link> : <Link to="/login">{portfolio ? "Demo access" : "Log in"}</Link>}
          {portfolio && !user ? <ExploreDemo/> : <Link className="btn small" to={start}>Get started <ArrowUpRight size={16}/></Link>}
        </nav>
        <ThemeToggle/>
        <button type="button" className="mobile-toggle" aria-label="Toggle navigation" aria-controls="site-navigation" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X/> : <Menu/>}</button>
      </div>
    </header>
    <main>
      <section className="hero container">
        <div className="hero-copy">
          <span className="eyebrow hero-label"><Sparkles size={15}/> AI-powered career readiness</span>
          <h1>Your potential.<br/>Your future.<br/><span>Let's build it.</span></h1>
          <p>Find your direction, build a stronger CV and practice interviews with AI coaching built for South African students and graduates.</p>
          <div className="hero-actions">
            {portfolio && !user ? <ExploreDemo/> : <Link className="btn" to={start}>Get started <ArrowUpRight size={19}/></Link>}
            <a className="btn btn-secondary" href="#possibilities">Explore platform <ArrowRight size={18}/></a>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="hero-art-heading"><span className="module-icon"><Sprout size={23}/></span><div><strong>Your career journey</strong><span>From campus to career</span></div></div>
          <div className="hero-path">
            {stages.map(({ title, text, icon: Icon }) => <div className="hero-stage" key={title}>
              <span className="module-icon"><Icon size={21}/></span><div><strong>{title}</strong><small>{text}</small></div><ArrowUpRight size={17}/>
            </div>)}
          </div>
          <div className="hero-art-footer"><GraduationCap size={21}/> Built for students and graduates</div>
        </div>
      </section>
      <section className="section container" id="possibilities">
        <div className="section-heading">
          <div><span className="eyebrow">Career toolkit</span><h2>From career questions to confident next steps</h2></div>
          <p>Get AI coaching for the decisions and conversations ahead, with tools to plan your learning and find roles.</p>
        </div>
        <div className="feature-grid">
          {modules.map(({ slug, title, description, icon: Icon }) => <Link className="feature-card" key={slug} to={`/dashboard/${slug}`}>
            <span className="module-icon"><Icon size={23}/></span><ArrowUpRight className="feature-arrow" size={19}/>
            <h3>{title}</h3><p>{description}</p>
          </Link>)}
        </div>
      </section>
      <section className="how-section" id="how-it-works">
        <div className="container">
          <span className="eyebrow">How it works</span><h2>Start with what you need today</h2>
          <div className="how-grid">
            <article><GraduationCap/><h3>Set your direction</h3><p>Add your education and career interests to your profile.</p></article>
            <article><Sparkles/><h3>Practice for your next role</h3><p>Ask a career question, get CV feedback or try a practice interview.</p></article>
            <article><Map/><h3>Keep moving forward</h3><p>Save feedback and check off milestones on your learning roadmap.</p></article>
          </div>
        </div>
      </section>
      <section className="container">
        <div className="cta-banner">
          <div><h2>Ready for your next step?</h2><p>Bring your career planning, practice and job search into one workspace.</p></div>
          {portfolio && !user ? <ExploreDemo/> : <Link className="btn" to={start}>{user ? 'Open dashboard' : 'Create your account'} <ArrowUpRight size={18}/></Link>}
        </div>
      </section>
    </main>
    <footer className="container footer">
      <Brand/><span>Built for South African students and graduates</span><small>&copy; {copyrightYear} RiseTogether</small>
    </footer>
  </>
}

type Progress = { summary?: { jobs: number; applications: number }; profileComplete: boolean; learning: { total: number; completed: number } }
type Activity = { _id: string; kind: keyof typeof feedbackRoutes; createdAt: string }

const feedbackRoutes = {
  career: modules[0],
  cv: modules[1],
  interview: modules[2],
}

const activityDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

export function Dashboard() {
  const { user } = useAuth()
  const [progress, setProgress] = useState<Progress | null>()
  const [activity, setActivity] = useState<Activity[] | null>()
  const userId = user?.id

  useEffect(() => {
    const controller = new AbortController()
    const options = { signal: controller.signal }
    void api.get<Progress>('/workspace/analytics', options)
      .then(({ data }) => setProgress(data))
      .catch(() => { if (!controller.signal.aborted) setProgress(null) })
    void api.get<{ results: Activity[] }>('/workspace/results', options)
      .then(({ data }) => setActivity(data.results.filter(item => Object.hasOwn(feedbackRoutes, item.kind)).slice(0, 4)))
      .catch(() => { if (!controller.signal.aborted) setActivity(null) })
    return () => controller.abort()
  }, [userId])

  const hasRoadmap = Boolean(progress?.learning.total)
  const recommendation = progress && !progress.profileComplete
    ? { title: 'Complete your career profile', text: 'Add your education and career goal to give your planning a starting point.', url: 'profile', action: 'Edit profile' }
    : hasRoadmap
      ? { title: 'Review your learning roadmap', text: 'See your completed milestones and plan what to work on next.', url: 'learning-roadmap', action: 'Open roadmap' }
      : { title: 'Create a learning roadmap', text: 'Break your career goal into smaller, achievable milestones.', url: 'learning-roadmap', action: 'Plan milestones' }

  return <>
    <div className="overview-heading">
      <span className="eyebrow">Career overview</span>
      <h1 className="page-title">Welcome, {user?.name.trim().split(/\s+/)[0]}</h1>
      <p>Choose a next step and keep track of your career preparation.</p>
    </div>

    <div className="overview-lead">
      <section className="welcome-banner">
        <Compass className="coach-watermark" aria-hidden="true" strokeWidth={0.7}/>
        <div className="featured-copy">
          <span className="eyebrow"><Sparkles size={17}/> AI Career Coach</span>
          <h2>Find your next move</h2>
          <p>Talk through career options, your strengths or what to focus on next.</p>
          <Link className="btn" to="/dashboard/career-coach">Open Career Coach <ArrowRight size={18}/></Link>
        </div>
      </section>
      <section className="overview-panel next-step">
        <span className="module-icon"><Map size={23}/></span>
        <div><span className="eyebrow">Recommended next step</span><h2>{recommendation.title}</h2><p>{recommendation.text}</p></div>
        <Link className="card-link" to={`/dashboard/${recommendation.url}`}>{recommendation.action} <ArrowRight size={17}/></Link>
      </section>
    </div>

    {progress?.summary && <section className="demo-banner" aria-label="Job search summary">
      <Link to="/dashboard/job-search">{progress.summary.jobs} saved vacancies</Link>
      <Link to="/dashboard/my-applications">{progress.summary.applications} tracked applications</Link>
    </section>}
    <div className="overview-details">
      <section className="overview-panel">
        <h2>Learning progress</h2>
        {progress && hasRoadmap ? <>
          <p><strong>{progress.learning.completed} of {progress.learning.total}</strong> milestones completed</p>
          <progress aria-label="Completed learning milestones" value={progress.learning.completed} max={progress.learning.total}/>
        </> : <p role="status">{progress === undefined ? 'Loading progress…' : progress === null ? 'Progress is temporarily unavailable.' : 'Create a roadmap to start tracking your milestones.'}</p>}
        <Link className="card-link" to="/dashboard/learning-roadmap">Learning Roadmap <ArrowRight size={17}/></Link>
      </section>
      <section className="overview-panel">
        <h2>Recent activity</h2>
        {activity?.length ? <ul className="overview-activity">
          {activity.map(item => <li key={item._id}><Link to={`/dashboard/${feedbackRoutes[item.kind].slug}`}><span>{feedbackRoutes[item.kind].title} feedback saved</span><time dateTime={item.createdAt}>{activityDate.format(new Date(item.createdAt))}</time></Link></li>)}
        </ul> : <p role="status">{activity === undefined ? 'Loading activity…' : activity === null ? 'Activity is temporarily unavailable.' : 'Saved coaching feedback will appear here.'}</p>}
        <Link className="card-link" to="/dashboard/career-analytics">Career Analytics <ArrowRight size={17}/></Link>
      </section>
    </div>
    <section className="overview-section" aria-labelledby="your-toolkit">
      <h2 id="your-toolkit">Your career toolkit</h2>
      <div className="dashboard-grid">
        {modules.slice(1).map(({ slug, title, description, icon: Icon }) => <Link to={`/dashboard/${slug}`} className="dashboard-card" key={slug}>
          <div className="card-top"><span className="module-icon"><Icon size={22}/></span><ArrowUpRight size={18}/></div>
          <h3>{title}</h3><p>{description}</p>
        </Link>)}
      </div>
    </section>
  </>
}
