import { readFile } from "node:fs/promises";
import type { Plugin } from "vite";

// Next serves these from app/ under their own names; pages and share cards link to them.
const APP_FILES = ["favicon.ico", "opengraph-image.png", "twitter-image.png"];

/** Width and height of a PNG or JPEG, from its own header. */
export function imageSize(file: Buffer): { width: number; height: number } {
  if (file.length > 24 && file.toString("ascii", 12, 16) === "IHDR") return { width: file.readUInt32BE(16), height: file.readUInt32BE(20) };
  if (file.readUInt16BE(0) === 0xffd8) {
    for (let at = 2; at + 9 < file.length; at += 2 + file.readUInt16BE(at + 2)) {
      const marker = file[at + 1]!;
      // A start-of-frame segment holds the size; C4, C8 and CC are tables, not frames.
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: file.readUInt16BE(at + 7), height: file.readUInt16BE(at + 5) };
    }
  }
  throw new Error("not a PNG or JPEG");
}

/** A static image import is `{ src, width, height }`, as Next has it; Vite alone would give only the address. */
export function staticImages(): Plugin {
  return {
    name: "tg-static-images",
    enforce: "pre",
    async generateBundle() {
      if (this.environment.name !== "client") return;
      for (const fileName of APP_FILES) this.emitFile({ type: "asset", fileName, source: await readFile(new URL(`../app/${fileName}`, import.meta.url)) });
    },
    async load(id) {
      if (!/\.(png|jpe?g)$/.test(id) || id.includes("/node_modules/")) return null;
      const { width, height } = imageSize(await readFile(id));
      return `import src from ${JSON.stringify(`${id}?url`)};\nexport default { src, width: ${width}, height: ${height} };`;
    },
  };
}
