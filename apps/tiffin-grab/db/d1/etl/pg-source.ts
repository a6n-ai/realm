import postgres from "postgres";
import type { PgColumn, Source } from "./core";

/** Reads one consistent snapshot: every query runs in a single read-only repeatable-read transaction. */
export async function openPgSource(url: string): Promise<{ source: Source; close(): Promise<void> }> {
  const client = postgres(url, { max: 1, ssl: /sslmode=/.test(url) ? undefined : "require", connection: { default_transaction_read_only: true }, onnotice: () => {} });
  await client`begin isolation level repeatable read read only`;
  const cache = new Map<string, PgColumn[] | null>();

  const columns = async (table: string): Promise<PgColumn[] | null> => {
    if (cache.has(table)) return cache.get(table)!;
    const rows = await client<{ column_name: string; data_type: string }[]>`
      select column_name, data_type from information_schema.columns
      where table_schema = current_schema() and table_name = ${table} order by ordinal_position`;
    const cols = rows.length ? rows.map((r) => ({ name: r.column_name, type: r.data_type })) : null;
    cache.set(table, cols);
    return cols;
  };

  // `date` has no instant: the driver would turn it into a Date at UTC midnight, so read it as its own text.
  const select = async (table: string, cols: string[]) => {
    // a postgres.js fragment is thenable, so wrap it or `await` would run it

    const types = new Map((await columns(table))?.map((c) => [c.name, c.type]));
    return { list: cols.map((c) => (types.get(c) === "date" ? client`${client(c)}::text as ${client(c)}` : client(c))).reduce((a, b) => client`${a}, ${b}`) };
  };

  const source: Source = {
    columns,
    async ids(table, keyColumn) {
      const hasPublic = (await columns(table))?.some((c) => c.name === "public_id");
      const rows = hasPublic
        ? await client`select ${client(keyColumn)}::text as id, public_id as "publicId" from ${client(table)}`
        : await client`select ${client(keyColumn)}::text as id, null::text as "publicId" from ${client(table)}`;
      return rows.map((r) => ({ id: r.id as string, publicId: r.publicId as string | null }));
    },
    rows(table, cols) {
      return (async function* () {
        const cursor = client`select ${(await select(table, cols)).list} from ${client(table)}`.cursor(1000);
        for await (const batch of cursor) yield batch as Record<string, unknown>[];
      })();
    },
    async sample(table, cols, keyColumn, n) {
      return (await client`select ${(await select(table, cols)).list} from ${client(table)} order by md5(${client(keyColumn)}::text) limit ${n}`) as unknown as Record<string, unknown>[];
    },
    async aggregates(table, sumColumns) {
      const sums = sumColumns.map((c) => client`coalesce(sum(${client(c)}), 0)::text as ${client(c)}`);
      const select = sums.length ? client`, ${sums.flatMap((s, i) => (i ? [client`, `, s] : [s]))}` : client``;
      const [row] = await client`select count(*)::int as n ${select} from ${client(table)}`;
      return { count: Number(row!.n), sums: Object.fromEntries(sumColumns.map((c) => [c, String(row![c])])) };
    },
  };
  return { source, close: async () => { await client`rollback`; await client.end(); } };
}
