import type { TestProject } from "vitest/node";
import {
  applySqlFiles,
  createDatabase,
  dropDatabase,
  migrationFiles,
  schemaFile,
  seedFile,
  testDatabaseAdminUrl,
} from "./database";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

/** One fresh database for the run, set up the way a new Compose volume is: schema, any migrations, seed. */
export default async function setup(project: TestProject) {
  const adminUrl = testDatabaseAdminUrl();
  const database = await createDatabase(adminUrl);
  try {
    await applySqlFiles(database.url, [schemaFile, ...migrationFiles, seedFile]);
  } catch (error) {
    await dropDatabase(adminUrl, database.name);
    throw error;
  }
  project.provide("databaseUrl", database.url);

  return async () => {
    await dropDatabase(adminUrl, database.name);
  };
}
