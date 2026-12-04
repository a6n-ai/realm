import { createServerFn } from "@tanstack/react-start";
import { notFound } from "next/navigation";
import { z } from "zod";
import { inquiryDetailData } from "@/lib/inquiries/inquiry-detail.page-data";
import { inquiriesPageData, inquiryImportSources } from "@/lib/inquiries/inquiries-list.page-data";
import { guard } from "./guarded";

// The URL's query, as plain strings (see src/search.ts).
const query = (raw: unknown) => z.record(z.string(), z.string().optional()).parse(raw);

export const loadInquiries = createServerFn({ method: "GET" })
  .validator(query)
  .handler(async ({ data }) => {
    await guard({ inquiry: ["read"] });
    return inquiriesPageData(data);
  });

export const loadInquiryImport = createServerFn({ method: "GET" }).handler(async () => {
  await guard({ inquiry: ["import"] });
  return inquiryImportSources();
});

export const loadInquiry = createServerFn({ method: "GET" })
  .validator((raw: unknown) => z.string().parse(raw))
  .handler(async ({ data }) => {
    await guard({ inquiry: ["read"] });
    const detail = await inquiryDetailData(data);
    if (!detail) notFound();
    return detail;
  });
