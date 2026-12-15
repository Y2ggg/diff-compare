import { useEffect, useState } from 'react';
import {
  Keyboard,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Plus,
  Redo2,
  Sun,
  Undo2,
  X,
} from 'lucide-react';
import brandMark from '../../assets/brand-mark.svg';
import {
  closeWindow,
  isElectron,
  isMac,
  minimizeWindow,
  modKeyLabel,
  toggleWindowFullscreen,
  toggleWindowMaximize,
} from '../../platform';
import type { WindowState } from '../../shared/contracts';
import type { ThemeMode } from '../types';
import { cx } from '../utils/format';

interface TitlebarProps {
  comparisonTitle: string | null;
  canUndo: boolean;
  canRedo: boolean;
  theme: ThemeMode;
  windowState: WindowState;
  onNewCompare: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onShortcuts: () => void;
  onToggleTheme: () => void;
}

/** Distance from the top edge that reveals the bar in fullscreen. */
const FULLSCREEN_REVEAL_ZONE = 6;
const TITLEBAR_HIDE_Y = 56;

export function Titlebar({
  comparisonTitle,
  canUndo,
  canRedo,
  theme,
  windowState,
  onNewCompare,
  onUndo,
  onRedo,
  onShortcuts,
  onToggleTheme,
}: TitlebarProps) {
  const mod = modKeyLabel();
  const ThemeIcon = theme === 'dark' ? Sun : Moon;
  const themeLabel = theme === 'dark' ? '切换到浅色主题' : '切换到深色主题';
  const { fullscreen, maximized, focused } = windowState;
  const [revealed, setRevealed] = useState(false);

  // In fullscreen the whole titlebar is hidden (no reserved traffic-light gap,
  // no brand row); moving the pointer to the top edge reveals it like a native
  // macOS fullscreen window.
  useEffect(() => {
    if (!fullscreen) {
      setRevealed(false);
      return;
    }
    const onMouseMove = (event: MouseEvent) => {
      if (event.clientY <= FULLSCREEN_REVEAL_ZONE) {
        setRevealed(true);
      } else if (event.clientY > TITLEBAR_HIDE_Y) {
        setRevealed(false);
      }
    };
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMouseMove);
  }, [fullscreen]);

  const showControls = isElectron;
  const greenIsFullscreen = isMac;
  const greenLabel = fullscreen
    ? '退出全屏'
    : greenIsFullscreen
      ? `进入全屏 (${mod}⌃F)`
      : maximized
        ? '还原窗口'
        : '最大化';
  const GreenIcon = fullscreen || (maximized && !greenIsFullscreen) ? Minimize2 : Maximize2;

  return (
    <header
      className={cx(
        'titlebar',
        'drag-region',
        fullscreen && 'titlebar--fullscreen',
        fullscreen && revealed && 'is-revealed',
        !focused && 'is-blurred',
      )}
      data-testid="titlebar"
      data-fullscreen={fullscreen ? 'true' : 'false'}
      onMouseEnter={() => {
        if (fullscreen) setRevealed(true);
      }}
      onMouseLeave={() => {
        if (fullscreen) setRevealed(false);
      }}
      onDoubleClick={(event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest('button, .no-drag')) return;
        if (fullscreen) toggleWindowFullscreen();
        else toggleWindowMaximize();
      }}
    >
      {showControls ? (
        <div className="window-controls no-drag" data-testid="window-controls">
          <button
            type="button"
            className="traffic-light traffic-light--close"
            data-testid="window-close"
            aria-label="关闭窗口"
            title="关闭"
            onClick={() => closeWindow()}
          >
            <X size={8} strokeWidth={2.6} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="traffic-light traffic-light--minimize"
            data-testid="window-minimize"
            aria-label="最小化窗口"
            title="最小化"
            onClick={() => minimizeWindow()}
          >
            <Minus size={8} strokeWidth={2.8} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="traffic-light traffic-light--green"
            data-testid="window-toggle"
            aria-label={greenLabel}
            title={greenLabel}
            onClick={() => {
              if (greenIsFullscreen) toggleWindowFullscreen();
              else toggleWindowMaximize();
            }}
          >
            <GreenIcon size={8} strokeWidth={2.4} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <div className="titlebar-brand">
        <img className="brand-mark" src={brandMark} alt="" width={24} height={24} draggable={false} />
        <span className="brand-name">DiffCompare</span>
        {comparisonTitle ? (
          <>
            <span className="brand-divider" aria-hidden="true" />
            <span className="titlebar-doc" title={comparisonTitle}>
              {comparisonTitle}
            </span>
          </>
        ) : null}
      </div>

      <div className="titlebar-actions no-drag">
        <button
          type="button"
          className="icon-btn"
          data-testid="new-compare"
          aria-label="新建对比"
          title={`新建对比 (${mod}N)`}
          onClick={onNewCompare}
        >
          <Plus size={17} strokeWidth={1.9} />
        </button>
        <span className="titlebar-sep" aria-hidden="true" />
        <button
          type="button"
          className="icon-btn"
          data-testid="undo"
          aria-label="撤销"
          title={canUndo ? `撤销 (${mod}Z)` : '没有可撤销的操作'}
          onClick={onUndo}
          disabled={!canUndo}
        >
          <Undo2 size={16} strokeWidth={1.9} />
        </button>
        <button
          type="button"
          className="icon-btn"
          data-testid="redo"
          aria-label="重做"
          title={canRedo ? `重做 (${mod}⇧Z)` : '没有可重做的操作'}
          onClick={onRedo}
          disabled={!canRedo}
        >
          <Redo2 size={16} strokeWidth={1.9} />
        </button>
        <span className="titlebar-sep" aria-hidden="true" />
        <button
          type="button"
          className="icon-btn"
          data-testid="shortcuts-button"
          aria-label="键盘快捷键"
          title="键盘快捷键 (?)"
          onClick={onShortcuts}
        >
          <Keyboard size={17} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          className={cx('icon-btn', 'icon-btn--theme')}
          data-testid="theme-toggle"
          aria-label={themeLabel}
          title={themeLabel}
          onClick={onToggleTheme}
        >
          <ThemeIcon size={16} strokeWidth={1.9} />
        </button>
      </div>
    </header>
  );
}
