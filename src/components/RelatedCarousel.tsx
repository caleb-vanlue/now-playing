"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import { motion } from "framer-motion";
import { HiChevronLeft, HiChevronRight } from "react-icons/hi";
import { RelatedItem } from "../../types/media";

const scrollButtonClass =
  "flex h-7 w-7 items-center justify-center rounded-full bg-gray-800/80 text-gray-300 transition-colors hover:bg-gray-700 hover:text-white aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:bg-gray-800/80 aria-disabled:hover:text-gray-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)]";

interface RelatedCarouselProps {
  items: RelatedItem[];
  loading: boolean;
}

export function RelatedCarousel({ items, loading }: RelatedCarouselProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const scrollerId = `${id}-scroller`;
  const headingId = `${id}-heading`;
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    // 1px tolerance: scroll positions can be fractional on scaled displays.
    setCanPrev(el.scrollLeft > 1);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    updateScrollState();
    el.addEventListener("scroll", updateScrollState, { passive: true });
    const observer = new ResizeObserver(updateScrollState);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", updateScrollState);
      observer.disconnect();
    };
  }, [items, loading, updateScrollState]);

  const scrollByPage = (direction: 1 | -1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    // Most of a viewport, so the partly hidden poster at the edge stays in
    // view; scroll snapping settles it on a poster boundary.
    el.scrollBy({
      left: direction * el.clientWidth * 0.8,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  };

  if (!loading && items.length === 0) return null;

  const overflows = canPrev || canNext;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.55 }}
      className="mt-4"
    >
      <div className="flex items-center justify-between mb-2 min-h-7">
        <p id={headingId} className="text-gray-400 text-sm">
          More Like This
        </p>
        {overflows && (
          <div className="flex gap-1.5">
            {/* aria-disabled rather than disabled, so a keyboard user's focus
                stays on the button when they reach the end of the row. */}
            <button
              type="button"
              aria-label="Scroll related titles left"
              aria-controls={scrollerId}
              aria-disabled={!canPrev}
              onClick={() => canPrev && scrollByPage(-1)}
              className={scrollButtonClass}
            >
              <HiChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Scroll related titles right"
              aria-controls={scrollerId}
              aria-disabled={!canNext}
              onClick={() => canNext && scrollByPage(1)}
              className={scrollButtonClass}
            >
              <HiChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      <div
        ref={scrollerRef}
        id={scrollerId}
        role="region"
        aria-labelledby={headingId}
        className="flex gap-3 overflow-x-auto py-1 snap-x snap-mandatory scrollbar-hide"
      >
        {loading
          ? Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex-shrink-0 w-20 snap-start">
                <div className="aspect-[2/3] rounded-md bg-gray-800 animate-pulse" />
                <div className="mt-1.5 h-2.5 bg-gray-800 rounded animate-pulse mx-1" />
              </div>
            ))
          : items.map((item) => (
              <a
                key={item.id}
                href={`https://www.imdb.com/find?q=${encodeURIComponent(
                  item.title + (item.year ? ` ${item.year}` : ""),
                )}&s=tt`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-shrink-0 w-28 snap-start group focus:outline-none"
              >
                <div className="aspect-[2/3] rounded-md overflow-hidden bg-gray-800 relative ring-2 ring-transparent group-hover:ring-[var(--accent)] group-focus-visible:ring-[var(--accent)] transition-all">
                  {item.thumb ? (
                    <Image
                      src={item.thumb}
                      alt={item.title}
                      fill
                      sizes="80px"
                      className="object-cover"
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center p-1 text-gray-500 text-[10px] text-center leading-tight">
                      {item.title}
                    </div>
                  )}
                </div>
                <p className="mt-1.5 text-[11px] text-center truncate px-0.5 group-hover:text-[var(--accent)] group-focus-visible:text-[var(--accent)] transition-colors leading-tight">
                  {item.title}
                </p>
                {item.year && (
                  <p className="text-[10px] text-center text-gray-500">
                    {item.year}
                  </p>
                )}
              </a>
            ))}
      </div>
    </motion.div>
  );
}
