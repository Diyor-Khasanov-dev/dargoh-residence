"use client";

import { supplierPermissionReadEvent } from "@/lib/approvals";
import { useEffect } from "react";
import { markPermissionsRead } from "./actions";

export function MarkPermissionsRead({ through }: { through: number }) {
  useEffect(() => {
    void markPermissionsRead(through).then(() => window.dispatchEvent(new Event(supplierPermissionReadEvent))).catch(() => {
      // The server retains the unread state for the next visit if the request fails.
    });
  }, [through]);
  return null;
}
