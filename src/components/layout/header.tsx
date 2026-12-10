"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Bell, LogOut, Menu, MessageSquare, Settings as SettingsIcon, User } from "lucide-react";

import { cn } from "@/lib/utils";
import { appName } from "@/lib/brand";
import { useAuth } from "@/hooks/use-auth";
import { useUnreadNotifications } from "@/hooks/use-unread-notifications";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ModeToggle } from "@/components/layout/mode-toggle";

const ROLE_KEY = {
  owner: "roleOwner",
  admin: "roleAdmin",
  agent: "roleAgent",
  viewer: "roleViewer",
} as const;

interface HeaderProps {
  /** Opens the navigation drawer; the button only shows below lg. */
  onOpenSidebar?: () => void;
}

/**
 * Full-width top bar: product name on the left; theme, notifications
 * and the account menu on the right. Page titles live in the pages and
 * the module panel, so the bar doesn't repeat them.
 */
export function Header({ onOpenSidebar }: HeaderProps) {
  const t = useTranslations("Header");
  const tn = useTranslations("Nav");
  const ts = useTranslations("Sidebar");
  const { profile, account, accountRole, signOut } = useAuth();
  const unread = useUnreadNotifications();

  const name = profile?.full_name ?? t("defaultUser");
  const initial =
    profile?.full_name?.charAt(0)?.toUpperCase() ??
    profile?.email?.charAt(0)?.toUpperCase() ??
    "U";
  const role = accountRole ? ts(ROLE_KEY[accountRole]) : null;

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-sidebar pl-2 pr-3 lg:pl-3.5">
      <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          onClick={onOpenSidebar}
          aria-label={t("openMenu")}
          className="flex size-10 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:hidden"
        >
          <Menu className="size-5" />
        </button>
        <Link href="/dashboard" className="flex items-center gap-2 rounded-md px-1 py-1">
          <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <MessageSquare className="size-4" strokeWidth={2} />
          </span>
          <span className="text-sm font-medium text-foreground">{appName()}</span>
        </Link>
        {account?.name ? (
          <>
            <span aria-hidden className="mx-2 hidden h-5 w-px bg-border sm:block" />
            <span className="hidden truncate text-sm text-muted-foreground sm:block" title={account.name}>
              {account.name}
            </span>
          </>
        ) : null}
      </div>

      <div className="flex items-center gap-1">
        <ModeToggle />
        <Link
          href="/notifications"
          aria-label={unread > 0 ? tn("unreadNotifications", { count: unread }) : tn("notifications")}
          className="relative flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Bell className="size-[18px]" strokeWidth={1.75} />
          {unread > 0 ? (
            <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-medium tabular-nums text-primary-foreground">
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </Link>

        <DropdownMenu>
          <DropdownMenuTrigger
            className="ml-1 flex items-center gap-2.5 rounded-md py-1 pl-1 pr-2 transition-colors hover:bg-muted focus:bg-muted focus:outline-none data-popup-open:bg-muted"
            aria-label={t("openAccountMenu")}
          >
            <Avatar className="size-7">
              {profile?.avatar_url ? <AvatarImage src={profile.avatar_url} alt={name} /> : null}
              <AvatarFallback className="bg-muted text-xs font-medium text-foreground">{initial}</AvatarFallback>
            </Avatar>
            <span className="hidden text-left leading-tight sm:block">
              <span className="block max-w-40 truncate text-sm font-medium text-foreground">{name}</span>
              {role ? <span className="block text-xs text-muted-foreground">{role}</span> : null}
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={6} className="min-w-60 bg-popover text-popover-foreground ring-border">
            <div className="px-2 py-1.5">
              <p className="truncate text-sm font-medium text-foreground">{name}</p>
              <p className="truncate text-xs text-muted-foreground">{profile?.email ?? ""}</p>
              {account?.name ? (
                <p className={cn("mt-1 truncate text-xs text-muted-foreground")}>
                  {account.name}
                  {role ? ` · ${role}` : ""}
                </p>
              ) : null}
            </div>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem
              render={<Link href="/settings?tab=profile" className="text-popover-foreground focus:bg-accent focus:text-accent-foreground" />}
            >
              <User className="size-4" />
              {t("menuProfile")}
            </DropdownMenuItem>
            <DropdownMenuItem
              render={<Link href="/settings" className="text-popover-foreground focus:bg-accent focus:text-accent-foreground" />}
            >
              <SettingsIcon className="size-4" />
              {t("menuSettings")}
            </DropdownMenuItem>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem onClick={signOut} className="text-popover-foreground focus:bg-accent focus:text-accent-foreground">
              <LogOut className="size-4" />
              {t("menuSignOut")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
