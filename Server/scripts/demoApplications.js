// Explicit local demo. Each run uses a fresh MongoDB database and fictional data.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const { randomBytes } = require('node:crypto');
const { existsSync } = require('node:fs');
const { resolve } = require('node:path');
const express = require('express');
const mongoose = require('mongoose');
const environment = require('../services/environment');
let stage = 'configuration';

async function main() {
  const database = `risetogether_demo_${randomBytes(8).toString('hex')}`;
  const client = resolve(__dirname, '../../Client/dist');
  const index = resolve(client, 'index.html');
  const url = 'http://127.0.0.1:5187';
  if (!existsSync(index)) {
    console.error('Build the frontend first with npm --prefix Client run build.');
    process.exitCode = 1;
    return;
  }
  Object.assign(process.env, {
    NODE_ENV: 'development',
    CLIENT_ORIGIN: url,
    TRUST_PROXY_HOPS: '0',
    JWT_SECRET: randomBytes(32).toString('hex'),
    APPLICATION_DATA_KEY: randomBytes(32).toString('base64'),
    OPENAI_API_KEY: '',
    AI_DEV_TEST_MODE: 'false',
    JOBS_PROVIDER: 'demo',
  });
  process.env.DNS_SERVERS ||= '8.8.8.8,8.8.4.4';
  environment.validate();
  environment.configureDns();
  const app = require('../app');
  stage = 'MongoDB connection';
  await mongoose.connect(process.env.MONGODB_URI, { dbName: database, serverSelectionTimeoutMS: 10000, socketTimeoutMS: 15000 });
  stage = 'replica-set check';
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid') throw new Error('Transaction support required');
  stage = 'isolated database and indexes';
  await Promise.all(['User', 'Vacancy', 'ApplicantCv', 'Application', 'ExternalOpportunity'].map(name => require(`../models/${name}`).init()));
  stage = 'fictional records';
  const { present } = await require('../services/demoVacancies').seedDemoVacancies();
  const demo = express();
  demo.use((_req, res, next) => {
    res.setHeader('X-RiseTogether-Demo', database);
    next();
  });
  demo.use(app);
  demo.use(express.static(client));
  demo.get(/.*/, (_req, res) => res.sendFile(index));
  stage = 'loopback port 5187';
  await new Promise((resolve, reject) => {
    demo.listen(5187, '127.0.0.1', resolve).once('error', reject);
  });
  console.log(`Demo ready at ${url} with ${present} vacancies. Isolated MongoDB database: ${database}`);
  console.log('Register a fictional student before applying.');
}

main().catch(async error => {
  const code = /^[A-Z0-9_]+$/.test(String(error.code)) ? ` (${error.code})` : '';
  console.error(`Demo could not start during ${stage}${code}. Check MongoDB access, database creation permissions, replica-set support and port 5187.`);
  process.exitCode = 1;
  await mongoose.disconnect();
});
