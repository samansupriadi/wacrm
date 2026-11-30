import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  Bot,
  GitBranch,
  Inbox,
  Radio,
  ShieldCheck,
  Users,
  Workflow,
  Zap,
} from "lucide-react";

import { createClient } from "@/lib/supabase/server";
import { appName } from "@/lib/brand";
import { getPublicPricing } from "@/lib/billing/public";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { PricingGrid } from "@/components/marketing/pricing-grid";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Landing");
  return {
    title: { absolute: `${appName()} — ${t("metaTitle")}` },
    description: t("metaDescription"),
    robots: { index: true, follow: true },
  };
}

/**
 * Public landing page. Signed-in users go straight to the app, as
 * before; everyone else sees the product + pricing.
 */
export default async function RootPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) redirect("/dashboard");

  const t = await getTranslations("Landing");
  const pricing = await getPublicPricing();

  const features = [
    { icon: Inbox, key: "inbox" },
    { icon: Users, key: "contacts" },
    { icon: GitBranch, key: "pipelines" },
    { icon: Radio, key: "broadcasts" },
    { icon: Zap, key: "automations" },
    { icon: Workflow, key: "flows" },
    { icon: Bot, key: "ai" },
    { icon: ShieldCheck, key: "official" },
  ] as const;

  return (
    <MarketingShell>
      <section className="mx-auto max-w-6xl px-4 pt-16 pb-12 text-center sm:pt-24">
        <span className="inline-block rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
          {t("hero.badge")}
        </span>
        <h1 className="mx-auto mt-4 max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
          {t("hero.title")}
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-muted-foreground">{t("hero.subtitle")}</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link
            href="/signup"
            className="rounded-lg bg-primary px-5 py-2.5 font-medium text-primary-foreground hover:bg-primary/90"
          >
            {pricing.trialDays > 0 ? t("hero.ctaTrial", { days: pricing.trialDays }) : t("hero.cta")}
          </Link>
          <Link href="/pricing" className="rounded-lg border border-border px-5 py-2.5 font-medium hover:bg-muted">
            {t("hero.secondary")}
          </Link>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">{t("hero.noCard")}</p>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-12">
        <h2 className="text-center text-2xl font-bold">{t("features.title")}</h2>
        <p className="mx-auto mt-2 max-w-2xl text-center text-muted-foreground">{t("features.subtitle")}</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {features.map(({ icon: Icon, key }) => (
            <div key={key} className="rounded-xl border border-border bg-card p-5">
              <Icon className="size-5 text-primary" />
              <h3 className="mt-3 font-semibold">{t(`features.${key}.title`)}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{t(`features.${key}.desc`)}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-12">
        <h2 className="text-center text-2xl font-bold">{t("steps.title")}</h2>
        <ol className="mt-8 grid gap-4 md:grid-cols-3">
          {(["one", "two", "three"] as const).map((k, i) => (
            <li key={k} className="rounded-xl border border-border bg-card p-5">
              <span className="flex size-8 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                {i + 1}
              </span>
              <h3 className="mt-3 font-semibold">{t(`steps.${k}.title`)}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{t(`steps.${k}.desc`)}</p>
            </li>
          ))}
        </ol>
      </section>

      {pricing.plans.length > 0 && (
        <section id="harga" className="mx-auto max-w-6xl px-4 py-12">
          <h2 className="text-center text-2xl font-bold">{t("pricing.title")}</h2>
          <p className="mx-auto mt-2 mb-8 max-w-2xl text-center text-muted-foreground">{t("pricing.subtitle")}</p>
          <PricingGrid {...pricing} />
        </section>
      )}

      <section className="mx-auto max-w-6xl px-4 py-16">
        <div className="rounded-2xl bg-primary px-6 py-10 text-center text-primary-foreground">
          <h2 className="text-2xl font-bold">{t("finalCta.title")}</h2>
          <p className="mx-auto mt-2 max-w-xl opacity-90">{t("finalCta.subtitle")}</p>
          <Link
            href="/signup"
            className="mt-6 inline-block rounded-lg bg-background px-5 py-2.5 font-medium text-foreground hover:bg-background/90"
          >
            {t("finalCta.button")}
          </Link>
        </div>
      </section>
    </MarketingShell>
  );
}
