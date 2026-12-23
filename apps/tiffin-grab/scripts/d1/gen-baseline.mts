// Prints the baseline SQLite migration for db/d1/schema without writing drizzle/ files (the journal comes at cutover).
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { writeFileSync } from "node:fs";
import * as schema from "../../db/d1/schema/index";

const out = process.argv[2];
const statements = await generateSQLiteMigration(await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema));
writeFileSync(out, statements.join("\n--> statement-breakpoint\n"));
console.log(`${statements.length} statements -> ${out}`);
