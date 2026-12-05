// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import Image from "../next-image";

// Without globals Testing Library does not unmount between tests.
afterEach(cleanup);

describe("next/image shim", () => {
  it("renders an img, dropping Next-only props", () => {
    const { container } = render(<Image src="/a.png" alt="a" width={10} height={20} priority quality={70} unoptimized />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/a.png");
    expect(img.getAttribute("loading")).toBe("eager");
    expect(img.hasAttribute("quality")).toBe(false);
    expect(img.hasAttribute("unoptimized")).toBe(false);
  });
  it("accepts a static import object and fills its parent", () => {
    const { container } = render(<Image src={{ src: "/b.png" }} alt="" fill />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/b.png");
    expect(img.style.position).toBe("absolute");
    expect(img.getAttribute("loading")).toBe("lazy");
  });
});
