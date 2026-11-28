import { notFound } from "next/navigation";
import { MockPay } from "./MockPay";

type Props = { params: Promise<{ orderId: string }> };

/** Development stand-in for the HDFC payment page (COURSE_PAYMENT_PROVIDER=mock). */
export default async function MockPayPage({ params }: Props) {
  if (process.env.NODE_ENV === "production") notFound();
  const { orderId } = await params;
  return <MockPay orderId={orderId} />;
}
