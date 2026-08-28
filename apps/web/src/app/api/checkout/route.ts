import { NextResponse } from "next/server";
import { SERVICE_CATALOG } from "@/lib/commerce";
import { buyableCount } from "@/lib/fulfillment";
import {
  formatGbpFromPence,
  hasMasterAudio,
  isProductSku,
  isSetSku,
  parseTrackIds,
  pricePence,
  setSize,
  skuDescription,
  skuLabel,
  speciesOffer,
  SET_SKU,
  type ProductSku,
} from "@/lib/products";
import {
  getStripe,
  randomIntegrationSuffix,
  siteOrigin,
} from "@/lib/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Stripe Checkout Sessions for species SKUs, the full-catalogue bundle, and services.
 * Never put payment_method_types (use Dashboard PM config).
 */
export async function POST(req: Request) {
  let stripe;
  try {
    stripe = getStripe();
  } catch {
    return NextResponse.json(
      { error: "STRIPE_SECRET_KEY not configured" },
      { status: 503 },
    );
  }

  const body = (await req.json()) as {
    kind?: "service" | "track" | "catalogue";
    serviceId?: string;
    trackId?: string;
    sku?: string;
    trackIds?: string[] | string;
  };

  const origin = siteOrigin(req);

  let lineName = "";
  let unitAmount = 0;
  let description = "";
  let meta: Record<string, string> = {};
  let clientRef = "";
  let cancelPath = "/catalogue";

  if (body.kind === "service" && body.serviceId && SERVICE_CATALOG[body.serviceId]) {
    const s = SERVICE_CATALOG[body.serviceId]!;
    lineName = s.name;
    unitAmount = s.unitAmount;
    description = s.description;
    meta = { kind: "service", serviceId: body.serviceId, project: "genusns" };
    cancelPath = "/services?checkout=cancel";
    clientRef = body.serviceId;
  } else if (
    body.kind === "catalogue" ||
    isSetSku(body.sku)
  ) {
    const sku: ProductSku = SET_SKU;
    const cap = await setSize();
    const available = await buyableCount();
    const need = Math.min(cap, Math.max(available, 1));
    const ids = parseTrackIds(body.trackIds);
    const offers = await Promise.all(ids.map((id) => speciesOffer(id)));
    const blocked = offers.filter((o) => !o.buyable).map((o) => o.id);
    if (blocked.length) {
      return NextResponse.json(
        { error: "Some selected species are not yet public", ids: blocked },
        { status: 409 },
      );
    }
    if (ids.length !== need) {
      return NextResponse.json(
        {
          error: `Select ${need} species`,
          hint: `£24.99 is a set of ${cap}. Pick ${need}, then checkout.`,
        },
        { status: 400 },
      );
    }
    unitAmount = await pricePence(sku);
    lineName = skuLabel(sku);
    description = `${skuDescription(sku)} ${ids.join(", ")}.`;
    meta = {
      kind: "track",
      sku,
      trackId: SET_SKU,
      trackIds: ids.join(","),
      project: "genusns",
    };
    cancelPath = "/catalogue?checkout=cancel#set-20";
    clientRef = SET_SKU;
  } else if (body.kind === "track" && body.trackId) {
    const id = body.trackId.toLowerCase().replace(/[^a-f0-9]/g, "").slice(0, 6);
    const sku = isProductSku(body.sku) ? body.sku : "master";
    if (isSetSku(sku)) {
      return NextResponse.json({ error: "Use catalogue checkout" }, { status: 400 });
    }
    const offer = await speciesOffer(id);
    if (!offer.buyable) {
      return NextResponse.json(
        { error: "Not yet public", hint: "This species is not for sale yet." },
        { status: 409 },
      );
    }
    if (sku === "master" && !offer.hasMaster) {
      return NextResponse.json(
        { error: "Master audio is not available for this species" },
        { status: 409 },
      );
    }
    if (sku === "genome" && !offer.hasGenome) {
      return NextResponse.json(
        { error: "Builder pack is not available for this species" },
        { status: 409 },
      );
    }
    if (sku === "bundle_track" && (!offer.hasMaster || !offer.hasGenome)) {
      return NextResponse.json(
        { error: "Bundle requires master and builder pack" },
        { status: 409 },
      );
    }
    const wav = sku !== "genome" && (await hasMasterAudio(id));
    unitAmount = await pricePence(sku);
    lineName = skuLabel(sku, id);
    description = skuDescription(sku, { wav });
    meta = { kind: "track", sku, trackId: id, project: "genusns" };
    cancelPath = `/g/${id}?checkout=cancel`;
    clientRef = id;
  } else {
    return NextResponse.json({ error: "Invalid checkout request" }, { status: 400 });
  }

  const sessionParams: Parameters<typeof stripe.checkout.sessions.create>[0] = {
    mode: "payment",
    customer_creation: "if_required",
    billing_address_collection: "auto",
    client_reference_id: clientRef,
    success_url: `${origin}/download?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}${cancelPath}`,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "gbp",
          unit_amount: unitAmount,
          product_data: {
            name: lineName,
            description,
          },
        },
      },
    ],
    metadata: meta,
    custom_text: {
      submit: {
        message:
          "Digital download — no refunds once downloaded. Receipts: Rondanini Publishing Ltd t/a 0dB_Labs. We'll email your files and add you to the species list (unsubscribe anytime).",
      },
    },
  };

  try {
    (sessionParams as Record<string, unknown>).integration_identifier =
      `genusns_checkout_${randomIntegrationSuffix()}`;
  } catch {
    /* optional */
  }

  const session = await stripe.checkout.sessions.create(sessionParams);
  return NextResponse.json({
    url: session.url,
    id: session.id,
    amount: formatGbpFromPence(unitAmount),
  });
}
