"use client";
import "@/app/styles/app.css";
import { RootErrorView } from "@/components/landing/root-error-view";

export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <RootErrorView digest={error.digest} reset={reset} />;
}
