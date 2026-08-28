import { Suspense } from "react";
import DownloadClient from "./download-client";

export const metadata = {
  title: "Download · GENUS//NS",
};

export default function DownloadPage() {
  return (
    <Suspense fallback={null}>
      <DownloadClient />
    </Suspense>
  );
}
