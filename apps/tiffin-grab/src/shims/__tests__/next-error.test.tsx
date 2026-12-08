// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const invalidate = vi.fn(async () => {});
vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ invalidate }) }));

const { catchError } = await import("../next-error");

afterEach(cleanup);

describe("catchError", () => {
  let broken = true;
  const Child = () => {
    if (broken) throw new Error("boom");
    return <p>numbers</p>;
  };
  const Boundary = catchError((_props: object, { retry }) => <button onClick={() => retry()}>Retry</button>);

  it("shows the fallback, and retry reloads the data before trying the children again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    broken = true;
    render(
      <Boundary>
        <Child />
      </Boundary>,
    );
    broken = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByText("numbers")).toBeTruthy());
    expect(invalidate).toHaveBeenCalledOnce();
  });
});
