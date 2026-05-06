import app from "./app";
import { seedIfEmpty } from "./seed";
import { seedKpiTemplatesIfEmpty } from "./seedKpiTemplates";
import { runMigrations } from "./migrations";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const seedingEnabled = process.env["ENABLE_BOOTSTRAP_SEED"] === "true";
const isProduction = process.env["NODE_ENV"] === "production";

if (seedingEnabled && isProduction) {
  console.error(
    "FATAL: ENABLE_BOOTSTRAP_SEED=true is not allowed in production (NODE_ENV=production). " +
    "Bootstrap seeding creates hard-coded demo accounts and must never run against a production database. " +
    "Unset ENABLE_BOOTSTRAP_SEED and restart the server."
  );
  process.exit(1);
}

if (seedingEnabled) {
  console.warn(
    "WARNING: ENABLE_BOOTSTRAP_SEED is set. Hard-coded demo accounts will be created if the database is empty. Do not use this in production."
  );
}

runMigrations()
  .then(() => seedingEnabled ? seedIfEmpty() : Promise.resolve())
  .then(() => seedKpiTemplatesIfEmpty())
  .then(() => {
    app.listen(port, () => {
      console.log(`Server listening on port ${port}`);
    });
  })
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  });
