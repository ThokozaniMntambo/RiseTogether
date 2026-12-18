require("dotenv").config({
  path: require("node:path").join(__dirname, ".env"),
});
const mongoose = require("mongoose");

async function start() {
  require("./services/environment").validate();
  // Use the host resolver on Render. Optional local SRV workaround only.
  require("./services/environment").configureDns();
  const app = require("./app");
  mongoose.set("bufferCommands", false);
  mongoose.set("maxTimeMS", 10000);
  await mongoose.connect(process.env.MONGODB_URI, {
    ...(process.env.MONGODB_DB_NAME ? { dbName: process.env.MONGODB_DB_NAME } : {}),
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 20000,
  });
  // Await unique indexes before accepting submissions; never drop existing indexes.
  if (process.env.PORTFOLIO_MODE === 'true') {
    await require('./routes/demo').prepare();
  } else await Promise.all(['Vacancy', 'ApplicantCv', 'Application', 'ExternalOpportunity'].map(name => require(`./models/${name}`).init()));
  const server = app.listen(
    process.env.PORT || 5000,
    require("./services/devTestMode").configured() ? "127.0.0.1" : "0.0.0.0",
    () =>
      console.log(
        `RiseTogether API listening on port ${process.env.PORT || 5000}`,
      ),
  );
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  const shutdown = () =>
    server.close(() => mongoose.disconnect().then(() => process.exit(0)));
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
start().catch(() => {
  // Driver errors can contain connection strings/hosts; never print raw errors.
  console.error("Server could not start. Check environment configuration, database access and DNS.");
  process.exit(1);
});
