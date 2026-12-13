/** Gharka's email kit: TiffinGrab's structure (apps/tiffin-grab/emails/transactional.tsx) in the Ghar Ka public-site look
 * (split titles, ink pill buttons, soft cream cards, the closing green panel of the home page).
 * Plain strings, inline styles and tables only: email clients ignore <style> and flexbox, and Workers need no react-email. */

export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// src/styles.css brand tokens.
const C = {
  page: "#f7f2e8",
  card: "#ffffff",
  ink: "#182f25",
  muted: "#5f6b62",
  hairline: "#e4ddcd",
  wash: "#f1e7d7",
  brand: "#2b7347",
  tint: "#e4eee3",
  cream: "#f1e7d7",
  onDark: "#dcecdf",
};
const FONT = "Outfit, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const OUTFIT = "https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;600;700&display=swap";

const TABLE = 'role="presentation" cellpadding="0" cellspacing="0"';

export const eyebrow = (s: string) =>
  `<p style="margin:0 0 10px;font-size:12px;line-height:16px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${C.brand}">${esc(s)}</p>`;

/** The site's SplitTitle: a bold lead, then the rest in light. */
export const title = (lead: string, rest: string) =>
  `<p style="margin:0 0 18px;font-size:30px;line-height:36px;letter-spacing:-0.02em;color:${C.ink}"><span style="font-weight:700">${esc(lead)}</span> <span style="font-weight:300">${esc(rest)}</span></p>`;

/** A paragraph; line breaks inside it become <br>. */
export const p = (s: string) =>
  `<p style="margin:0 0 16px;font-size:16px;line-height:24px;color:${C.ink}">${esc(s).replace(/\n/g, "<br>")}</p>`;

export const note = (s: string) => `<p style="margin:20px 0 0;font-size:13px;line-height:20px;color:${C.muted}">${esc(s)}</p>`;

/** A padded table cell renders as a button in Outlook too. */
export function cta(href: string, label: string) {
  const h = esc(href);
  return (
    `<table ${TABLE} style="margin:8px 0 4px"><tr><td style="background-color:${C.ink};border-radius:9999px">` +
    `<a href="${h}" style="display:inline-block;padding:15px 28px;font-size:16px;line-height:22px;font-weight:600;color:${C.cream};text-decoration:none;border-radius:9999px">${esc(label)}</a>` +
    `</td></tr></table>` +
    // Some in-app mail browsers swallow the redirect.
    `<p style="margin:12px 0 0;font-size:12px;line-height:18px;color:${C.muted}">Button not working? Copy this link into your browser:<br>` +
    `<a href="${h}" style="color:${C.muted};word-break:break-all">${h}</a></p>`
  );
}

export const code = (value: string) =>
  `<table ${TABLE} width="100%" style="margin:4px 0 8px"><tr><td align="center" style="background-color:${C.cream};border-radius:16px;padding:20px 12px">` +
  `<p style="margin:0;font-size:34px;line-height:40px;font-weight:700;letter-spacing:0.3em;color:${C.ink};font-variant-numeric:tabular-nums;user-select:all;-webkit-user-select:all">${esc(value)}</p>` +
  `</td></tr></table>`;

export function details(rows: [string, string][]) {
  const cells = rows
    .map(([k, v], i) => {
      const line = i === 0 ? "none" : `1px solid ${C.hairline}`;
      return (
        `<tr><td style="padding:11px 12px 11px 0;white-space:nowrap;font-size:14px;line-height:20px;color:${C.muted};border-top:${line}">${esc(k)}</td>` +
        `<td align="right" style="padding:11px 0;font-size:14px;line-height:20px;font-weight:600;color:${C.ink};font-variant-numeric:tabular-nums;border-top:${line}">${esc(v)}</td></tr>`
      );
    })
    .join("");
  return `<table ${TABLE} width="100%" style="margin:4px 0 20px;background-color:${C.wash};border-radius:16px"><tr><td style="padding:6px 18px"><table ${TABLE} width="100%">${cells}</table></td></tr></table>`;
}

export type Footer = { name: string; lines: string[]; reason: string };

/** The whole document. `preview` is the inbox snippet; `body` is already-escaped HTML from the helpers above. */
export function layout({ preview, brand, body, footer }: { preview: string; brand: string; body: string; footer: Footer }) {
  // The home page's closing panel: brand green, cream text, the site's promise.
  const panel =
    `<table ${TABLE} width="100%" style="background-color:${C.brand};border-radius:32px"><tr><td align="center" style="padding:28px 24px">` +
    `<p style="margin:0 0 6px;font-size:20px;line-height:28px;color:${C.cream}"><span style="font-weight:700">Ghar ka khana,</span> <span style="font-weight:300">delivered daily.</span></p>` +
    `<p style="margin:0;font-size:12px;line-height:16px;letter-spacing:0.08em;text-transform:uppercase;font-weight:600;color:${C.onDark}">Food from home, wherever home is now</p>` +
    `</td></tr></table>`;
  const foot =
    `<p style="margin:0 0 6px;font-size:13px;line-height:20px;color:${C.ink};font-weight:600">${esc(footer.name)}</p>` +
    footer.lines.map((l) => `<p style="margin:0 0 6px;font-size:12px;line-height:18px;color:${C.muted}">${esc(l)}</p>`).join("") +
    `<p style="margin:4px 0 0;font-size:11px;line-height:16px;color:${C.muted}">${esc(footer.reason)}</p>`;
  return (
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><link href="${OUTFIT}" rel="stylesheet"></head>` +
    `<body style="margin:0;padding:32px 12px;background-color:${C.page};font-family:${FONT};color:${C.ink}">` +
    // Hidden inbox snippet.
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preview)}</div>` +
    `<table ${TABLE} width="100%"><tr><td align="center"><table ${TABLE} width="100%" style="max-width:560px">` +
    // The site's wordmark: green, bold, with Gharka's dot.
    `<tr><td style="padding:0 8px 24px;font-size:26px;line-height:30px;font-weight:700;letter-spacing:-0.02em;color:${C.brand}">${esc(brand)}<span style="color:${C.ink}">.</span></td></tr>` +
    `<tr><td style="background-color:${C.card};border-radius:28px;box-shadow:0 12px 32px rgba(24,47,37,0.07);padding:36px 32px 32px">${body}</td></tr>` +
    `<tr><td style="padding:20px 0 0">${panel}</td></tr>` +
    `<tr><td align="center" style="padding:24px 16px 8px">${foot}</td></tr>` +
    `</table></td></tr></table></body></html>`
  );
}
