// Server-only database helper: Postgres when DATABASE_URL is set, PGlite locally.
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
const published = (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
const cache = globalThis;

export async function sql(text, params = []) {
  if (databaseUrl !== "") {
    cache.__cccDbPool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
    return (await cache.__cccDbPool.query(text, params)).rows;
  }
  const building = process.env.npm_lifecycle_event === "build";
  if (published && !building && !(process.env.DATA_DIR?.trim())) {
    throw new Error("DATABASE_URL is not set: declare the database in cursor-app.json and publish again");
  }
  cache.__cccDbLocal ??= startLocal().catch((error) => {
    cache.__cccDbLocal = undefined;
    throw error;
  });
  return (await (await cache.__cccDbLocal).query(text, params)).rows;
}

async function startLocal() {
  const dir = process.env.DATA_DIR?.trim() || (process.env.NODE_ENV === "production" ? undefined : ".pglite");
  const db = new PGlite(dir);
  try {
    await db.exec("create table if not exists schema_migrations (name text primary key)");
    const done = new Set(
      (await db.query("select name from schema_migrations")).rows.map((r) => r.name),
    );
    const files = (await readdir("migrations").catch(() => [])).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files.filter((f) => !done.has(f))) {
      const migration = await readFile(`migrations/${file}`, "utf8");
      await db.transaction(async (tx) => {
        await tx.exec(migration);
        await tx.query("insert into schema_migrations (name) values ($1)", [file]);
      });
    }
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}
