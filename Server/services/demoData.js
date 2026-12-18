const { jobs } = require('./demoJobs');
const profile = {
  education: 'Diploma in Information Technology', interests: 'Accessible web applications',
  skills: 'HTML, CSS, JavaScript, React, Git', experience: 'Graduate developer internship',
  goals: 'Junior Full-Stack Developer', constraints: 'Johannesburg, South Africa',
};
const cv = 'Naledi Mokoena | Johannesburg\nDiploma in Information Technology\nGraduate developer intern | Example Studio\nBuilt a React task board. Added keyboard navigation and tested forms with teammates.\nSkills: HTML, CSS, JavaScript, React, Git.';
const conversation = [
  { role: 'user', content: 'I built a React task board during my internship. How can I move into full-stack development?' },
  { role: 'assistant', content: 'Start with a small Node.js API for the board. Save tasks in MongoDB and document how you validate each update.' },
  { role: 'user', content: 'What should I show a hiring team?' },
  { role: 'assistant', content: 'Show a task moving from draft to done. Explain the database update, show a failing validation test and demonstrate keyboard navigation.' },
];
const questions = [
  'How did you design your React task board?', 'How would you validate a task update?',
  'What would you index in MongoDB?', 'How did you test keyboard access?', 'Describe a disagreement during a code review.',
];
const evaluation = {
  overallScore: 80, answers: [
    'Describe where state lives and why.', 'Include a test for a missing title.',
    'Explain the query before choosing an index.', 'Good use of keyboard-only testing.',
    'Explain how the team measured the outcome.',
  ].map((feedback, i) => ({ questionNumber: i + 1, score: [85,75,70,90,80][i], feedback })),
  strengths: ['Clear examples from a working project'], improvements: ['Discuss database trade-offs'],
  recommendations: ['Practise explaining a query plan in two minutes.'],
};
const analysis = {
  professionalSummary: 'Graduate developer with practical React and accessibility experience.',
  strengths: ['Practical internship project'], improvements: ['Explain how you tested the board.'],
  jobKeywords: ['JavaScript', 'React', 'Git'], skillGaps: ['Node.js APIs', 'MongoDB queries'],
  formatting: ['Use a single column and standard Education, Experience and Skills headings.'],
  rewrittenBullets: [{ original: 'Built a React task board.', suggested: 'Built a keyboard-accessible task board in React and tested its forms with teammates.' }],
  nextSteps: ['Link the project repository and document your contribution.'],
};
function fixtures(user, demoExpiry) {
  const roadmap = require('./roadmap').generate(profile.goals, ['Node.js', 'MongoDB', 'TypeScript']);
  roadmap.steps.slice(0, 3).forEach(step => { step.completed = true; });
  const scope = { user, demoExpiry };
  return {
    workspace: { ...scope, profile, roadmap },
    saved: jobs.slice(0, 6).map(job => ({ ...scope, jobId: job.id })),
    results: [
      ['career', { reply: conversation[1].content }], ['career', { reply: conversation[3].content }],
      ['cv', analysis], ['interview', evaluation],
    ].map(([kind, result], i) => ({ ...scope, kind, result, createdAt: new Date(Date.now() - (4-i)*86400000) })),
  };
}
function applications(created) {
  return ['Submitted', 'Shortlisted', 'Interview invited'].map((status, i) => {
    const { title, company: employer, location } = jobs[i];
    const createdAt = new Date(+created - (i+1)*86400000);
    return { _id: 'example-' + i, reference: 'DEMO-00' + (i+1), applicationType: 'Fictional', title, employer, location, status, createdAt,
      history: [{ status: 'Submitted', at: createdAt }, ...(i ? [{ status, at: created }] : [])],
      details: { vacancy: { title, employer, location }, applicant: { name: 'Naledi Mokoena', email: 'naledi@example.invalid', profile }, cv: { name: 'Sample CV', text: cv } },
    };
  });
}
module.exports = { cv, conversation, questions, analysis, evaluation, fixtures, applications };
