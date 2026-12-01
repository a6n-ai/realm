import postgres from "postgres";
import { assertDisposableDb } from "../db/disposable-db";

// Local workerd has no Hyperdrive pool and never releases some connections the browser's requests
// open; without a server-side timeout Postgres runs out of clients after about 30 pages.
export default async function previewDb() {
  const url = assertDisposableDb(process.env.DATABASE_URL);
  const name = new URL(url).pathname.slice(1);
  const set = async (value: string) => {
    const client = postgres(url, { max: 1 });
    try {
      await client`alter database ${client(name)} set idle_session_timeout = ${client.unsafe(value)}`;
    } finally {
      await client.end();
    }
  };
  await set("'10s'");
  // Teardown: the `db` tests may use the same database and must not inherit it.
  return () => set("default");
}
