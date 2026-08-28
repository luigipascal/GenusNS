import { NextResponse } from "next/server";
import { createReadStream, statSync } from "node:fs";
import { Readable } from "node:stream";
import { assembleDownload } from "@/lib/fulfillment";
import { findOrderByToken, saveOrder } from "@/lib/orders";
import { isProductSku } from "@/lib/products";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  const { token } = await ctx.params;
  if (!token || token.length < 16) {
    return NextResponse.json({ error: "Invalid token" }, { status: 400 });
  }

  const order = await findOrderByToken(token);
  if (!order || (order.kind !== "track" && !order.sku)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (
    order.downloadExpiresAt &&
    Date.parse(order.downloadExpiresAt) < Date.now()
  ) {
    return NextResponse.json({ error: "Download expired" }, { status: 410 });
  }

  const skuRaw = order.sku ?? order.metadata?.sku ?? "bundle_track";
  const sku = isProductSku(skuRaw) ? skuRaw : "bundle_track";
  const file = await assembleDownload(
    sku,
    order.trackId,
    order.metadata?.trackIds,
  );
  if (!file) {
    return NextResponse.json(
      {
        error: "Package not yet on server",
        detail: "Paid order recorded. Files will appear once they are on the data volume.",
        orderId: order.id,
      },
      { status: 409 },
    );
  }

  const maxDownloads = Number(process.env.DOWNLOAD_MAX_COUNT ?? 8);
  const count = order.downloadCount ?? 0;
  if (count >= maxDownloads) {
    return NextResponse.json(
      { error: "Download limit reached" },
      { status: 429 },
    );
  }

  order.downloadCount = count + 1;
  await saveOrder(order);

  const stat = statSync(file.path);
  const stream = createReadStream(file.path);
  const webStream = Readable.toWeb(stream) as unknown as ReadableStream;

  return new NextResponse(webStream, {
    status: 200,
    headers: {
      "Content-Type": file.mime,
      "Content-Length": String(stat.size),
      "Content-Disposition": `attachment; filename="${file.filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
