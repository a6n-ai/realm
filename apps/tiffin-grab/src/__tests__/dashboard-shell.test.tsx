// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useTimezone } from "@foundry/design-system/timezone-provider";
import { useAppCurrency } from "@/components/app-currency";
import { DashboardShell } from "../components/dashboard-shell";

// Without globals Testing Library does not unmount between tests.
afterEach(cleanup);

function Probe() {
  return <p>{`${useTimezone()} ${useAppCurrency()}`}</p>;
}

describe("DashboardShell", () => {
  it("gives the page the app timezone and currency the Next dashboard layout provides", () => {
    render(
      <DashboardShell timezone="America/Toronto" currency="CAD">
        <Probe />
      </DashboardShell>,
    );
    expect(screen.getByText("America/Toronto CAD")).toBeTruthy();
  });
});
