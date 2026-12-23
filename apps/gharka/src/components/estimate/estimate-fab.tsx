import { EstimateButton } from "./estimate-dialog";

// The spacer lets the last row and the pager scroll clear of the floating button.
export function EstimateFab() {
  return (
    <>
      <div aria-hidden className="h-16" />
      <EstimateButton variant="default" className="fixed right-4 bottom-4 z-40 rounded-full shadow-lg" />
    </>
  );
}
