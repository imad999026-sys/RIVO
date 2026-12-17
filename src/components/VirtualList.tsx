import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface VirtualListProps<T> {
  items: readonly T[];
  itemHeight: number;
  height?: number;
  overscan?: number;
  className?: string;
  innerClassName?: string;
  stickToBottom?: boolean;
  getKey?: (item: T, index: number) => string | number;
  renderItem: (item: T, index: number) => React.ReactNode;
  emptyState?: React.ReactNode;
}

/**
 * Lightweight 60fps windowing virtualizer for long lists (room chat, DM threads, gifts, rooms, tags).
 * Uses pure GPU transform positioning so only visible rows + overscan mount in the DOM.
 */
export function VirtualList<T>({
  items,
  itemHeight,
  height = 360,
  overscan = 6,
  className = '',
  innerClassName = '',
  stickToBottom = false,
  getKey,
  renderItem,
  emptyState = null,
}: VirtualListProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(height);
  const isNearBottomRef = useRef(true);

  const totalHeight = items.length * itemHeight;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateHeight = () => {
      const measured = el.clientHeight;
      if (measured > 0) setViewportHeight(measured);
    };
    updateHeight();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateHeight);
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, [height]);

  useEffect(() => {
    if (!stickToBottom) return;
    const el = containerRef.current;
    if (!el || !isNearBottomRef.current) return;
    el.scrollTop = Math.max(0, totalHeight - el.clientHeight);
    setScrollTop(el.scrollTop);
  }, [items.length, stickToBottom, totalHeight]);

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    setScrollTop(el.scrollTop);
    const distanceFromBottom = el.scrollHeight - (el.scrollTop + el.clientHeight);
    isNearBottomRef.current = distanceFromBottom < itemHeight * 2.5;
  }, [itemHeight]);

  const { startIndex, endIndex } = useMemo(() => {
    if (items.length === 0) return { startIndex: 0, endIndex: -1 };
    const start = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
    const visibleCount = Math.ceil(viewportHeight / itemHeight) + overscan * 2;
    const end = Math.min(items.length - 1, start + visibleCount);
    return { startIndex: start, endIndex: end };
  }, [items.length, scrollTop, itemHeight, viewportHeight, overscan]);

  if (items.length === 0) {
    return <div className={className}>{emptyState}</div>;
  }

  const visibleSlice: React.ReactNode[] = [];
  for (let idx = startIndex; idx <= endIndex; idx++) {
    const item = items[idx];
    const key = getKey ? getKey(item, idx) : idx;
    visibleSlice.push(
      <div
        key={key}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          transform: `translate3d(0, ${idx * itemHeight}px, 0)`,
          minHeight: `${itemHeight}px`,
        }}
      >
        {renderItem(item, idx)}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className={`overflow-y-auto overscroll-contain relative ${className}`}
      style={{ maxHeight: `${height}px` }}
    >
      <div
        className={`relative w-full ${innerClassName}`}
        style={{ height: `${totalHeight}px` }}
      >
        {visibleSlice}
      </div>
    </div>
  );
}
