"use client";

import { useParams } from "next/navigation";
import { VendorOrderDetailPage } from "../../order-detail-client";

export default function VendorOrderDetailRoute() {
  const params = useParams<{ storeId: string; vendorOrderId: string }>();
  return (
    <VendorOrderDetailPage
      storeId={params.storeId}
      vendorOrderId={params.vendorOrderId}
    />
  );
}
