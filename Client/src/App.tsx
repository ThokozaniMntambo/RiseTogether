import { ExploreDemo, DemoBanner } from './Demo'
import { HostedJobs, HostedVacancy, MyApplications, RecruitmentPage } from './Applications'
import { canRecruit } from './applicationForm'
import JobSearch from './JobSearch'
import { Brand, Dashboard, Landing } from './Overview'
import { modules } from './navigation'
import { ThemeToggle } from './theme'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import CvCoach from './CvCoach'
import InterviewCoach from './InterviewCoach'
import { ProfilePage, RoadmapPage, AnalyticsPage } from './Workspace'
import type { FormEvent } from 'react'
import { BrowserRouter, Link, NavLink, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { BriefcaseBusiness, ArrowLeft, ArrowRight, Check, FileText, LayoutDashboard, LogOut, Menu, X, ShieldCheck, ChevronRight, LoaderCircle, Eye, EyeOff, Sprout, GraduationCap, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { AuthProvider, errorMessage, useAuth } from './auth'
const copyrightYear = new Date().getFullYear()
const CareerCoach = lazy(() => import('./CareerCoach'))

function AuthPage({ register = false }: { register?: boolean }) {
  const { user, authenticate, portfolio } = useAuth()
  const navigate = useNavigate()
  const { state } = useLocation()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState(false)
  const from: unknown = state?.from
  const destination = typeof from === 'string' && /^\/dashboard(?:\/|$)/.test(from) ? from : '/dashboard'

  if (user) return <Navigate to={destination} replace/>

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const form = new FormData(event.currentTarget)
    try {
      await authenticate(register ? 'register' : 'login', {
        ...(register ? { name: String(form.get('name')).trim() } : {}),
        email: String(form.get('email')).trim(),
        password: String(form.get('password')),
      })
      navigate(destination, { replace: true })
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return <main className="auth-layout">
    <aside className="auth-story">
      <Brand/>
      <div>
        <span className="eyebrow">Career readiness</span>
        <p className="auth-story-title">From campus<br/>to <em>career.</em></p>
        <p>Build your CV, practise interviews and plan what comes next with AI career tools.</p>
        <div className="story-check"><Check size={18}/> Built for students and graduates</div>
        <div className="story-check"><Check size={18}/> Designed for South Africa</div>
      </div>
      <small>RiseTogether &copy; {copyrightYear}</small>
    </aside>
    <section className="auth-form-wrap">
      <div className="auth-theme-row">
        <Link className="back-link" to="/"><ArrowLeft size={17}/> Back to home</Link>
        <ThemeToggle/>
      </div>
      <div className="auth-form">
        <span className="module-icon"><Sprout aria-hidden="true"/></span>
        {portfolio ? <><h1>Explore RiseTogether</h1><p>Try a fictional workspace for 30 minutes. Personal accounts are disabled here.</p><ExploreDemo/></> : <><h1>{register ? 'Create your account' : 'Welcome back'}</h1>
        <p>{register ? 'Get started with your own career workspace.' : 'Sign in to pick up where you left off.'}</p>
        <form onSubmit={submit} aria-busy={busy}>
          {register && <label htmlFor="auth-name">Full name<input id="auth-name" name="name" autoComplete="name" placeholder="e.g. Thandi Mokoena" required minLength={2} maxLength={80}/></label>}
          <label htmlFor="auth-email">Email address<input id="auth-email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required maxLength={254}/></label>
          <label htmlFor="auth-password" className="password-label">Password</label>
          <div className="password-field">
            <input id="auth-password" name="password" type={show ? 'text' : 'password'} autoComplete={register ? 'new-password' : 'current-password'} placeholder={register ? 'At least 8 characters' : 'Enter your password'} required minLength={register ? 8 : 1} maxLength={72} aria-describedby={register ? 'password-hint' : undefined}/>
            <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>{show ? <EyeOff size={19}/> : <Eye size={19}/>}</button>
          </div>
          {register && <small id="password-hint">Use at least 8 characters.</small>}
          {error && <div className="error" role="alert">{error}</div>}
          <button type="submit" className="btn full" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={18}/>Please wait&hellip;</> : <>{register ? 'Create account' : 'Sign in'}<ArrowRight size={18}/></>}</button>
        </form>
        <p className="auth-switch">{register ? 'Already have an account?' : 'New to RiseTogether?'} <Link to={register ? '/login' : '/register'} state={state}>{register ? 'Sign in' : 'Create an account'}</Link></p></>}
      </div>
    </section>
  </main>
}

function Protected() {
  const { user, loading, error, refresh, portfolio } = useAuth()
  const location = useLocation()
  if (loading) return <div className="loading" role="status"><LoaderCircle className="spin"/>Loading your workspace&hellip;</div>
  if (error) return <div className="loading"><p className="error" role="alert">{error}</p><button className="btn" onClick={() => void refresh()}>Try again</button><Link to="/">Back home</Link></div>
  return user ? <Outlet/> : <Navigate to={portfolio ? "/" : "/login"} state={{ from: location.pathname }} replace/>
}

function DashboardLayout() {
  const { user, logout } = useAuth()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const current = modules.find(module => pathname.endsWith('/' + module.slug))
  const page = current?.title ||
    (pathname.includes('/hosted-jobs') ? 'Hosted vacancies' :
      pathname.endsWith('/my-applications') ? 'My Applications' :
      pathname.endsWith('/employer') ? 'Employer workspace' :
      pathname.endsWith('/profile') ? 'Your profile' : 'Overview')

  function closeMenu() {
    setOpen(false)
    requestAnimationFrame(() => menuButton.current?.focus())
  }

  useEffect(() => {
    if (!open) return
    const focusFrame = requestAnimationFrame(() => closeButton.current?.focus())
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape') closeMenu()
    }
    window.addEventListener('keydown', dismiss)
    const desktop = window.matchMedia('(min-width: 841px)')
    function syncViewport() { if (desktop.matches) setOpen(false) }
    desktop.addEventListener('change', syncViewport)
    return () => {
      cancelAnimationFrame(focusFrame)
      window.removeEventListener('keydown', dismiss)
      desktop.removeEventListener('change', syncViewport)
    }
  }, [open])

  async function signOut() {
    setError('')
    setBusy(true)
    try {
      await logout()
      navigate('/login', { replace: true })
    }
    catch (error) { setError(errorMessage(error)) }
    finally { setBusy(false) }
  }

  const links = [
    { url: '', title: 'Overview', icon: LayoutDashboard },
    ...modules.map(module => ({ ...module, url: '/' + module.slug })),
    ...(user?.demo ? [] : [{ url: '/hosted-jobs', title: 'Hosted vacancies', icon: BriefcaseBusiness }]),
    { url: '/my-applications', title: 'My Applications', icon: FileText },
    { url: '/profile', title: 'Your profile', icon: GraduationCap },
    ...(canRecruit(user?.role) ? [{ url: '/employer', title: 'Employer workspace', icon: ShieldCheck }] : []),
  ]

  return <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
    {open && <button className="sidebar-backdrop" tabIndex={-1} aria-label="Close navigation" onClick={closeMenu}/>}
    <aside id="workspace-sidebar" className={`sidebar ${open ? 'visible' : ''}`}>
      <div className="sidebar-top">
        <Brand/>
        <button ref={closeButton} className="mobile-toggle icon-button" type="button" aria-label="Close sidebar" onClick={closeMenu}><X size={21}/></button>
      </div>
      <span className="sidebar-caption">Workspace</span>
      <nav aria-label="Dashboard navigation">
        {links.map(({ url, title, icon: Icon }) => <NavLink key={url} end={!url} to={'/dashboard' + url} onClick={() => {
          if (open) {
            setOpen(false)
            requestAnimationFrame(() => document.getElementById('workspace-content')?.focus())
          }
        }} title={title}>
          <Icon size={19} aria-hidden="true"/><span className="sidebar-label">{title}</span>
        </NavLink>)}
      </nav>
      <div className="sidebar-bottom">
        {error && <div className="error" role="alert">{error}</div>}
        <button className="logout" onClick={() => void signOut()} disabled={busy} title="Sign out"><LogOut size={18}/><span className="sidebar-label">{busy ? 'Signing out…' : 'Sign out'}</span></button>
      </div>
    </aside>
    <div className="workspace" inert={open}>
      <a className="skip-link" href="#workspace-content">Skip to content</a>
      <header className="topbar">
        <div className="breadcrumb">
          <button ref={menuButton} className="mobile-toggle icon-button" type="button" aria-label="Open sidebar" aria-controls="workspace-sidebar" aria-expanded={open} onClick={() => setOpen(true)}><Menu size={21}/></button>
          <button className="desktop-toggle icon-button" type="button" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-controls="workspace-sidebar" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>{collapsed ? <PanelLeftOpen size={19}/> : <PanelLeftClose size={19}/>}</button>
          <span>Workspace</span><ChevronRight size={14} aria-hidden="true"/><strong>{page}</strong>
        </div>
        <div className="workspace-actions">
          <ThemeToggle/>
          <Link className="user-chip" to="/dashboard/profile" aria-label="Your profile">
            <span className="user-avatar" aria-hidden="true">{user?.name.trim().charAt(0).toUpperCase()}</span><span>{user?.name}</span>
          </Link>
        </div>
      </header>
      <main id="workspace-content" className="dashboard-content" tabIndex={-1}>
        {user?.demo && <DemoBanner key={pathname}/>}
        {user?.demo && /^\/dashboard\/(hosted-jobs|employer)/i.test(pathname) ? <Navigate to="/dashboard/job-search" replace/> : <Suspense key={user?.id} fallback={<p className="route-loading" role="status"><LoaderCircle className="spin" size={19}/> Loading your career tool&hellip;</p>}><Outlet/></Suspense>}
      </main>
      <footer className="workspace-footer">RiseTogether &copy; {copyrightYear}</footer>
    </div>
  </div>
}
export default function App() {
  return <BrowserRouter>
    <AuthProvider>
      <Routes>
        <Route path="/" element={<Landing/>}/>
        <Route path="/register" element={<AuthPage register/>}/>
        <Route path="/login" element={<AuthPage/>}/>
        <Route element={<Protected/>}>
          <Route path="/dashboard" element={<DashboardLayout/>}>
            <Route index element={<Dashboard/>}/>
            <Route path="profile" element={<ProfilePage/>}/>
            <Route path="career-coach" element={<CareerCoach/>}/>
            <Route path="cv-coach" element={<CvCoach/>}/>
            <Route path="interview-coach" element={<InterviewCoach/>}/>
            <Route path="learning-roadmap" element={<RoadmapPage/>}/>
            <Route path="job-search" element={<JobSearch/>}/>
            <Route path="career-analytics" element={<AnalyticsPage/>}/>
            <Route path="hosted-jobs" element={<HostedJobs/>}/>
            <Route path="hosted-jobs/:id" element={<HostedVacancy/>}/>
            <Route path="my-applications" element={<MyApplications/>}/>
            <Route path="employer" element={<RecruitmentPage/>}/>
          </Route>
        </Route>
        <Route path="*" element={<main className="loading"><h1>Page not found</h1><Link className="btn" to="/">Back to home</Link></main>}/>
      </Routes>
    </AuthProvider>
  </BrowserRouter>
}
