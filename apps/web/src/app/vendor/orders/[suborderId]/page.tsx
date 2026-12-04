"use client";

import { useParams } from "next/navigation";
import { VendorOrderDetailPage } from "../order-detail-client";

export default function VendorOrderDetailRoute() {
  const params = useParams<{ suborderId: string }>();
  return <VendorOrderDetailPage vendorOrderId={params.suborderId} />;
}
