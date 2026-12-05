import type { Metadata } from "next";
import { FriendPageView } from "@/components/landing/friend-page-view";
import { pageMetaOf } from "@/lib/landing/meta";
import { friendPageData } from "@/lib/landing/refer.page-data";
import { siteOrgId } from "@/lib/tenant/site-org";
import "@/components/landing/styles/refer.css";

// Personalised per code, so never cached (public-pages.json lists /refer only, not /refer/*).
export const dynamic = "force-dynamic";

type Params = Promise<{ org: string; code: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { text, share } = await friendPageData((await params).code);
  const meta = pageMetaOf(text);
  if (!share) return meta;
  const { title, description, image } = share;
  return {
    ...meta,
    robots: { index: false },
    openGraph: { ...meta.openGraph, title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image.url] },
  };
}

export default async function FriendPage({ params }: { params: Params }) {
  const { org, code } = await params;
  await siteOrgId(org);
  return <FriendPageView data={await friendPageData(code)} />;
}
