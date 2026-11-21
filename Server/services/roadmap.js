// A transparent planning template, not AI output or a verified course recommendation.
function generate(target, skills) {
  return { target, skills, createdAt: new Date(), steps: [
    { title: 'Week 1: understand the role', action: `Review three official job descriptions for ${target}. List recurring requirements and compare them with your profile.`, completed: false },
    ...skills.map((skill, index) => ({ title: `Week ${index + 2}: practise ${skill}`, action: `Choose a free introductory resource from an official institution or documentation for ${skill}. Complete an exercise and save evidence of what you learned.`, completed: false })),
    { title: `Week ${skills.length + 2}: demonstrate your learning`, action: 'Build a small project or case study using these skills. Describe your contribution and add truthful evidence to your CV.', completed: false },
    { title: `Week ${skills.length + 3}: prepare to apply`, action: 'Review your CV feedback, practise a text interview and check official entry requirements before applying.', completed: false },
  ] };
}
module.exports = { generate };
