/** What Next answers for a method a route.ts leaves out: its method list for OPTIONS, 405 for the rest. TanStack would
 *  render a page. HEAD needs nothing here: TanStack already sends it to GET. */
export function otherMethods(...declared: string[]) {
  const allow = [...new Set([...declared, "OPTIONS", ...(declared.includes("GET") ? ["HEAD"] : [])])].sort().join(", ");
  return ({ request }: { request: Request }) =>
    request.method === "OPTIONS" ? new Response(null, { status: 204, headers: { allow } }) : new Response(null, { status: 405 });
}
