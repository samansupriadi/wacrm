"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";

import type { InteractiveValidation } from "@/lib/whatsapp/interactive";

type InteractiveFailure = Extract<InteractiveValidation, { ok: false }>;

/**
 * `validateInteractivePayload` returns an English `error` for logs and
 * API responses plus a stable `code`; the UI shows the translated text
 * for that code so a validation message matches the user's locale.
 */
export function useInteractiveErrorText(): (failure: InteractiveFailure) => string {
  const t = useTranslations("Interactive.errors");
  return useCallback(
    (failure: InteractiveFailure) => t(failure.code, failure.params),
    [t],
  );
}
