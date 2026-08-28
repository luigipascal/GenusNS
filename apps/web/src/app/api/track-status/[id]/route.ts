import { NextResponse } from "next/server";
import { trackPublishStatus } from "@/lib/publish";
import { speciesOffer } from "@/lib/products";
import { smartLinkFor } from "@/lib/smartlinks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const status = await trackPublishStatus(id);
  const offer = await speciesOffer(status.id);
  const smartLink = await smartLinkFor(status.id);
  if (offer.hasGenome && !offer.hasMaster) {
    console.warn(
      `[products] ${offer.id}: genome pack present, master audio missing — hide master SKU`,
    );
  }
  return NextResponse.json({
    ...status,
    hasMaster: offer.hasMaster,
    hasGenome: offer.hasGenome,
    buyable: offer.buyable,
    products: offer.products,
    smartLink,
  });
}
