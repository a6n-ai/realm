import { readFile } from "node:fs/promises";
import type { Plugin } from "vite";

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
    name: "xp-static-images",
    enforce: "pre",
    async load(id) {
      if (!/\.(png|jpe?g)$/.test(id) || id.includes("/node_modules/")) return null;
      const { width, height } = imageSize(await readFile(id));
      return `import src from ${JSON.stringify(`${id}?url`)};\nexport default { src, width: ${width}, height: ${height} };`;
    },
  };
}
