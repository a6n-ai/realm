"use client";

import { useEffect, useRef } from "react";

// The living ground behind a Health hero or closing call: a slow field of the section's own colours, drawn on the GPU (vgpu, WebGPU),
// that leans with the pointer and drifts with the scroll. The same pointer position moves the hero's photos in depth
// (--hg-px / --hg-py, read by health.css). Everything here is extra: without WebGPU, with reduced motion, or if the
// GPU fails, the section keeps its CSS ground (which drifts on its own, health.css) and nothing else changes.
// shortcut: the shader is prepared in the browser (the WGSL parser rides in this lazy chunk). With more than one
// shader, move them to .wgsl files and add vgpu's wgslTurbopackRule() to next.config.ts.
const SHADER = /* wgsl */ `
struct Params { time: f32, scroll: f32, aspect: f32, pointer: vec2f, field: vec3f, glow: vec3f, tint: vec3f }
@group(0) @binding(0) var<uniform> params: Params;

fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), u.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn fbm(q: vec2f) -> f32 {
  var p = q;
  var sum = 0.0;
  var amp = 0.5;
  for (var i = 0; i < 4; i++) { sum += amp * noise(p); p = p * 2.03 + vec2f(1.7, 9.2); amp *= 0.5; }
  return sum;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  var p = (uv - 0.5) * vec2f(params.aspect, 1.0) * 1.7;
  p += params.pointer * 0.14;
  p.y += params.scroll * 0.4;
  let t = params.time * 0.07;
  let warp = vec2f(fbm(p * 1.2 + vec2f(t, -t)), fbm(p * 1.2 + vec2f(5.2 - t, 1.3 + t)));
  let glow = fbm(p * 0.9 + warp * 1.5 + vec2f(0.0, t * 0.6));
  let tint = fbm(p * 1.6 - warp + vec2f(3.1, 7.7) - t);
  var col = mix(params.field, params.glow, smoothstep(0.34, 0.74, glow));
  col = mix(col, params.tint, smoothstep(0.52, 0.86, tint) * 0.6);
  return vec4f(col, 1.0);
}
`;

type Rgb = [number, number, number];

/** A CSS colour (any syntax the browser knows, tokens included) as sRGB 0..1, read back from a painted pixel. */
function rgbOf(css: string): Rgb {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [1, 1, 1];
  ctx.fillStyle = css;
  ctx.fillRect(0, 0, 1, 1);
  const [r = 255, g = 255, b = 255] = ctx.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}
const toward = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

export function HeroFx() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    // The section this ground belongs to: a hero, or the closing call.
    const hero = canvas?.parentElement?.parentElement;
    if (!canvas || !hero || matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    // Pointer, eased: where it is heading and where the page has got to.
    const aim = { x: 0, y: 0 };
    const at = { x: 0, y: 0 };
    let raf = 0;
    const ease = () => {
      at.x += (aim.x - at.x) * 0.08;
      at.y += (aim.y - at.y) * 0.08;
      hero.style.setProperty("--hg-px", at.x.toFixed(4));
      hero.style.setProperty("--hg-py", at.y.toFixed(4));
      // Stop once settled, so an idle page does no work.
      raf = Math.abs(aim.x - at.x) + Math.abs(aim.y - at.y) > 0.002 ? requestAnimationFrame(ease) : 0;
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = hero.getBoundingClientRect();
      aim.x = (e.clientX - r.left) / r.width - 0.5;
      aim.y = (e.clientY - r.top) / r.height - 0.5;
      if (!raf) raf = requestAnimationFrame(ease);
    };
    hero.addEventListener("pointermove", onMove, { passive: true });

    let dead = false;
    let teardown = () => {};
    if ("gpu" in navigator) {
      void (async () => {
        try {
          const [{ init, surface, effect, clock, frameLoop }, { prepareShader }] = await Promise.all([import("vgpu"), import("@vgpu/wgsl/prepare")]);
          const gpu = await init();
          if (dead) return gpu.dispose();
          const css = getComputedStyle(hero);
          const field = rgbOf(css.getPropertyValue("--hg-field"));
          const view = surface(gpu, canvas, { dpr: [1, 1.5] });
          const aspect = () => view.size[0] / Math.max(1, view.size[1]);
          const ground = effect(gpu, prepareShader(SHADER, "hero-fx"), {
            set: { params: { time: 0, scroll: 0, aspect: aspect(), pointer: [0, 0], field, glow: toward(field, [1, 1, 1], 0.78), tint: rgbOf(css.getPropertyValue("--hg-accent-fill")) } },
          });
          view.onResize(() => ground.set({ params: { aspect: aspect() } }));
          const time = clock(gpu);
          let loop: { stop: () => void } | null = null;
          const start = () => {
            loop ??= frameLoop(gpu, (frame) => {
              ground.set({ params: { time: time.time, scroll: scrollY / Math.max(1, innerHeight), pointer: [at.x, at.y] } });
              frame.pass(view, ground);
              canvas.dataset.live = "";
            });
          };
          // Only draw while the hero is on screen.
          const seen = new IntersectionObserver(([e]) => { if (e?.isIntersecting) start(); else { loop?.stop(); loop = null; } });
          seen.observe(hero);
          teardown = () => { seen.disconnect(); loop?.stop(); gpu.dispose(); };
          if (dead) teardown();
        } catch {
          // No adapter, a lost device, a shader the driver rejects: the CSS ground is already there.
          delete canvas.dataset.live;
        }
      })();
    }

    return () => {
      dead = true;
      hero.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(raf);
      teardown();
    };
  }, []);

  return <div className="hg-fx" aria-hidden><canvas ref={ref} /></div>;
}
