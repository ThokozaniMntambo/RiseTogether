// Fictional teaching data only. No employers or vacancies are verified.
const rows = [
  ['Junior Software Developer', 'Example Baobab Software', 'Johannesburg', 'Full-time', 'Entry-level', ['JavaScript', 'Node.js', 'Git']],
  ['Graduate Software Engineer', 'Example Ubuntu Systems', 'Cape Town', 'Graduate programme', 'Graduate', ['Java', 'SQL', 'Testing']],
  ['Junior Data Analyst', 'Example Karoo Insights', 'Pretoria', 'Full-time', 'Entry-level', ['SQL', 'Excel', 'Power BI']],
  ['IT Support Technician', 'Example Protea Technology', 'Durban', 'Full-time', 'Entry-level', ['Windows', 'Networking', 'Troubleshooting']],
  ['Cloud Support Associate', 'Example Highveld Cloud', 'Johannesburg', 'Full-time', 'Entry-level', ['Linux', 'Cloud fundamentals', 'Networking']],
  ['Data Engineering Intern', 'Example Fynbos Data', 'Cape Town', 'Internship', 'Student / Intern', ['Python', 'SQL', 'ETL']],
  ['Junior Web Developer', 'Example Coastal Web', 'Gqeberha', 'Contract', 'Entry-level', ['HTML', 'CSS', 'React']],
  ['Software Testing Intern', 'Example Acacia Quality', 'Pretoria', 'Internship', 'Student / Intern', ['Testing', 'Git', 'Documentation']],
  ['Graduate Cybersecurity Analyst', 'Example Sentinel Lab', 'Johannesburg', 'Graduate programme', 'Graduate', ['Security fundamentals', 'Linux', 'Networking']],
  ['Junior UX Developer', 'Example Mosaic Digital', 'Cape Town', 'Part-time', 'Entry-level', ['Figma', 'HTML', 'Accessibility']],
  ['IT Service Desk Intern', 'Example Savanna Support', 'Bloemfontein', 'Internship', 'Student / Intern', ['Customer service', 'Windows', 'Documentation']],
  ['Graduate Business Analyst', 'Example Indigo Solutions', 'Durban', 'Graduate programme', 'Graduate', ['Requirements gathering', 'SQL', 'Communication']],
  ['Junior Mobile Developer', 'Example Marula Apps', 'Remote (South Africa)', 'Contract', 'Entry-level', ['React Native', 'JavaScript', 'Git']],
  ['Junior Python Developer', 'Example Lowveld Software', 'Mbombela', 'Full-time', 'Entry-level', ['Python', 'REST APIs', 'SQL']],
  ['Web Development Intern', 'Example Namaqua Studio', 'Remote (South Africa)', 'Internship', 'Student / Intern', ['HTML', 'CSS', 'JavaScript']],
  ['Part-time IT Lab Assistant', 'Example Campus Computing', 'Polokwane', 'Part-time', 'Student / Intern', ['Hardware', 'Troubleshooting', 'Communication']],
  ['Junior Database Administrator', 'Example Cedar Data', 'Centurion', 'Full-time', 'Entry-level', ['SQL', 'Backups', 'Linux']],
  ['Graduate DevOps Engineer', 'Example Kalahari Platforms', 'Cape Town', 'Graduate programme', 'Graduate', ['Linux', 'Git', 'CI/CD']],
];
const jobs = rows.map(([title, company, location, employmentType, experienceLevel, skills], index) => ({
  id: `demo-${index + 1}`, title, company, location, employmentType, experienceLevel, skills,
  source: 'demo', applicationUrl: null,
  summary: `Practise exploring a ${title.toLowerCase()} role using ${skills.slice(0, 2).join(' and ')} in a supportive technology team.`,
  description: `This fictional ${title.toLowerCase()} opportunity illustrates the responsibilities of an early-career technology professional. Work with a mentor to investigate requirements, solve practical problems and document your work. Take part in team discussions, test your solutions and communicate progress. Build confidence through structured feedback and small, well-defined projects. This is demonstration content and does not represent an actual employer or vacancy.`,
  qualifications: ['Relevant IT diploma or degree, in progress or completed, or equivalent project-based learning.', `Practical coursework or a portfolio demonstrating ${skills[0]}.`, 'Willingness to learn, collaborate and communicate clearly.'],
}));
function search(filters = {}) {
  const keyword = (filters.q || '').trim().toLowerCase();
  return jobs.filter(job => (!keyword || [job.title, job.company, job.summary, ...job.skills].join(' ').toLowerCase().includes(keyword)) &&
    ['location', 'employmentType', 'experienceLevel'].every(key => !filters[key] || job[key] === filters[key]));
}
const options = Object.fromEntries(['location', 'employmentType', 'experienceLevel'].map(key => [key, [...new Set(jobs.map(job => job[key]))].sort()]));
module.exports = { jobs, search, options };
