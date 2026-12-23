import { db } from "@/db/d1/client";
import { serveFileD1 } from "@/lib/files/serve.d1";

// A secured path is served only with a valid access key, checked against the D1 file registry the uploads write to.
export async function GET(request: Request, { params }: { params: Promise<{ key: string[] }> }): Promise<Response> {
  const { key } = await params;
  return serveFileD1(db, request, key);
}
