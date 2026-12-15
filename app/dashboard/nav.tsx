"use client";

import { Bell, CalendarClock, ClipboardCheck, HandCoins, ClipboardList, Truck, LayoutDashboard, LogOut, Menu, FileCheck2, PanelLeftClose, UserRound, UsersRound, WalletCards, Warehouse, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { WorkerProfile } from "./worker-profile";
import { ApprovalBadge, CountBadge, NotificationBell, useBadgeCount } from "./approvals/badge";
import { approvalsPath, supplierPermissionReadEvent, supplierPermissionsPath } from "@/lib/approvals";
import { signOut } from "./sign-out";

import { messages, type Locale } from "@/lib/messages";
import { bankFuturePaymentsPath, futurePaymentsPath } from "@/lib/future-payments";
import { bankDebtsPath, debtsPath } from "@/lib/debts";
import { canViewFinance, financePath, bankPath } from "@/lib/finance";
import { requestsPath } from "@/lib/warehouse-requests";
import { canViewWarehouse, stockAlertPaths, warehousePath } from "@/lib/warehouse";
import { payrollPath } from "@/lib/payroll";
import { supplyPath } from "@/lib/supply";
import type { Role } from "@/lib/workers";

const notificationsPath = "/dashboard/notifications";

const destinations = [
  { href: "/dashboard", label: "dashboard", icon: LayoutDashboard },
  { href: financePath, label: "finance", icon: WalletCards },
  { href: bankDebtsPath, label: "debts", icon: HandCoins },
  { href: bankFuturePaymentsPath, label: "futurePayments", icon: CalendarClock },
  { href: bankPath, label: "bank", icon: WalletCards },
  { href: debtsPath, label: "debts", icon: HandCoins },
  { href: futurePaymentsPath, label: "futurePayments", icon: CalendarClock },
  { href: stockAlertPaths.lowStock, label: "lowStockProducts", icon: Warehouse },
  { href: stockAlertPaths.outOfStock, label: "outOfStockProducts", icon: Warehouse },
  { href: warehousePath, label: "warehouse", icon: Warehouse },
  { href: supplyPath, label: "supply", icon: Truck },
  { href: payrollPath, label: "payroll", icon: HandCoins },
  { href: supplierPermissionsPath, label: "supplierPermissions", icon: FileCheck2 },
  { href: requestsPath, label: "requests", icon: ClipboardList },
  { href: approvalsPath, label: "approvals", icon: ClipboardCheck },
  { href: notificationsPath, label: "notifications", icon: Bell },
  { href: "/dashboard/workers", label: "workers", icon: UsersRound },
] as const;

export function DashboardShell({ children, locale, role, fullName, languageSwitch, initialPermissions }: {
  children: React.ReactNode;
  locale: Locale;
  role: Role;
  fullName?: string;
  initialPermissions: number;
  languageSwitch: React.ReactNode;
}) {
  const t = messages[locale];
  const pathname = usePathname();
  const currentDestination = destinations.find(({ href }) =>
    pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/")));
  const currentSection = pathname === notificationsPath ? t.notifications
    : pathname.startsWith("/dashboard/settings") ? t[role === "director" ? "settings" : "profile"]
      : t[currentDestination?.label ?? "dashboard"];
  const home = role === "treasurer" ? bankPath : role === "director" ? financePath : "/dashboard";
  const notificationCount = useBadgeCount(canViewFinance(role) ? "/api/activity-count" : undefined);
  const supplyRequestCount = useBadgeCount(role === "supplier" ? "/api/supply/request-count" : undefined);
  const permissionCount = useBadgeCount(role !== "director" ? "/api/permission-count" : undefined, supplierPermissionReadEvent, initialPermissions);
  const lowStockCount = useBadgeCount(role === "warehouseman" ? "/api/warehouse-stock-count?status=lowStock" : undefined);
  const outOfStockCount = useBadgeCount(role === "warehouseman" ? "/api/warehouse-stock-count?status=outOfStock" : undefined);
  const pendingRequestsCount = useBadgeCount(role === "director" ? "/api/dashboard-count?kind=requests" : undefined);
  const receiptCount = useBadgeCount(role === "warehouseman" ? "/api/dashboard-count?kind=receipts" : undefined);
  const paymentCount = useBadgeCount(canViewFinance(role) || role === "treasurer" ? "/api/dashboard-count?kind=payments" : undefined);
  const links = destinations.filter(({ href, label }) => {
    if (role === "treasurer") return label === "bank" || label === "payroll" || label === "supplierPermissions" || href === bankDebtsPath || href === bankFuturePaymentsPath;
    if (href === bankDebtsPath || href === bankFuturePaymentsPath) return false;
    if (label === "lowStockProducts" || label === "outOfStockProducts") return role === "warehouseman";
    if (label === "bank" || label === "payroll") return canViewFinance(role);
    if (label === "supplierPermissions") return role !== "director";
    if (label === "dashboard") return role !== "director";
    if (label === "workers" || label === "approvals") return role === "director";
    if (label === "notifications") return canViewFinance(role);
    if (label === "finance" || label === "debts" || label === "futurePayments") return canViewFinance(role);
    if (label === "warehouse") return canViewWarehouse(role);
    return true;
  });
  const SectionIcon = pathname === notificationsPath ? Bell
    : pathname.startsWith("/dashboard/settings") ? UserRound : currentDestination?.icon ?? LayoutDashboard;
  const [collapsed, setCollapsed] = useState(false);
  const [error, action, signingOut] = useActionState<"signOutError" | "", FormData>(signOut, "");

  const drawer = useRef<HTMLDialogElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    const desktop = window.matchMedia("(width > 60rem)");
    function closeOnDesktop() {
      if (desktop.matches) drawer.current?.close();
    }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  useEffect(() => {
    drawer.current?.close();
  }, [pathname]);

  function closeDrawer() {
    drawer.current?.close();
  }

  function renderMenu(id: string, onNavigate?: () => void) {
    const badgeId = `${id}-approval-count`;
    const supplyRequestId = `${id}-supply-request-count`;
    const permissionId = `${id}-supplier-permission-count`;
    const unreadId = `${id}-notification-count`;
    return (
      <div id={id} className="sidebar-menu">
        <nav className="dashboard-nav" aria-label={t.dashboard}>
          {links.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} aria-label={t[label]} title={t[label]} onNavigate={onNavigate} prefetch={label === "supplierPermissions" ? false : undefined}
              aria-current={currentDestination?.href === href ? "page" : undefined}
              aria-describedby={label === "approvals" ? badgeId : label === "notifications" && notificationCount > 0 ? unreadId
                : label === "supply" && (supplyRequestCount || receiptCount) > 0 ? supplyRequestId
                  : label === "requests" && pendingRequestsCount > 0 ? `${id}-pending-requests`
                  : label === "futurePayments" && paymentCount > 0 ? `${id}-planned-count`
                  : label === "lowStockProducts" && lowStockCount ? `${id}-low-stock`
                  : label === "outOfStockProducts" && outOfStockCount ? `${id}-out-of-stock`
                  : label === "supplierPermissions" && permissionCount > 0 ? permissionId : undefined}>
              <span className="nav-icon">
                <Icon aria-hidden="true" />
                {label === "notifications" && <CountBadge id={unreadId} label={t.activityUnread} count={notificationCount} />}
                {label === "supply" && <CountBadge id={supplyRequestId} label={role === "warehouseman" ? t.unverified : t.approvedSupplyRequests} count={role === "warehouseman" ? receiptCount : supplyRequestCount} />}
                {label === "supplierPermissions" && <CountBadge id={permissionId} label={t.supplierPermissionsUnread} count={permissionCount} exact />}
                {label === "futurePayments" && <CountBadge id={`${id}-planned-count`} label={t.futurePayments} count={paymentCount} />}
                {label === "lowStockProducts" && <CountBadge id={`${id}-low-stock`} label={t.lowStockProducts} count={lowStockCount} />}
                {label === "outOfStockProducts" && <CountBadge id={`${id}-out-of-stock`} label={t.outOfStockProducts} count={outOfStockCount} />}
                {label === "requests" && <CountBadge id={`${id}-pending-requests`} label={t.requests} count={pendingRequestsCount} exact />}
                {label === "approvals" && <ApprovalBadge id={badgeId} label={t.approvalPending} />}
              </span>
              <span className="sidebar-label">{t[label]}</span>
            </Link>
          ))}
        </nav>
        <div className="sidebar-footer">
          <form action={action}>
            <button type="submit" disabled={signingOut} title={t.signOut} aria-label={t.signOut}>
              <LogOut aria-hidden="true" />
              <span className="sidebar-label">{signingOut ? t.signingOut : t.signOut}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-shell" data-collapsed={collapsed}>
      <a href="#dashboard-content" className="skip-link">{t.skip}</a>
      <header className="dashboard-topbar">
        <div className="topbar-start">
          <button type="button" className="topbar-control mobile-menu-trigger"
            aria-label={t.openNavigation} aria-haspopup="dialog" aria-controls="mobile-navigation" aria-expanded={drawerOpen}
            onClick={() => {
              drawer.current?.showModal();
              setDrawerOpen(Boolean(drawer.current?.open));
            }}>
            <Menu size={21} aria-hidden="true" />
          </button>
          <span className="topbar-section-icon"><SectionIcon size={19} aria-hidden="true" /></span>
          <span className="topbar-section" title={currentSection}>{currentSection}</span>
        </div>
        <div className="topbar-actions">
          {languageSwitch}
          {canViewFinance(role) && <Link href={notificationsPath} className="topbar-control topbar-notifications"
            aria-label={t.notifications} aria-describedby={notificationCount > 0 ? "finance-activity-count" : undefined} title={t.notifications} aria-current={pathname === notificationsPath ? "page" : undefined}>
            <NotificationBell count={notificationCount} />
            <CountBadge id="finance-activity-count" label={t.activityUnread} count={notificationCount} />
          </Link>}
          {role === "director" ? <Link href="/dashboard/settings" className="topbar-profile" aria-label={t.settings} title={t.settings}
            aria-current={pathname === "/dashboard/settings" ? "page" : undefined}>
            <UserRound size={19} aria-hidden="true" />
          </Link> : role !== "treasurer" && <WorkerProfile name={fullName ?? t[role]} label={t.profile} />}
        </div>
      </header>
      <aside className="dashboard-sidebar" aria-label={t.sidebar}>
        <div className="sidebar-header">
          <Link href={home} aria-label={t.home} className="brand sidebar-brand">
            <Image src="/brand/dargoh-wordmark.svg" className="sidebar-wordmark" alt="" width={145} height={42} />
          </Link>
          <button className="sidebar-toggle desktop-toggle" type="button"
            aria-label={collapsed ? t.expand : t.collapse}
            title={collapsed ? t.expand : t.collapse}
            aria-expanded={!collapsed} aria-controls="sidebar-menu"
            onClick={() => setCollapsed(value => !value)}>
            {collapsed ? <Image src="/brand/dargoh-mark.svg" alt="" width={42} height={42} /> : <PanelLeftClose aria-hidden="true" />}
          </button>
        </div>
        {renderMenu("sidebar-menu")}
      </aside>
      <dialog id="mobile-navigation" ref={drawer} className="mobile-drawer" aria-label={t.sidebar}
        onClose={() => setDrawerOpen(false)}
        onClick={(event) => { if (event.target === event.currentTarget) closeDrawer(); }}>
        <div className="mobile-drawer-panel">
          <div className="sidebar-header">
            <Link href={home} aria-label={t.home} className="sidebar-brand" onNavigate={closeDrawer}>
              <Image src="/brand/dargoh-wordmark.svg" className="sidebar-wordmark" alt="" width={145} height={42} />
            </Link>
            <button type="button" className="sidebar-toggle" aria-label={t.close} autoFocus onClick={closeDrawer}>
              <X aria-hidden="true" />
            </button>
          </div>
          {error && drawerOpen && <p className="form-error" role="alert">{t[error]}</p>}
          {drawerOpen && renderMenu("mobile-sidebar-menu", closeDrawer)}
        </div>
      </dialog>
      <main id="dashboard-content" className="dashboard-content" tabIndex={-1}>
        {error && !drawerOpen && <p className="form-error" role="alert">{t[error]}</p>}
        {children}
      </main>
    </div>
  );
}
