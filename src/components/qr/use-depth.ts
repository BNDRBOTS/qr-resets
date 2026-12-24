"use client";

import { useEffect, type RefObject } from "react";

/** Tilts the card under a mouse pointer and moves a light across it. */
export function useDepth(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = root.current;
    if (!element || !window.matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)").matches) return;
    let card: HTMLElement | null = null;
    const reset = () => {
      card?.style.removeProperty("transform");
      card?.removeAttribute("data-tilting");
      card = null;
    };
    const move = (event: PointerEvent) => {
      const next = (event.target as Element).closest<HTMLElement>(".bndr-card");
      if (next !== card) reset();
      if (!next) return;
      card = next;
      const box = card.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width;
      const y = (event.clientY - box.top) / box.height;
      // Large panels tilt less, so their text stays comfortable to read.
      const max = Math.min(9, 2600 / Math.max(box.width, box.height));
      card.setAttribute("data-tilting", "");
      card.style.setProperty("--glare-x", `${x * 100}%`);
      card.style.setProperty("--glare-y", `${y * 100}%`);
      card.style.transform = `perspective(900px) rotateX(${(0.5 - y) * max}deg) rotateY(${(x - 0.5) * max}deg) translateZ(12px)`;
    };
    element.addEventListener("pointermove", move, { passive: true });
    element.addEventListener("pointerleave", reset);
    return () => {
      reset();
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerleave", reset);
    };
  }, [root]);
}
