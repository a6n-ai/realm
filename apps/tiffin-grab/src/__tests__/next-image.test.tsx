import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Image from "../shims/next-image";

const html = (props: Parameters<typeof Image>[0]) => renderToStaticMarkup(<Image {...props} />).replaceAll("&amp;", "&");

describe("next/image in the TanStack build", () => {
  it("asks for a static photo at the size it is shown, and twice that", () => {
    const out = html({ src: "/landing/stock/a.jpg", alt: "a", width: 300, height: 200 });
    expect(out).toContain('srcSet="/_next/image?url=%2Flanding%2Fstock%2Fa.jpg&w=384&q=75 1x, /_next/image?url=%2Flanding%2Fstock%2Fa.jpg&w=640&q=75 2x"');
    expect(out).toContain('src="/_next/image?url=%2Flanding%2Fstock%2Fa.jpg&w=640&q=75"');
  });

  it("offers every width to a photo that fills its box", () => {
    const out = html({ src: "/api/files/public/dish.jpg", alt: "d", fill: true, sizes: "50vw" });
    expect(out).toContain("w=64&q=75 64w");
    expect(out).toContain("w=3840&q=75 3840w");
    expect(out).toContain('sizes="50vw"');
  });

  it("resizes an imported picture", () => {
    expect(html({ src: { src: "/assets/tiffin-abc.png", width: 900, height: 652 }, alt: "t" })).toContain("url=%2Fassets%2Ftiffin-abc.png&w=1080");
  });

  it.each(["/api/files/payments/proof.jpg?ak=token", "/brand/logo.svg", "https://example.com/a.jpg", "data:image/png;base64,AA", "/uploads/a.jpg"])("leaves %s as it is", (src) => {
    const out = html({ src, alt: "x", width: 100, height: 100 });
    expect(out).not.toContain("_next/image");
    expect(out).toContain(`src="${src}"`);
  });

  it("leaves a picture marked unoptimized", () => {
    expect(html({ src: "/landing/a.jpg", alt: "x", width: 100, height: 100, unoptimized: true })).not.toContain("_next/image");
  });
});
