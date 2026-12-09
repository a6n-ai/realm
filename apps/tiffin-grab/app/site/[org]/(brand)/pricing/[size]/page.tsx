import type { Metadata } from "@/lib/web/metadata";
import { notFound } from "@/lib/web/navigation";
import { cache } from "react";
import { SizePageView } from "@/components/landing/size-page-view";
import { pageMetaOf } from "@/lib/landing/meta";
import { sizePageData } from "@/lib/landing/size.page-data";
import "@/components/landing/styles/pricing.css";

export const revalidate = 300;
export const dynamic = "error";

// Nothing renders at build time (CI has no DB); each size is rendered on first visit, then cached.
export function generateStaticParams() {
  return [];
}

type Params = { params: Promise<{ org: string; size: string }> };

const load = cache(sizePageData);

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const found = await load((await params).size);
  return found ? pageMetaOf(found.text) : {};
}

export default async function MealSizePage({ params }: Params) {
  const found = await load((await params).size);
  if (!found) notFound();
  const { key, text: _text, ...data } = found;
  return <SizePageView sizeKey={key} {...data} />;
}
