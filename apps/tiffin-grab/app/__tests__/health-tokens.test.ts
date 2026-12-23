import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");
const css = readFileSync(join(root, "app", "globals.css"), "utf8");
const site = readFileSync(join(root, "components", "landing", "styles", "health.css"), "utf8");
const lines = css.split("\n");

const PALETTE = ["--hg-field", "--hg-deep", "--hg-ink", "--hg-accent-fill", "--hg-wash"];

const decls = (rule: string) => Object.fromEntries([...rule.slice(rule.indexOf("{")).matchAll(/(--[\w-]+):\s*([^;}]+)/g)].map((m) => [m[1]!, m[2]!.trim()]));
const palette = decls(lines.find((l) => l.startsWith(":root {") && l.includes("--hg-field")) ?? "{}");

const health = lines.filter((l) => l.includes('[data-mode="healthy"]'));
const light = health.filter((l) => l.includes("--primary-foreground: var(--hg-field)")).map(decls);
const dark = health.filter((l) => l.includes("--primary: var(--hg-field)")).map(decls);
const darkGround = decls(health.find((l) => l.startsWith(".dark ") && l.includes("--card:")) ?? "{}");

const EMERALD_700 = "oklch(50.8% 0.118 165.612)";
const EMERALD_400 = "oklch(76.5% 0.177 163.223)";

function resolve(value: string): string {
  const name = value.match(/^var\((--[\w-]+)\)$/)?.[1];
  if (!name) return value;
  if (!palette[name]) throw new Error(`${name} is not in the :root palette`);
  return palette[name];
}

function linear(color: string): number[] {
  const hex = color.match(/^#([0-9a-f]{6})$/i)?.[1];
  if (hex) return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const m = color.match(/^oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)$/);
  if (!m) throw new Error(`cannot read ${color}`);
  const [l, c, h] = m.slice(1).map(Number) as [number, number, number];
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const L = l / 100;
  const l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ].map((v) => Math.min(1, Math.max(0, v)));
}

function contrast(a: string, b: string): number {
  const lum = (c: string) => linear(resolve(c)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const reaches = (min: number, pairs: [string, string, string][]) => {
  for (const [name, fg, bg] of pairs) expect(contrast(fg, bg), name).toBeGreaterThanOrEqual(min);
};

describe("Health theme tokens", () => {
  it("declares the website palette once, for both CSS builds", () => {
    for (const name of PALETTE) {
      expect(palette[name], name).toBeDefined();
      expect(css.split(`${name}:`).length, name).toBe(2);
      expect(site, name).not.toContain(`${name}:`);
    }
  });

  it("paints plum buttons with pistachio words in light, as the site's Start a plan", () => {
    expect(light.length).toBe(2);
    for (const t of light) {
      expect(t["--primary"]).toBe("var(--hg-ink)");
      expect(t["--health-bg"]).toBe("var(--hg-field)");
      expect(t["--brand"]).toBe(EMERALD_700);
      for (const name of ["--primary-text", "--tg-saffron", "--tg-orange", "--c-saffron", "--pill-ink", "--select-tint", "--ring"]) expect(t[name], name).toBe("var(--hg-deep)");
    }
  });

  it("turns over in dark: a plum ground with pistachio as primary", () => {
    expect(dark.length).toBe(1);
    expect(dark[0]!["--health-bg"]).toBe("var(--hg-ink)");
    expect(dark[0]!["--brand"]).toBe(EMERALD_400);
    expect(darkGround["--background"]).toBe("var(--hg-ink)");
  });

  it("leaves the website's body-level tokens on their emerald, and lets the app's rules come after", () => {
    const website = lines.filter((l) => l.includes('[data-site="healthgrab"]') && l.includes("--primary:"));
    expect(website.length).toBe(3);
    for (const rule of website) {
      expect(rule).not.toContain('[data-mode="healthy"]');
      expect(rule).not.toContain("var(--hg-");
    }
    const first = (attr: string) => lines.findIndex((l) => l.includes(attr) && l.includes("--primary:"));
    expect(first('[data-mode="healthy"]')).toBeGreaterThan(lines.lastIndexOf(website[2]!));
  });

  it("grounds the form and the website on the same green", () => {
    expect(palette["--hg-field"]).toBe("#B0E693");
    expect(site).toContain("--hg-t0: #B0E693;");
  });

  it("never fades the order flow to white in light", () => {
    for (const t of light) expect(t["--health-end"]).toMatch(/^#(?!fff)[0-9a-f]{6}$/i);
  });

  it("sets Geist on the Health order flow only", () => {
    const rule = lines.find((l) => l.startsWith('body:has([data-mode="healthy"] .order-flow)') && l.includes("--font-poppins"));
    for (const name of ["--font-poppins", "--font-sans", "--font-heading", "font-family"]) expect(rule).toContain(`${name}: var(--font-geist-sans)`);
    expect(lines.filter((l) => l.includes("--font-poppins: var(--font-geist-sans)"))).toHaveLength(1);
  });

  it("fades the order flow from the Health ground", () => {
    expect(css).toContain('body:has([data-mode="healthy"] .order-flow) { --background: var(--health-end); background: linear-gradient(var(--health-bg), var(--health-end)');
  });

  it("reaches 4.5:1 for text and 3:1 for controls in light", () => {
    for (const t of light) {
      const bg = t["--health-bg"]!;
      const end = t["--health-end"]!;
      reaches(4.5, [
        ["button words", t["--primary-foreground"]!, t["--primary"]!],
        ["button words, hover", t["--primary-foreground"]!, t["--primary-hover"]!],
        ["link on pistachio", t["--primary-text"]!, bg],
        ["link on the pale end", t["--primary-text"]!, end],
        ["muted text on the pale end", t["--muted-foreground"]!, end],
        ["pill on wash", t["--pill-ink"]!, t["--primary-wash"]!],
        ["text on pistachio", "#241F1B", bg],
        ["muted text on pistachio", t["--muted-foreground"]!, bg],
      ]);
      reaches(3, [
        ["button edge", t["--primary"]!, bg],
        ["focus ring", t["--ring"]!, bg],
        ["selected edge", t["--select-tint"]!, bg],
        ["wordmark", t["--brand"]!, bg],
      ]);
    }
  });

  it("reaches 4.5:1 for text and 3:1 for controls in dark", () => {
    const t = dark[0]!;
    const g = darkGround;
    for (const ground of [g["--background"]!, g["--card"]!, g["--muted"]!]) {
      reaches(4.5, [
        ["text", "#F3EFE4", ground],
        ["muted text", g["--muted-foreground"]!, ground],
        ["link", t["--primary-text"]!, ground],
      ]);
      reaches(3, [["focus ring", t["--ring"]!, ground], ["wordmark", t["--brand"]!, ground]]);
    }
    // The mode switch knob is white in both themes, so pistachio cannot draw its leaf.
    reaches(3, [["switch leaf", t["--knob-ink"]!, "#FFFFFF"]]);
    reaches(4.5, [
      ["button words", t["--primary-foreground"]!, t["--primary"]!],
      ["muted text on wash", g["--muted-foreground"]!, t["--primary-wash"]!],
    ]);
  });
});
