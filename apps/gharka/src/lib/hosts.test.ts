import { expect, test } from "vitest";
import { isAppHost, refusedOnPublicHost, toInternal, toPublic } from "./hosts";

const u = (s: string) => new URL(s);

test("app host is the one that starts with app.", () => {
  expect(isAppHost("app.localhost")).toBe(true);
  expect(isAppHost("localhost")).toBe(false);
  expect(isAppHost("apps.example.com")).toBe(false);
});

test("app host paths gain /app on the way in", () => {
  expect(toInternal(u("http://app.localhost/login")).pathname).toBe("/app/login");
  expect(toInternal(u("http://app.localhost/")).pathname).toBe("/app/");
  expect(toInternal(u("http://app.localhost/login?next=%2F#top")).href).toBe("http://app.localhost/app/login?next=%2F#top");
  expect(toInternal(u("http://localhost/about")).pathname).toBe("/about");
});

test.each(["/api/auth/get-session", "/_serverFn/abc", "/assets/x.js", "/robots.txt", "/sitemap.xml", "/@vite/client", "/src/styles.css", "/node_modules/x.js"])(
  "%s is never rewritten",
  (path) => {
    expect(toInternal(u(`http://app.localhost${path}`)).pathname).toBe(path);
  },
);

test("app host paths lose /app on the way out", () => {
  expect(toPublic(u("http://app.localhost/app/login")).pathname).toBe("/login");
  expect(toPublic(u("http://app.localhost/app")).pathname).toBe("/");
  expect(toPublic(u("http://app.localhost/apples")).pathname).toBe("/apples");
  expect(toPublic(u("http://localhost/app/login")).pathname).toBe("/app/login");
});

test("the public host refuses the app and auth", () => {
  expect(refusedOnPublicHost(u("http://localhost/app"))).toBe(true);
  expect(refusedOnPublicHost(u("http://localhost/app/login"))).toBe(true);
  expect(refusedOnPublicHost(u("http://localhost/api/auth/sign-in/email"))).toBe(true);
  expect(refusedOnPublicHost(u("http://localhost/api/health"))).toBe(false);
  // A customer signs in from the stepper with the emailed code; nothing else of auth.
  expect(refusedOnPublicHost(u("http://localhost/api/auth/email-otp/send-verification-otp"))).toBe(false);
  expect(refusedOnPublicHost(u("http://localhost/api/auth/sign-in/email-otp"))).toBe(false);
  expect(refusedOnPublicHost(u("http://localhost/api/auth/sign-in/email-otp/x"))).toBe(true);
  expect(refusedOnPublicHost(u("http://localhost/api/auth/sign-out"))).toBe(true);
  expect(refusedOnPublicHost(u("http://localhost/api/auth/organization/list"))).toBe(true);
  expect(refusedOnPublicHost(u("http://localhost/apples"))).toBe(false);
  expect(refusedOnPublicHost(u("http://app.localhost/api/auth/get-session"))).toBe(false);
});

// The router matches case-insensitively and decodes the path, so these spellings reach the same routes.
test.each(["/APP/login", "/%61pp/login", "//app/login", "/API/Auth/sign-in/email", "/api//auth/sign-in/email", "/api/%61uth/x"])(
  "the public host refuses the spelling %s",
  (path) => {
    expect(refusedOnPublicHost(u(`http://localhost${path}`))).toBe(true);
  },
);
