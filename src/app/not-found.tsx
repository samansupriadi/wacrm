import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { SearchX } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

/**
 * App-wide 404. Replaces Next's default black page with one in the app's
 * own colours and language, with a way back to the dashboard.
 */
export default async function NotFound() {
  const t = await getTranslations("NotFound");
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 bg-background px-6 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary">
        <SearchX className="size-6" aria-hidden />
      </span>
      <p className="num text-sm font-medium text-muted-foreground">404</p>
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t("title")}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{t("body")}</p>
      <Link href="/dashboard" className={buttonVariants({ className: "mt-2" })}>
        {t("home")}
      </Link>
    </main>
  );
}
