/** Every card payment saves the card for off-session use, so every pay surface says so. */
export function SavedCardNotice() {
  return (
    <p className="text-xs text-muted-foreground">
      By paying, you agree that we save this card and may charge it for renewals you agree to, changes you ask for and amounts you owe, as our{" "}
      {/* A new tab, so the half-filled card form survives. */}
      <a href="/terms" target="_blank" rel="noopener" className="underline underline-offset-4">Terms</a> describe. Remove it any time in your account.
    </p>
  );
}
