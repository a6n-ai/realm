import { expect, test } from "vitest";
import { MAX_FORM_BYTES, refuseBody } from "../body-limit";

const MULTIPART = "multipart/form-data; boundary=x";
const post = (type: string, length?: number) =>
  new Request("http://app.localhost/_serverFn/x", { method: "POST", headers: { "content-type": type, ...(length === undefined ? {} : { "content-length": String(length) }) }, body: "--x--" });

test("an oversized form POST is refused before its body is read", () => {
  for (const type of [MULTIPART, "Multipart/Form-Data; boundary=x", "application/x-www-form-urlencoded"]) {
    const request = post(type, MAX_FORM_BYTES + 1);
    expect(refuseBody(request)?.status).toBe(413);
    expect(request.bodyUsed).toBe(false);
  }
});

test("a form POST that does not say its length is refused", () => {
  expect(refuseBody(post(MULTIPART))?.status).toBe(411);
});

test("four full-size photos and their thumbnails fit; other requests pass", () => {
  expect(MAX_FORM_BYTES).toBe(23 * 1024 * 1024);
  const photosAndThumbs = 4 * 5 * 1024 * 1024 + 4 * 512 * 1024;
  expect(refuseBody(post(MULTIPART, photosAndThumbs))).toBeNull();
  expect(refuseBody(post(MULTIPART, MAX_FORM_BYTES))).toBeNull();
  expect(refuseBody(post("application/json"))).toBeNull();
  expect(refuseBody(new Request("http://app.localhost/x"))).toBeNull();
});
