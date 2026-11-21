const { createHash, randomBytes } = require('node:crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Vacancy = require('../models/Vacancy');

const vacancies = [
  {
    key: 'software', title: 'Junior Software Developer', employer: 'Imbali Pixel Foundry', location: 'Johannesburg', employmentType: 'Full-time', experienceLevel: 'Entry level (0–2 years)',
    description: 'Join a small product team building web tools for community organisations. Work with a mentor to ship accessible features and learn how software moves from a backlog to production.',
    responsibilities: ['Implement and test small features in an existing web application.', 'Review pull requests with a mentor and document fixes.'],
    requirements: 'Diploma or degree in IT or Computer Science, or an equivalent portfolio. Coursework and personal projects count as experience.',
    skills: ['JavaScript', 'React', 'Git', 'REST APIs'],
  },
  {
    key: 'data', title: 'Graduate Data Analyst', employer: 'Moya Lantern Insights', location: 'Sandton', employmentType: 'Graduate Programme', experienceLevel: 'Recent graduate',
    description: 'Help a reporting team turn operational data into clear dashboards. Rotate through data preparation, quality checks and stakeholder reporting.',
    responsibilities: ['Check datasets for missing or inconsistent values.', 'Build dashboards and explain trends in plain language.'],
    requirements: 'Relevant diploma or degree in Statistics, Economics, Information Systems or a related field. Include an example of a data project.',
    skills: ['Excel', 'SQL', 'Power BI', 'Data cleaning'],
  },
  {
    key: 'support', title: 'IT Support Technician', employer: 'Klipberry Deskworks', location: 'Midrand', employmentType: 'Full-time', experienceLevel: 'Entry level (0–2 years)',
    description: 'Support a small office network as part of a first-line service desk. Learn to document issues, triage requests and escalate faults clearly.',
    responsibilities: ['Set up workstations and troubleshoot common connectivity issues.', 'Record incidents, resolutions and escalation notes.'],
    requirements: 'IT support certificate, diploma or equivalent hands-on experience. CompTIA A+ or equivalent training is helpful.',
    skills: ['Windows', 'Microsoft 365', 'Networking basics', 'Ticketing'],
  },
  {
    key: 'frontend', title: 'Frontend Developer Intern', employer: 'Aloe Kite Interface Studio', location: 'Pretoria', employmentType: 'Internship', experienceLevel: 'Student or recent graduate',
    description: 'Turn design mock-ups into responsive web pages with guidance from a frontend mentor. Use browser tools to check usability on common mobile sizes.',
    responsibilities: ['Build responsive components from design mock-ups.', 'Run keyboard and accessibility checks and fix layout issues.'],
    requirements: 'Current or recent study in web development, IT or a related programme. Share a class or personal website project.',
    skills: ['HTML', 'CSS', 'JavaScript', 'Accessibility'],
  },
  {
    key: 'cloud', title: 'Junior Cloud Engineer', employer: 'Fynbos Meridian Cloudworks', location: 'Cape Town', employmentType: 'Full-time', experienceLevel: 'Entry level (0–2 years)',
    description: 'Help a cloud operations team monitor sandbox and test services. Learn infrastructure fundamentals while improving runbooks and deployment checks.',
    responsibilities: ['Monitor test environments and document operational issues.', 'Assist with test deployments and basic infrastructure automation.'],
    requirements: 'IT or engineering diploma, degree or equivalent lab experience. Introductory cloud certification is welcome.',
    skills: ['Linux', 'AWS fundamentals', 'Git', 'Shell scripting'],
  },
  {
    key: 'security', title: 'Cybersecurity Intern', employer: 'Spekboom Bluewatch Lab', location: 'Centurion', employmentType: 'Internship', experienceLevel: 'Student or recent graduate',
    description: 'Support a defensive security team with alert review, asset inventory and incident documentation under supervision.',
    responsibilities: ['Triage simulated alerts with an analyst.', 'Document observations and follow approved escalation procedures.'],
    requirements: 'Current or recent study in IT, networking or information security. Evidence of a defensive lab or coursework is welcome.',
    skills: ['Log analysis', 'Networking fundamentals', 'Incident documentation', 'Linux'],
  },
  {
    key: 'business', title: 'Junior Business Analyst', employer: 'Umber Jacaranda Processes', location: 'Rosebank', employmentType: 'Graduate Programme', experienceLevel: 'Recent graduate',
    description: 'Work with a delivery team to map how users complete everyday tasks. Help translate stakeholder feedback into clear requirements and acceptance criteria.',
    responsibilities: ['Document process maps and workshop outcomes.', 'Draft user stories and help coordinate acceptance testing.'],
    requirements: 'Diploma or degree in Business Analysis, Commerce, IT or Information Systems. A class project demonstrating clear documentation is suitable.',
    skills: ['Process mapping', 'Excel', 'User stories', 'Requirements analysis'],
  },
  {
    key: 'database', title: 'Database Administrator Intern', employer: 'Indigo Tern Data Workshop', location: 'Durban', employmentType: 'Internship', experienceLevel: 'Student or recent graduate',
    description: 'Learn how database teams maintain reliable test environments. Help document changes and verify backups and data quality under a mentor.',
    responsibilities: ['Write read-only queries to check sample datasets.', 'Assist with supervised restore checks in a test environment.'],
    requirements: 'Current or recent study in IT, Computer Science or a related field, with a relational database module or equivalent practical work.',
    skills: ['SQL', 'PostgreSQL basics', 'Data modelling', 'Backup fundamentals'],
  },
];

const demoId = key => createHash('sha256').update(`risetogether-fictional-vacancy-v1:${key}`).digest('hex').slice(0, 24);

async function seedDemoVacancies() {
  if (process.env.NODE_ENV !== 'development') throw new Error('Demo seeding requires development mode.');
  const owner = demoId('owner');
  const email = 'demo-vacancy-admin-v1@example.invalid';
  await User.updateOne({ _id: owner, email, role: 'admin' }, {
    $setOnInsert: { name: 'Fictional RiseTogether Demo Administrator', password: await bcrypt.hash(randomBytes(32).toString('hex'), 12) },
  }, { upsert: true, timestamps: false });

  const createdAt = new Date();
  const deadline = new Date(createdAt.getTime() + 90 * 86400000);
  const result = await Vacancy.bulkWrite(vacancies.map(({ key, ...details }) => ({
    updateOne: {
      filter: { _id: demoId(key), owner, demoSeedKey: key },
      update: { $setOnInsert: { ...details, status: 'active', deadline, createdAt, updatedAt: createdAt, revision: 0, submissionCount: 0 } },
      upsert: true,
      timestamps: false,
    },
  })), { timestamps: false });
  return { inserted: result.upsertedCount, present: result.upsertedCount + result.matchedCount };
}

module.exports = { seedDemoVacancies };

