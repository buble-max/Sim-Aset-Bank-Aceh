"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  ClipboardCheck,
  Database,
  FileBarChart2,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  QrCode,
  Wrench,
  X,
} from "lucide-react";
import type { AuthenticatedUser } from "@/infrastructure/auth/session";
import { cn } from "@/lib/utils";
import { RoleBadge } from "@/components/ui/primitives";

interface NavItem {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles: AuthenticatedUser["role"][];
}

const ALL_ROLES: AuthenticatedUser["role"][] = [
  "ADMIN_ASET",
  "ADMIN_CABANG",
  "KEPALA_BAGIAN",
  "KEPALA_CABANG",
  "KEPALA_KCP",
  "KASIE_UMUM",
  "KASIE_OPERASIONAL",
  "STAF_UNIT",
  "STAF_KCP",
  "AUDITOR",
];

const NAV_ITEMS: NavItem[] = [
  {
    href: "/",
    label: "Dasbor",
    icon: LayoutDashboard,
    roles: ALL_ROLES,
  },
  {
    href: "/assets",
    label: "Daftar Aset",
    icon: Package,
    roles: ALL_ROLES,
  },
  {
    href: "/scan",
    label: "Scan QR Aset",
    icon: QrCode,
    roles: ALL_ROLES,
  },
  {
    href: "/requests",
    label: "Persetujuan & Laporan",
    icon: ClipboardCheck,
    roles: ALL_ROLES.filter((r) => r !== "AUDITOR"),
  },
  {
    href: "/maintenance",
    label: "Pemeliharaan",
    icon: Wrench,
    roles: ALL_ROLES,
  },
  {
    href: "/reports",
    label: "Laporan & Ekspor",
    icon: FileBarChart2,
    roles: ALL_ROLES,
  },
  {
    href: "/master",
    label: "Data Master & Pengguna",
    icon: Database,
    roles: ["ADMIN_ASET", "ADMIN_CABANG"],
  },
  {
    href: "/audit-logs",
    label: "Log Audit",
    icon: History,
    roles: ["ADMIN_ASET", "ADMIN_CABANG", "KEPALA_BAGIAN", "KEPALA_CABANG", "AUDITOR"],
  },
];

export function AppShell({
  user,
  children,
}: {
  user: AuthenticatedUser;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    closeButtonRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const visibleItems = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  function renderNavLinks(onNavigate?: () => void) {
    return (
      <nav aria-label="Navigasi utama" className="flex-1 space-y-1 px-3 py-4">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                active
                  ? "bg-emerald-800/80 text-white shadow-xs"
                  : "text-emerald-100/85 hover:bg-emerald-900/70 hover:text-white"
              )}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    );
  }

  return (
    <div className="flex min-h-dvh bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col bg-[#003D23] text-white lg:flex">
        <div className="border-b border-emerald-800/70 px-5 py-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#006B3F] ring-1 ring-amber-400/40">
              <Building2 className="h-5 w-5 text-white" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                Bank Aceh Syariah
              </p>
              <p className="text-sm font-bold leading-tight text-white">SIM Aset Terpadu</p>
            </div>
          </div>
        </div>

        {renderNavLinks()}

        <div className="border-t border-emerald-800/70 p-4">
          <p className="truncate text-xs font-semibold text-white">{user.name}</p>
          <p className="truncate font-mono text-[11px] text-emerald-200/80">
            {user.unitCode} &middot; {user.nip}
          </p>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="mt-3 flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-emerald-700 bg-emerald-900/50 px-3 py-2 text-xs font-medium text-emerald-100 transition-colors hover:bg-emerald-800 disabled:opacity-60"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{loggingOut ? "Keluar..." : "Keluar"}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          id="mobile-nav-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi"
          className="no-print fixed inset-0 z-50 flex lg:hidden"
        >
          <div
            data-testid="mobile-nav-backdrop"
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => {
              setMobileOpen(false);
              menuButtonRef.current?.focus();
            }}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col overflow-y-auto bg-[#003D23] pb-[env(safe-area-inset-bottom)] text-white shadow-xl">
            <div className="flex items-center justify-between border-b border-emerald-800/70 px-4 py-4">
              <div className="flex items-center gap-2">
                <Building2 className="h-5 w-5 text-amber-300" aria-hidden="true" />
                <span className="text-sm font-bold">SIM Aset Bank Aceh</span>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                aria-label="Tutup menu"
                onClick={() => {
                  setMobileOpen(false);
                  menuButtonRef.current?.focus();
                }}
                className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg text-emerald-100 hover:bg-emerald-900"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            {renderNavLinks(() => setMobileOpen(false))}
            <div className="border-t border-emerald-800/70 p-4">
              <p className="truncate text-xs font-semibold text-white">{user.name}</p>
              <p className="mb-3 truncate font-mono text-[11px] text-emerald-200/80">
                {user.unitCode} &middot; {user.nip}
              </p>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-emerald-700 bg-emerald-900/50 px-3 py-2 text-xs font-medium text-emerald-100"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Keluar</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              ref={menuButtonRef}
              type="button"
              aria-label="Buka menu navigasi"
              aria-expanded={mobileOpen}
              aria-controls="mobile-nav-drawer"
              onClick={() => setMobileOpen(true)}
              className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">{user.unitName}</p>
              <p className="truncate text-xs text-slate-500">PT Bank Aceh Syariah</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <RoleBadge role={user.role} />
            <span className="hidden text-sm font-medium text-slate-700 sm:inline">
              {user.name}
            </span>
          </div>
        </header>

        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
