import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLearner } from "@/lib/courses/auth";
import { CheckoutStatus } from "./CheckoutStatus";

export const metadata: Metadata = { title: "Payment", robots: { index: false } };

type Props = { params: Promise<{ orderId: string }> };

export default async function CheckoutPage({ params }: Props) {
  const { orderId } = await params;
  const learner = await getLearner();
  if (!learner) redirect(`/courses/login?next=${encodeURIComponent(`/courses/checkout/${orderId}`)}`);
  return <CheckoutStatus orderId={orderId} />;
}
