import { useEffect, useRef } from "react";

/**
 * One-time scroll reveals. The server HTML is fully visible: GSAP loads after paint and only
 * prepares what is still below the screen, so nothing the visitor can see blinks.
 */
export function useScrollReveals() {
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    let revert: (() => void) | undefined;
    let gone = false;
    void Promise.all([import("gsap"), import("gsap/ScrollTrigger")]).then(([{ gsap }, { ScrollTrigger }]) => {
      const scope = root.current;
      if (gone || !scope) return;
      gsap.registerPlugin(ScrollTrigger);
      const media = gsap.matchMedia(scope);
      media.add("(prefers-reduced-motion: no-preference)", () => {
        const waiting = (name: string) => {
          const el = scope.querySelector<HTMLElement>(`[data-reveal="${name}"]`);
          return el && el.getBoundingClientRect().top > window.innerHeight ? el : null;
        };
        const once = (trigger: Element) => ({ trigger, start: "top 80%", once: true });
        const plates = waiting("plates");
        // The image, not [data-plate]: that box carries the hover turn.
        if (plates) gsap.from(plates.querySelectorAll("[data-plate] img"), { rotation: -35, scale: 0.8, opacity: 0, duration: 0.7, ease: "power3.out", stagger: 0.08, scrollTrigger: once(plates) });
        const dishes = waiting("dishes");
        if (dishes) {
          gsap.from(dishes.children, { y: 36, opacity: 0, duration: 0.6, ease: "power3.out", stagger: 0.1, scrollTrigger: once(dishes) });
          gsap.from(dishes.querySelectorAll("[data-plate] img"), { rotation: -90, scale: 0.7, duration: 0.9, ease: "power3.out", stagger: 0.1, scrollTrigger: once(dishes) });
        }
        const steps = waiting("steps");
        if (steps) gsap.from(steps.children, { y: 20, opacity: 0, duration: 0.5, ease: "power3.out", stagger: 0.12, scrollTrigger: once(steps) });
        const turn = waiting("turn");
        const dish = turn?.querySelector("img");
        if (dish) gsap.from(dish, { rotation: -40, ease: "none", scrollTrigger: { trigger: turn, start: "top bottom", end: "center 60%", scrub: 0.5 } });
      });
      revert = () => media.revert();
    })
    // No GSAP chunk means no reveals; the page is already complete without them.
    .catch(() => {});
    return () => {
      gone = true;
      revert?.();
    };
  }, []);
  return root;
}
