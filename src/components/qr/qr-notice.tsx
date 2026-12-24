"use client";

import { useId } from "react";
import { BrandName } from "@/components/shared/brand-name";

/** The status of QR Resets, as a small sidenote. The wording is the owner's. */
export function QrNotice({ className }: { className?: string }) {
  const title = useId();
  const link = "font-semibold text-primary underline underline-offset-2";
  return (
    <aside
      aria-labelledby={title}
      data-testid="qr-notice"
      className={`border-l-2 border-primary/50 pl-3 text-left text-[11px] leading-relaxed text-muted-foreground ${className ?? ""}`}
    >
      <p id={title} className="font-semibold text-foreground">A note before you read on</p>
      <p className="mt-1">
        This is the first version of <BrandName name="QR Resets" />. The figures and details don’t show the full picture yet,
        and some may not line up. We’re still mapping things out and looking for help getting started.
      </p>
      <p className="mt-1">
        <BrandName name="QR Resets" /> is not yet operational. None of the plans described here can be requested, funded, or
        delivered at this time. No button on this page submits your information to anyone, and we cannot provide assistance
        yet.
      </p>
      <p className="mt-1">
        If you need help now, <BrandName name="ResourceCite" /> lists organizations you can contact today. In an emergency,
        call <a className={link} href="tel:911">911</a>. In a crisis, call or text <a className={link} href="tel:988">988</a>.
      </p>
    </aside>
  );
}
