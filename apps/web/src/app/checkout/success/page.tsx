import { redirect } from "next/navigation";

export const metadata = {
  title: "Checkout",
};

export default async function CheckoutSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string }>;
}) {
  const { session_id } = await searchParams;
  const q = session_id
    ? `?session_id=${encodeURIComponent(session_id)}`
    : "";
  redirect(`/download${q}`);
}
