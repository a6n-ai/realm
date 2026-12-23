import { inflateSync } from "node:zlib";

/** The text of a react-pdf document set in a standard font: its deflated content streams hold hex strings. */
export function pdfText(bytes: Buffer): string {
  let text = "";
  for (const [, stream] of bytes.toString("latin1").matchAll(/stream\r?\n([\s\S]*?)\nendstream/g)) {
    let content: string;
    try {
      content = inflateSync(Buffer.from(stream!, "latin1")).toString("latin1");
    } catch {
      continue;
    }
    for (const [, run] of content.matchAll(/\[([^\]]*)\]\s*TJ/g)) text += `${[...run!.matchAll(/<([0-9a-fA-F]*)>/g)].map((h) => Buffer.from(h[1]!, "hex").toString("latin1")).join("")}\n`;
  }
  return text;
}
