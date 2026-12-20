"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Scroll driver for the landing story. It writes the section's progress (0..1)
 * to `--p`; the CSS does the reveal. Without JS, or with reduced motion,
 * `data-live` is never set and the static layout shows every beat.
 */
export function StoryScroll({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.dataset.live = "1";

    let frame = 0;
    let last = -1;

    const update = () => {
      frame = 0;
      const rect = el.getBoundingClientRect();
      const span = rect.height - window.innerHeight;
      const p = span > 0 ? Math.min(1, Math.max(0, -rect.top / span)) : 1;
      if (p === last) return;
      last = p;
      el.style.setProperty("--p", p.toFixed(4));
    };

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const onResize = () => {
      last = -1;
      onScroll();
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      delete el.dataset.live;
    };
  }, []);

  return (
    <section ref={ref} id="story" className="story" aria-labelledby="story-title">
      {children}
    </section>
  );
}
