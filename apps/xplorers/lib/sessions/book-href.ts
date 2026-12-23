/** Signed out goes through login first and lands on the booking page. Pure, so views can import it. */
export function bookHref(publicId: string, signedIn: boolean): string {
  const book = `/me/book?session=${publicId}`;
  return signedIn ? book : `/login?next=${encodeURIComponent(book)}`;
}
