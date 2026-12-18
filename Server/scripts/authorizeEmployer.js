// Operator-only provisioning. Never run automatically at startup or expose as an API.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const d = require('../services/applicationData');
async function main() {
  const [userId, role, employerName = ''] = process.argv.slice(2);
  if (!d.id(userId) || !['seeker', 'employer', 'admin'].includes(role) || (role === 'employer' && !d.text(employerName, 2, 120))) throw new Error('Invalid provisioning arguments');
  require('../services/environment').validate();
  require('../services/environment').configureDns();
  await mongoose.connect(process.env.MONGODB_URI, { ...require('../services/environment').databaseOptions(), serverSelectionTimeoutMS: 10000 });
  const user = await require('../models/User').findById(userId);
  if (!user) throw new Error('Account not found');
  user.role = role; user.employerName = role === 'employer' ? employerName.trim() : '';
  user.sessionVersion = (user.sessionVersion || 0) + 1;
  await user.save();
  console.log('Verified account role updated; previous sessions revoked. The account must sign in again.');
}
main().catch(() => { console.error('Role provisioning failed. Check arguments and private database configuration.'); process.exitCode = 1; }).finally(() => mongoose.disconnect());
