/** Matches Next for a method a route leaves out; TanStack would render a page. HEAD already goes to GET. */
export function otherMethods(...declared: string[]) {
  const allow = [...new Set([...declared, "OPTIONS", ...(declared.includes("GET") ? ["HEAD"] : [])])].sort().join(", ");
  return ({ request }: { request: Request }) =>
    request.method === "OPTIONS" ? new Response(null, { status: 204, headers: { allow } }) : new Response(null, { status: 405 });
}
