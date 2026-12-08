import { notFound } from "next/navigation";
import { requireCustomerSession } from "@/lib/account/customer";
import { payPageData } from "@/lib/payments/pay.page-data";
import { PayForm } from "./pay-form";

export default async function PayPage({
  params,
  searchParams,
}: {
  params: Promise<{ paymentId: string }>;
  searchParams: Promise<{ return?: string }>;
}) {
  const { paymentId } = await params;
  const session = await requireCustomerSession(`/me/pay/${paymentId}`);
  const data = await payPageData(session.user.id, paymentId, (await searchParams).return === "1");
  if (!data) notFound();
  return <PayForm {...data} />;
}
