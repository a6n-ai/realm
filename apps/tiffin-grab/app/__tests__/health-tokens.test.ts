import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "..", "globals.css"), "utf8");
const rules = css.split("\n").filter((l) => /\[data-mode="healthy"\]/.test(l) && /--primary:/.test(l));
const light = rules.filter((l) => l.includes("--primary-foreground: oklch(100% 0 0)"));
const dark = rules.filter((l) => !l.includes("--primary-foreground: oklch(100% 0 0)"));

const EMERALD_700 = "oklch(50.8% 0.118 165.612)";
const EMERALD_800 = "oklch(43.2% 0.095 166.913)";

function token(rule: string, name: string): string {
  const m = rule.match(new RegExp(`${name}: (oklch\\([^)]*\\))`));
  if (!m) throw new Error(`${name} missing`);
  return m[1]!;
}

function luminance(oklch: string): number {
  const [l, c, h] = oklch.match(/oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)/)!.slice(1).map(Number) as [number, number, number];
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const L = l / 100;
  const l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ].map((v) => Math.min(1, Math.max(0, v)));
  return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe("Health theme tokens", () => {
  it("declares the Health background and the order-flow scope", () => {
    expect(css).toContain("--health-bg");
    expect(css).toContain("--health-lime");
    expect(css).toContain('body:has([data-mode="healthy"] .order-flow)');
  });

  it("uses the darker green in the light Health blocks", () => {
    expect(light.length).toBeGreaterThanOrEqual(2);
    for (const rule of light) {
      expect(rule).toContain(`--primary: ${EMERALD_700}`);
      expect(rule).toContain(`--primary-hover: ${EMERALD_800}`);
      expect(rule).toContain(`--pill-ink: ${EMERALD_800}`);
      expect(rule).not.toContain("--primary: oklch(59.6% 0.145 163.225)");
    }
  });

  it("keeps the dark Health primaries", () => {
    expect(dark.length).toBeGreaterThanOrEqual(1);
    for (const rule of dark) expect(rule).toContain("--primary: oklch(76.5% 0.177 163.223)");
  });

  it("reaches 4.5:1 for normal text, light and dark", () => {
    for (const rule of light) {
      const bg = token(rule, "--health-bg");
      expect(contrast("oklch(100% 0 0)", token(rule, "--primary"))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token(rule, "--primary-text"), bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token(rule, "--pill-ink"), bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token(rule, "--primary-hover"), bg)).toBeGreaterThanOrEqual(4.5);
    }
    for (const rule of dark) {
      const bg = token(rule, "--health-bg");
      expect(contrast(token(rule, "--primary-text"), bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token(rule, "--primary"), bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
