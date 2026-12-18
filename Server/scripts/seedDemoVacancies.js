require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const environment = require('../services/environment');

async function main() {
  if (process.env.NODE_ENV !== 'development' || process.argv[2] !== '--confirm-development') {
    console.error('Set NODE_ENV=development and pass --confirm-development after checking MONGODB_URI.');
    process.exitCode = 1;
    return;
  }
  environment.validate();
  environment.configureDns();
  await mongoose.connect(process.env.MONGODB_URI, { ...require('../services/environment').databaseOptions(), serverSelectionTimeoutMS: 10000, socketTimeoutMS: 15000 });
  const { inserted, present } = await require('../services/demoVacancies').seedDemoVacancies();
  console.log(`Development database ${mongoose.connection.name}: inserted ${inserted}, demo vacancies present ${present}.`);
}

main().catch(error => {
  console.error(`Seed failed (${error.name}). Check the development MongoDB connection and permissions.`);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());

