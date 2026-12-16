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
        !focused && 'is-blurred',
      )}
      data-testid="titlebar"
      data-fullscreen={fullscreen ? 'true' : 'false'}
      onDoubleClick={(event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest('button, .no-drag')) return;
        if (fullscreen) toggleWindowFullscreen();
        else toggleWindowMaximize();
      }}
    >
      {showControls && !fullscreen ? (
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

      {fullscreen ? (
        <div className="titlebar-brand titlebar-brand--fullscreen" data-testid="titlebar-brand">
          {comparisonTitle ? (
            <span className="titlebar-doc" title={comparisonTitle}>
              {comparisonTitle}
            </span>
          ) : null}
        </div>
      ) : (
        <div className="titlebar-brand" data-testid="titlebar-brand">
          <img
            className="brand-mark"
            data-testid="brand-mark"
            src={brandMark}
            alt=""
            width={24}
            height={24}
            draggable={false}
          />
          <span className="brand-name" data-testid="brand-name">
            DiffCompare
          </span>
          {comparisonTitle ? (
            <>
              <span className="brand-divider" aria-hidden="true" />
              <span className="titlebar-doc" title={comparisonTitle}>
                {comparisonTitle}
              </span>
            </>
          ) : null}
        </div>
      )}

      <div className="titlebar-actions no-drag" data-testid="titlebar-actions">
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
        {fullscreen ? (
          <>
            <span className="titlebar-sep" aria-hidden="true" />
            <button
              type="button"
              className="titlebar-exit-fullscreen"
              data-testid="exit-fullscreen"
              aria-label="退出全屏"
              title="退出全屏 (Esc)"
              onClick={() => toggleWindowFullscreen()}
            >
              <Minimize2 size={13} strokeWidth={2.2} />
              退出全屏
              <kbd className="kbd kbd--tiny">Esc</kbd>
            </button>
          </>
        ) : null}
      </div>
    </header>
  );
}
