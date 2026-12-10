import {
  BarChart3,
  LayoutDashboard,
  Megaphone,
  MessageSquare,
  Settings,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";

import type { InboxFilter } from "@/lib/inbox/inbox-filters";
import {
  RAIL_GROUPS,
  SECTION_META,
  SETTINGS_SECTIONS,
  resolveSection,
} from "@/components/settings/settings-sections";

/**
 * App navigation: a narrow rail of modules plus a second panel with the
 * pages (or views) inside the active module. Labels are keys under
 * `Nav.items.*` unless `rawKey` points at another namespace.
 */
export interface ModuleItem {
  href: string;
  labelKey: string;
  /** For links that differ only by a query param (inbox filter, settings tab). */
  query?: { key: string; value: string };
  icon?: LucideIcon;
  beta?: boolean;
  /** Settings section labels live in the Settings namespace. */
  settingsSection?: string;
}

export interface ModuleGroup {
  /** Settings groups keep their own label (Settings.groups.*). */
  labelKey?: string;
  items: ModuleItem[];
}

export interface NavModule {
  id: "dashboard" | "inbox" | "contacts" | "marketing" | "reports" | "automation" | "settings";
  href: string;
  icon: LucideIcon;
  /** Path prefixes that belong to this module. */
  match: string[];
  groups?: ModuleGroup[];
}

const inboxItem = (filter: InboxFilter, labelKey: string): ModuleItem => ({
  href: filter === "all" ? "/inbox" : `/inbox?filter=${filter}`,
  labelKey,
  query: { key: "filter", value: filter },
});

export const NAV_MODULES: NavModule[] = [
  { id: "dashboard", href: "/dashboard", icon: LayoutDashboard, match: ["/dashboard"] },
  {
    id: "inbox",
    href: "/inbox",
    icon: MessageSquare,
    match: ["/inbox", "/notifications"],
    groups: [
      {
        items: [
          inboxItem("all", "inboxAll"),
          inboxItem("unread", "inboxUnread"),
          inboxItem("waiting", "inboxWaiting"),
          inboxItem("unassigned", "inboxUnassigned"),
          inboxItem("expiring", "inboxExpiring"),
          inboxItem("expired", "inboxExpired"),
          inboxItem("closed", "inboxClosed"),
        ],
      },
    ],
  },
  {
    id: "contacts",
    href: "/contacts",
    icon: Users,
    match: ["/contacts", "/pipelines"],
    groups: [
      {
        items: [
          { href: "/contacts", labelKey: "contacts" },
          { href: "/pipelines", labelKey: "pipelines" },
        ],
      },
    ],
  },
  {
    id: "marketing",
    href: "/broadcasts",
    icon: Megaphone,
    match: ["/broadcasts", "/social", "/media"],
    groups: [
      {
        items: [
          { href: "/broadcasts", labelKey: "broadcasts" },
          { href: "/broadcasts/lists", labelKey: "recipientLists" },
          { href: "/social", labelKey: "social" },
          { href: "/media", labelKey: "media" },
        ],
      },
    ],
  },
  {
    id: "reports",
    href: "/reports/campaigns",
    icon: BarChart3,
    match: ["/reports"],
    groups: [
      {
        items: [
          { href: "/reports/campaigns", labelKey: "reportCampaigns" },
          { href: "/reports/sla", labelKey: "reportSla" },
          { href: "/reports/csat", labelKey: "reportCsat" },
          { href: "/reports/exports", labelKey: "reportExports" },
        ],
      },
    ],
  },
  {
    id: "automation",
    href: "/automations",
    icon: Zap,
    match: ["/automations", "/flows", "/agents"],
    groups: [
      {
        items: [
          { href: "/automations", labelKey: "automations" },
          { href: "/flows", labelKey: "flows", beta: true },
          { href: "/agents", labelKey: "agents" },
        ],
      },
    ],
  },
  {
    id: "settings",
    href: "/settings",
    icon: Settings,
    match: ["/settings"],
    groups: RAIL_GROUPS.map(({ label, group }) => ({
      labelKey: label ? group : undefined,
      items: SETTINGS_SECTIONS.filter((s) => SECTION_META[s].group === group).map((s) => ({
        href: `/settings?tab=${s}`,
        labelKey: s,
        settingsSection: s,
        query: { key: "tab", value: s },
      })),
    })),
  },
];

export function activeModule(pathname: string): NavModule | null {
  return (
    NAV_MODULES.find((m) => m.match.some((p) => pathname === p || pathname.startsWith(p + "/"))) ??
    null
  );
}

/**
 * The active item inside a module: query-param items compare the param
 * (missing param = the module's default value); path items pick the
 * longest matching prefix so /broadcasts/lists beats /broadcasts.
 */
export function isItemActive(
  item: ModuleItem,
  siblings: ModuleItem[],
  pathname: string,
  params: URLSearchParams,
): boolean {
  if (item.query) {
    const base = item.href.split("?")[0];
    if (pathname !== base) return false;
    const raw = params.get(item.query.key);
    if (item.query.key === "tab") return resolveSection(raw) === item.query.value;
    return (raw ?? "all") === item.query.value;
  }
  const matches = (href: string) => pathname === href || pathname.startsWith(href + "/");
  if (!matches(item.href)) return false;
  return !siblings.some(
    (s) => !s.query && s.href !== item.href && s.href.length > item.href.length && matches(s.href),
  );
}
