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

runMigrations()
  .then(() => seedIfEmpty())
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
