const path = require('node:path');
const { parseArgs } = require('node:util');
const dns = require('node:dns');
const mongoose = require('mongoose');
const { authorizeDemoBudget, DemoAuthorizationError } = require('../services/aiUsage');
const { configureDns } = require('../services/environment');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

async function main() {
  let values;
  try {
    ({ values } = parseArgs({ options: {
      'expected-total-usd': { type: 'string' },
      'authorize-total-usd': { type: 'string' },
      reason: { type: 'string' },
    } }));
  } catch {
    // Do not print command-line arguments such as an accidentally pasted secret.
  }
  if (!values?.['expected-total-usd'] || !values['authorize-total-usd'] || !values.reason) {
    console.error('Usage: npm run realtime:authorize-demo -- --expected-total-usd AMOUNT --authorize-total-usd AMOUNT --reason "Approval reason"');
    process.exitCode = 1;
    return;
  }
  try {
    dns.setServers(['8.8.8.8', '8.8.4.4']);
    configureDns();
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000, autoIndex: false, autoCreate: false });
    const result = await authorizeDemoBudget({
      expectedUsd: values['expected-total-usd'],
      totalUsd: values['authorize-total-usd'],
      reason: values.reason,
    });
    console.log(JSON.stringify({ demoBudgetAuthorization: result }, null, 2));
  } catch (error) {
    console.error(error instanceof DemoAuthorizationError
      ? error.message
      : 'Could not confirm the authorization. Check the current demo diagnostics before retrying.');
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

void main();
