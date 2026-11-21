import { BriefcaseBusiness, ChartNoAxesCombined, Compass, FileText, Map, MessagesSquare } from 'lucide-react'

export const modules = [
  { slug: 'career-coach', title: 'AI Career Coach', icon: Compass, description: 'Explore career paths based on your interests, skills and goals.' },
  { slug: 'cv-coach', title: 'AI CV Coach', icon: FileText, description: 'Get specific feedback on your CV and tailor it to a role.' },
  { slug: 'interview-coach', title: 'AI Interview Coach', icon: MessagesSquare, description: 'Practice in text or speak with Alex in a live voice interview.' },
  { slug: 'learning-roadmap', title: 'Learning Roadmap', icon: Map, description: 'Turn a career goal into milestones you can work through.' },
  { slug: 'job-search', title: 'Job Search', icon: BriefcaseBusiness, description: 'Find opportunities, save roles and track your applications.' },
  { slug: 'career-analytics', title: 'Career Analytics', icon: ChartNoAxesCombined, description: 'Review your saved feedback and track completed milestones.' },
]
