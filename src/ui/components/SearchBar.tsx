import { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { cx } from '../utils/format';

interface SearchBarProps {
  query: string;
  caseSensitive: boolean;
  count: number;
  activeIndex: number;
  focusTick: number;
  onQueryChange: (value: string) => void;
  onToggleCase: () => void;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
}

export function SearchBar({
  query,
  caseSensitive,
  count,
  activeIndex,
  focusTick,
  onQueryChange,
  onToggleCase,
  onNext,
  onPrev,
  onClose,
}: SearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const timer = window.setTimeout(() => {
      input.focus();
      input.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [focusTick]);

  const hasMatches = count > 0 && query.length > 0;
  const current = hasMatches ? Math.min(activeIndex, count - 1) + 1 : 0;
  const total = hasMatches ? count : 0;
  const countText = `${current} / ${total}`;

  return (
    <div className="search-bar" role="search" data-testid="search-bar" aria-label="在左右两栏中查找">
      <span className="search-icon" aria-hidden="true">
        <Search size={15} strokeWidth={1.9} />
      </span>
      <input
        ref={inputRef}
        type="text"
        className="search-input"
        data-testid="search-input"
        aria-label="查找内容"
        placeholder="在左右两栏中查找…"
        value={query}
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            if (event.shiftKey) onPrev();
            else onNext();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
      />
      <span
        className={cx('search-count', !hasMatches && 'is-empty')}
        data-testid="search-count"
        aria-live="polite"
        aria-label={`匹配 ${current} / ${total}`}
      >
        {countText}
      </span>
      <span className="search-divider" aria-hidden="true" />
      <button
        type="button"
        className={cx('search-btn search-btn--case', caseSensitive && 'is-active')}
        data-testid="search-case"
        aria-label="区分大小写"
        aria-pressed={caseSensitive}
        title="区分大小写 (Aa)"
        onClick={onToggleCase}
      >
        Aa
      </button>
      <button
        type="button"
        className="search-btn"
        data-testid="search-prev"
        aria-label="上一个匹配"
        title="上一个匹配 (⇧Enter)"
        disabled={!hasMatches}
        onClick={onPrev}
      >
        <ChevronUp size={15} strokeWidth={2} />
      </button>
      <button
        type="button"
        className="search-btn"
        data-testid="search-next"
        aria-label="下一个匹配"
        title="下一个匹配 (Enter)"
        disabled={!hasMatches}
        onClick={onNext}
      >
        <ChevronDown size={15} strokeWidth={2} />
      </button>
      <button
        type="button"
        className="search-btn search-btn--close"
        data-testid="search-close"
        aria-label="关闭查找"
        title="关闭查找 (Esc)"
        onClick={onClose}
      >
        <X size={15} strokeWidth={2} />
      </button>
    </div>
  );
}
