"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Building2, Gift, LifeBuoy, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { useBilling } from "@/hooks/use-billing";
import { useTotalUnread } from "@/hooks/use-total-unread";
import { appName } from "@/lib/brand";
import {
  NAV_MODULES,
  activeModule,
  isItemActive,
  type ModuleItem,
  type NavModule,
} from "./nav-config";

/** Desktop rail state; the sidebar only renders client-side (after auth). */
const COLLAPSED_KEY = "wacrm:sidebar-collapsed";

interface SidebarProps {
  /** Mobile drawer state, driven by the top bar's menu button. Ignored on lg+. */
  open?: boolean;
  onClose?: () => void;
}

/**
 * One labelled sidebar: every module is written out, and the pages of
 * the module you're in open right under it. Nothing hides behind an
 * icon. On phones the same list slides in as a drawer.
 */
export function Sidebar(props: SidebarProps) {
  // useSearchParams (inbox filter / settings tab highlighting) needs a
  // Suspense boundary or the production build bails out to CSR.
  return (
    <Suspense fallback={null}>
      <SidebarInner {...props} />
    </Suspense>
  );
}

function SidebarInner({ open = false, onClose }: SidebarProps) {
  const t = useTranslations("Nav");
  const pathname = usePathname();
  const params = useSearchParams();
  const current = activeModule(pathname);
  // One subscription for the whole sidebar: the hook opens a named
  // realtime channel, and a second instance would collide with it.
  const totalUnread = useTotalUnread();
  // Desktop only: shrink the sidebar to an icon rail, e.g. to give the
  // inbox's three panes room on a laptop screen. Remembered per browser.
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggleCollapsed = () => {
    setCollapsed((c) => {
      try {
        window.localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
      } catch {
        /* private mode: keep it for this page only */
      }
      return !c;
    });
  };

  // Close the drawer after navigating.
  useEffect(() => {
    onClose?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, params]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const list = (compact: boolean) => (
    <>
      <nav
        aria-label={t("primary")}
        className={cn("flex-1 overflow-y-auto py-3", compact ? "px-2" : "px-3")}
      >
        <ul className="flex flex-col gap-0.5">
          {NAV_MODULES.map((m) => (
            <ModuleEntry
              key={m.id}
              module={m}
              active={current?.id === m.id}
              pathname={pathname}
              params={params}
              totalUnread={totalUnread}
              compact={compact}
            />
          ))}
        </ul>
      </nav>
      <div className={cn("shrink-0 border-t border-border py-3", compact ? "px-2" : "px-3")}>
        <ExtraLinks compact={compact} />
      </div>
    </>
  );

  return (
    <>
      {/* Desktop */}
      <aside
        className={cn(
          "hidden shrink-0 flex-col border-r border-border bg-sidebar transition-[width] duration-200 lg:flex",
          collapsed ? "w-16" : "w-60",
        )}
      >
        {list(collapsed)}
        <div className={cn("shrink-0 pb-3", collapsed ? "px-2" : "px-3")}>
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? t("expandPanel") : t("collapsePanel")}
            aria-expanded={!collapsed}
            title={collapsed ? t("expandPanel") : t("collapsePanel")}
            className={cn(
              "flex h-9 w-full items-center gap-3 rounded-md text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
              collapsed ? "justify-center" : "px-2.5",
            )}
          >
            {collapsed ? (
              <PanelLeftOpen className="size-[18px]" strokeWidth={1.75} />
            ) : (
              <>
                <PanelLeftClose className="size-[18px]" strokeWidth={1.75} />
                <span className="truncate">{t("collapsePanel")}</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Mobile drawer */}
      <button
        type="button"
        aria-label={t("closeMenu")}
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-30 bg-foreground/20 transition-opacity lg:hidden",
          open ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0",
        )}
      />
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-border bg-sidebar transition-transform duration-200 ease-out lg:hidden",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-border pl-4 pr-2">
          <span className="text-sm font-medium text-foreground">{appName()}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("closeMenu")}
            className="flex size-10 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-5" />
          </button>
        </div>
        {list(false)}
      </aside>
    </>
  );
}

function useItemLabel() {
  const t = useTranslations("Nav");
  const ts = useTranslations("Settings");
  return (item: ModuleItem) =>
    item.settingsSection ? ts(`sections.${item.settingsSection}`) : t(`items.${item.labelKey}`);
}

function ModuleEntry({
  module,
  active,
  pathname,
  params,
  totalUnread,
  compact = false,
}: {
  module: NavModule;
  active: boolean;
  pathname: string;
  params: URLSearchParams;
  totalUnread: number;
  /** Icon-only rail: no labels, no sub-pages. */
  compact?: boolean;
}) {
  const t = useTranslations("Nav");
  const ts = useTranslations("Settings");
  const label = useItemLabel();
  // A module whose only page is itself is highlighted as a page; one
  // with sub-pages highlights the page inside it instead.
  const hasPages = !!module.groups?.length;
  const name = t(`modules.${module.id}`);
  const unread = module.id === "inbox" && totalUnread > 0;

  if (compact) {
    return (
      <li>
        <Link
          href={module.href}
          aria-label={unread ? `${name} (${t("unreadConversations", { count: totalUnread })})` : name}
          aria-current={active ? "page" : undefined}
          title={name}
          className={cn(
            "relative flex h-10 items-center justify-center rounded-md transition-colors",
            active
              ? "bg-primary-soft text-primary"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <module.icon className="size-5" strokeWidth={1.75} />
          {unread ? (
            <span
              aria-hidden
              className="absolute right-1.5 top-1.5 size-2 rounded-full bg-primary ring-2 ring-sidebar"
            />
          ) : null}
        </Link>
      </li>
    );
  }

  return (
    <li>
      <Link
        href={module.href}
        aria-current={active && !hasPages ? "page" : undefined}
        className={cn(
          "flex h-9 items-center gap-3 rounded-md px-2.5 text-sm transition-colors",
          active
            ? hasPages
              ? "font-medium text-foreground"
              : "bg-primary-soft font-medium text-foreground"
            : "text-muted-foreground hover:bg-muted hover:text-foreground",
        )}
      >
        <module.icon
          className={cn("size-[18px] shrink-0", active && "text-primary")}
          strokeWidth={1.75}
        />
        <span className="flex-1 truncate">{t(`modules.${module.id}`)}</span>
        {module.id === "inbox" && totalUnread > 0 ? (
          <span
            aria-label={t("unreadConversations", { count: totalUnread })}
            className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-medium tabular-nums text-primary-foreground"
          >
            {totalUnread > 99 ? "99+" : totalUnread}
          </span>
        ) : null}
      </Link>

      {active && hasPages ? (
        <div className="mb-2 ml-[19px] mt-0.5 border-l border-border pl-3">
          {module.groups!.map((g, gi) => (
            <div key={gi} className={cn(gi > 0 && "mt-2")}>
              {g.labelKey ? (
                <p className="px-2 pb-1 pt-1 text-xs text-muted-foreground">
                  {ts(`groups.${g.labelKey}`)}
                </p>
              ) : null}
              <ul className="flex flex-col gap-0.5">
                {g.items.map((item) => {
                  const on = isItemActive(item, g.items, pathname, params);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={on ? "page" : undefined}
                        className={cn(
                          "flex h-8 items-center gap-2 rounded-md px-2 text-sm transition-colors",
                          on
                            ? "bg-primary-soft font-medium text-foreground"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate">{label(item)}</span>
                        {item.beta ? (
                          <span className="text-xs text-muted-foreground">{t("beta")}</span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      ) : null}
    </li>
  );
}

/** Help, affiliate (owners/admins) and platform admin (operator only). */
function ExtraLinks({ compact = false }: { compact?: boolean }) {
  const t = useTranslations("Nav");
  const pathname = usePathname();
  const { canEditSettings } = useAuth();
  const { billing } = useBilling();
  const links = [
    ...(canEditSettings ? [{ href: "/affiliate", label: t("affiliate"), icon: Gift }] : []),
    { href: "/help", label: t("help"), icon: LifeBuoy },
    ...(billing?.isPlatformAdmin ? [{ href: "/admin", label: t("platformAdmin"), icon: Building2 }] : []),
  ];

  return (
    <ul className="flex flex-col gap-0.5">
      {links.map((l) => {
        const active = pathname.startsWith(l.href);
        return (
          <li key={l.href}>
            <Link
              href={l.href}
              aria-current={active ? "page" : undefined}
              aria-label={compact ? l.label : undefined}
              title={compact ? l.label : undefined}
              className={cn(
                "flex h-9 items-center gap-3 rounded-md text-sm transition-colors",
                compact ? "justify-center" : "px-2.5",
                active
                  ? "bg-primary-soft font-medium text-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <l.icon className={cn("size-[18px]", active && "text-primary")} strokeWidth={1.75} />
              {compact ? null : l.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
