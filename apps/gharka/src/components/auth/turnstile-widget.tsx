import { useEffect, useRef } from "react";

type Turnstile = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let script: Promise<void> | undefined;

function loadScript() {
  script ??= new Promise<void>((resolve, reject) => {
    const el = document.createElement("script");
    el.src = SRC;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => {
      script = undefined;
      el.remove();
      reject(new Error("turnstile script failed to load"));
    };
    document.head.appendChild(el);
  });
  return script;
}

// A token works once: the parent changes `key` to get a fresh widget after each submit.
export function TurnstileWidget({ siteKey, onToken, onError }: { siteKey: string; onToken: (token: string) => void; onError: () => void }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let id: string | undefined;
    let gone = false;
    loadScript().then(() => {
      if (gone || !box.current) return;
      id = window.turnstile!.render(box.current, {
        sitekey: siteKey,
        size: "flexible",
        appearance: "interaction-only",
        callback: onToken,
        "expired-callback": () => onToken(""),
        "error-callback": onError,
      });
    }, onError);
    return () => {
      gone = true;
      if (id) window.turnstile?.remove(id);
    };
  }, [siteKey, onToken, onError]);

  return <div ref={box} />;
}
