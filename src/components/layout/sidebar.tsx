"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Building2, ChevronsLeft, ChevronsRight, Gift, LifeBuoy, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { useBilling } from "@/hooks/use-billing";
import { useTotalUnread } from "@/hooks/use-total-unread";
import { appName } from "@/lib/brand";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  NAV_MODULES,
  activeModule,
  isItemActive,
  type ModuleItem,
  type NavModule,
} from "./nav-config";

const PANEL_STORAGE_KEY = "wacrm:nav-panel-open";

interface SidebarProps {
  /** Mobile drawer state, driven by the top bar's menu button. Ignored on lg+. */
  open?: boolean;
  onClose?: () => void;
}

/**
 * Two-level navigation: a narrow rail of modules on the left and, for
 * modules with more than one page, a panel listing those pages. On
 * phones both collapse into one drawer.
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

  const [panelOpen, setPanelOpen] = useState(true);
  useEffect(() => {
    try {
      const stored = localStorage.getItem(PANEL_STORAGE_KEY);
      // Restoring a device preference after mount (SSR renders `true`).
      if (stored !== null) setPanelOpen(stored === "true");
    } catch {
      // storage blocked: keep the default
    }
  }, []);
  const togglePanel = () => {
    setPanelOpen((prev) => {
      try {
        localStorage.setItem(PANEL_STORAGE_KEY, String(!prev));
      } catch {
        // best effort
      }
      return !prev;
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

  const showPanel = !!current?.groups && panelOpen;

  return (
    <>
      {/* Desktop: rail + module panel */}
      <div className="hidden lg:flex">
        <TooltipProvider delay={300}>
          <Rail current={current} panelOpen={showPanel} onTogglePanel={current?.groups ? togglePanel : undefined} />
        </TooltipProvider>
        {showPanel && current ? (
          <ModulePanel module={current} pathname={pathname} params={params} />
        ) : null}
      </div>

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
        aria-label={t("primary")}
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
        <nav className="flex-1 overflow-y-auto p-2">
          {NAV_MODULES.map((m) => (
            <MobileModule key={m.id} module={m} active={current?.id === m.id} pathname={pathname} params={params} />
          ))}
          <div className="my-2 border-t border-border" />
          <ExtraLinks variant="list" />
        </nav>
      </aside>
    </>
  );
}

function Rail({
  current,
  panelOpen,
  onTogglePanel,
}: {
  current: NavModule | null;
  panelOpen: boolean;
  onTogglePanel?: () => void;
}) {
  const t = useTranslations("Nav");
  const totalUnread = useTotalUnread();

  return (
    <nav
      aria-label={t("primary")}
      className="flex w-16 shrink-0 flex-col items-center gap-1 border-r border-border bg-sidebar py-3"
    >
      {NAV_MODULES.map((m) => {
        const active = current?.id === m.id;
        const label = t(`modules.${m.id}`);
        return (
          <Tooltip key={m.id}>
            <TooltipTrigger
              render={
                <Link
                  href={m.href}
                  aria-label={label}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex size-10 items-center justify-center rounded-lg transition-colors",
                    active
                      ? "bg-primary-soft text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                />
              }
            >
              <m.icon className="size-[18px]" strokeWidth={1.75} />
              {m.id === "inbox" && totalUnread > 0 ? (
                <span
                  aria-label={t("unreadConversations", { count: totalUnread })}
                  className="absolute right-1.5 top-1.5 size-2 rounded-full bg-primary ring-2 ring-sidebar"
                />
              ) : null}
            </TooltipTrigger>
            <TooltipContent side="right">{label}</TooltipContent>
          </Tooltip>
        );
      })}

      <div className="mt-auto flex flex-col items-center gap-1">
        <ExtraLinks variant="rail" />
        {onTogglePanel ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  onClick={onTogglePanel}
                  aria-label={panelOpen ? t("collapsePanel") : t("expandPanel")}
                  className="flex size-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                />
              }
            >
              {panelOpen ? (
                <ChevronsLeft className="size-[18px]" strokeWidth={1.75} />
              ) : (
                <ChevronsRight className="size-[18px]" strokeWidth={1.75} />
              )}
            </TooltipTrigger>
            <TooltipContent side="right">
              {panelOpen ? t("collapsePanel") : t("expandPanel")}
            </TooltipContent>
          </Tooltip>
        ) : null}
      </div>
    </nav>
  );
}

/** Help, affiliate (owners/admins) and platform admin (operator only). */
function ExtraLinks({ variant }: { variant: "rail" | "list" }) {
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
    <>
      {links.map((l) => {
        const active = pathname.startsWith(l.href);
        if (variant === "list") {
          return (
            <Link
              key={l.href}
              href={l.href}
              className={cn(
                "flex h-10 items-center gap-3 rounded-lg px-3 text-sm transition-colors",
                active ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <l.icon className="size-4" strokeWidth={1.75} />
              {l.label}
            </Link>
          );
        }
        return (
          <Tooltip key={l.href}>
            <TooltipTrigger
              render={
                <Link
                  href={l.href}
                  aria-label={l.label}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex size-10 items-center justify-center rounded-lg transition-colors",
                    active
                      ? "bg-primary-soft text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                />
              }
            >
              <l.icon className="size-[18px]" strokeWidth={1.75} />
            </TooltipTrigger>
            <TooltipContent side="right">{l.label}</TooltipContent>
          </Tooltip>
        );
      })}
    </>
  );
}

function useItemLabel() {
  const t = useTranslations("Nav");
  const ts = useTranslations("Settings");
  return (item: ModuleItem) =>
    item.settingsSection ? ts(`sections.${item.settingsSection}`) : t(`items.${item.labelKey}`);
}

function ModulePanel({
  module,
  pathname,
  params,
}: {
  module: NavModule;
  pathname: string;
  params: URLSearchParams;
}) {
  const t = useTranslations("Nav");
  const ts = useTranslations("Settings");
  const label = useItemLabel();
  const title = t(`modules.${module.id}`);

  return (
    <nav
      aria-label={t("moduleNav", { module: title })}
      className="flex w-52 shrink-0 flex-col overflow-y-auto border-r border-border bg-sidebar"
    >
      <div className="flex h-14 shrink-0 items-center px-5">
        <p className="text-[15px] font-medium text-foreground">{title}</p>
      </div>
      <div className="flex flex-col gap-4 px-3 pb-4">
        {module.groups?.map((g, gi) => (
          <div key={gi} className="flex flex-col gap-0.5">
            {g.labelKey ? (
              <p className="px-2 pb-1 text-xs text-muted-foreground">{ts(`groups.${g.labelKey}`)}</p>
            ) : null}
            {g.items.map((item) => {
              const active = isItemActive(item, g.items, pathname, params);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-8 items-center gap-2.5 rounded-md px-2 text-sm transition-colors",
                    active
                      ? "bg-muted font-medium text-foreground"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  {item.icon ? <item.icon className="size-4 shrink-0" strokeWidth={1.75} /> : null}
                  <span className="min-w-0 flex-1 truncate">{label(item)}</span>
                  {item.beta ? (
                    <span className="text-xs text-muted-foreground">{t("beta")}</span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
    </nav>
  );
}

function MobileModule({
  module,
  active,
  pathname,
  params,
}: {
  module: NavModule;
  active: boolean;
  pathname: string;
  params: URLSearchParams;
}) {
  const t = useTranslations("Nav");
  const label = useItemLabel();
  return (
    <div className="mb-1">
      <Link
        href={module.href}
        className={cn(
          "flex h-10 items-center gap-3 rounded-lg px-3 text-sm transition-colors",
          active ? "font-medium text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
        )}
      >
        <module.icon className={cn("size-4", active && "text-primary")} strokeWidth={1.75} />
        {t(`modules.${module.id}`)}
      </Link>
      {active && module.groups ? (
        <div className="ml-6 flex flex-col gap-0.5 border-l border-border pl-3">
          {module.groups.flatMap((g) => g.items).map((item, _i, all) => {
            const on = isItemActive(item, all, pathname, params);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex h-9 items-center rounded-md px-2 text-sm transition-colors",
                  on ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label(item)}
              </Link>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
