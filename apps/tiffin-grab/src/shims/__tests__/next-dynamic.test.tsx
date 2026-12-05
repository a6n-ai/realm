// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import dynamic from "../next-dynamic";

const Hello = ({ name }: { name: string }) => <p>hello {name}</p>;

// Without globals Testing Library does not unmount between tests.
afterEach(cleanup);

describe("next/dynamic shim", () => {
  it("loads a module with a default export and shows the loading state first", async () => {
    const D = dynamic(async () => ({ default: Hello }), { loading: () => <p>loading</p> });
    render(<D name="ann" />);
    expect(screen.getByText("loading")).toBeTruthy();
    expect(await screen.findByText("hello ann")).toBeTruthy();
  });
  it("loads a loader that returns the component itself", async () => {
    const D = dynamic(async () => Hello);
    render(<D name="bo" />);
    expect(await screen.findByText("hello bo")).toBeTruthy();
  });
  it("with ssr false renders nothing until mounted, then the component", async () => {
    const D = dynamic(async () => ({ default: Hello }), { ssr: false });
    render(<D name="cy" />);
    expect(await screen.findByText("hello cy")).toBeTruthy();
  });
});
