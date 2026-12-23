import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { pdfText } from "../helpers/pdf-text";

const pdf = (stream: Buffer) => Buffer.concat([Buffer.from("%PDF-1.3\n1 0 obj\n<<>>\nstream\n"), stream, Buffer.from("\nendstream\n")]);
const content = (word: string) => `[<${Buffer.from(word).toString("hex")}> 0] TJ`;

describe("pdfText", () => {
  it("reads a deflated stream whose last byte is a carriage return", () => {
    // The checksum's last byte depends on the content, so search for a word that ends in 0x0D.
    let word = "";
    for (let i = 0; !word; i++) if (deflateSync(content(`QA ${i}`)).at(-1) === 0x0d) word = `QA ${i}`;
    expect(pdfText(pdf(deflateSync(content(word))))).toContain(word);
  });
});
