"use client";

import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";
import { useEffect, useState } from "react";

export function ApprovalBadge({ id, label, endpoint = "/api/approval-count", bell = false }: { id: string; label: string; endpoint?: string; bell?: boolean }) {
  const [{ count, rings }, setBadge] = useState({ count: 0, rings: 0 });
  const path = usePathname();
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) return;
        const { count: next } = await response.json();
        if (!controller.signal.aborted && Number.isSafeInteger(next) && next >= 0) {
          setBadge(current => ({ count: next, rings: current.rings + Number(next > current.count) }));
        }
      } catch {
        // A later poll can recover from a transient network error.
      }
    }

    void refresh();
    const timer = window.setInterval(refresh, 15000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [endpoint, path]);

  const badge = count > 0 ? <span className="approval-badge" id={id}>
    <span className="sr-only">{label} </span>{count > 99 ? "99+" : count}
  </span> : null;
  return bell ? <>
    <span key={rings} className="notification-bell" data-ring={rings > 0 && count > 0} aria-hidden="true"><Bell size={19} /></span>
    {badge}
  </> : badge;
}
