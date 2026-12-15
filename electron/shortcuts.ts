/**
 * Single source of truth for keyboard shortcuts that are wired natively.
 *
 * Why the main process intercepts these in `before-input-event`:
 *  - Electron on macOS delivers a real key press to BOTH the native menu
 *    accelerator and the renderer keydown listener, which would double-fire
 *    commands. `before-input-event` lets us consume the event first and send
 *    exactly one `menu:command`, while native menu clicks keep working.
 *  - Playwright / CDP key presses bypass `before-input-event` (and native
 *    menus), so the renderer's own keydown handler remains the implementation
 *    for automated tests and as the fallback when no menu is present.
 *
 * Tuning note: shortcuts whose `editable` behavior is `"native"` preserve
 * native text editing when an input / textarea / contenteditable is focused:
 *  - Cmd+Z / Cmd+Shift+Z -> webContents.undo()/redo() when editable, app-level
 *    undo/redo commands otherwise;
 *  - Alt+Up / Alt+Down -> left to the native text field when editable, app
 *    navigation commands otherwise (menus expose F7 / Shift+F7);
 *  - Cmd+Alt+Left/Right (copy to left/right) are treated as global commands.
 */

import type { MenuCommand } from '../src/shared/contracts';

export type ShortcutEditableBehavior = 'global' | 'native';
export type ShortcutMenuMode = 'native' | 'display-only';

export interface ShortcutDefinition {
  /** MenuCommand emitted when the shortcut fires. */
  command: MenuCommand;
  /** Electron accelerator string for the menu item. */
  accelerator: string;
  /** Physical key codes (KeyboardEvent.code / Input.code), layout independent. */
  codes: readonly string[];
  /** Primary modifier: Cmd on macOS, Ctrl on other platforms. */
  primary?: boolean;
  shift?: boolean;
  alt?: boolean;
  /** Extra match for Cmd/Ctrl+Shift+= ("+" on US layouts), used by zoom-in. */
  plusAlias?: boolean;
  /** Behavior when an editable field has focus. */
  editable: ShortcutEditableBehavior;
  /** How the menu item should expose the accelerator. */
  menuMode?: ShortcutMenuMode;
  /** Whether a menu item exists for this shortcut (Alt+Up/Down have none). */
  inMenu?: boolean;
}

export const SHORTCUTS: readonly ShortcutDefinition[] = [
  // File
  {
    command: 'open-left',
    accelerator: 'CmdOrCtrl+O',
    codes: ['KeyO'],
    primary: true,
    editable: 'global',
  },
  {
    command: 'open-right',
    accelerator: 'CmdOrCtrl+Shift+O',
    codes: ['KeyO'],
    primary: true,
    shift: true,
    editable: 'global',
  },
  {
    command: 'save',
    accelerator: 'CmdOrCtrl+S',
    codes: ['KeyS'],
    primary: true,
    editable: 'global',
  },
  {
    command: 'export-html',
    accelerator: 'CmdOrCtrl+Shift+E',
    codes: ['KeyE'],
    primary: true,
    shift: true,
    editable: 'global',
  },
  {
    command: 'new-compare',
    accelerator: 'CmdOrCtrl+N',
    codes: ['KeyN'],
    primary: true,
    editable: 'global',
  },
  // Edit
  {
    command: 'find',
    accelerator: 'CmdOrCtrl+F',
    codes: ['KeyF'],
    primary: true,
    editable: 'global',
  },
  {
    command: 'undo',
    accelerator: 'CmdOrCtrl+Z',
    codes: ['KeyZ'],
    primary: true,
    editable: 'native',
    menuMode: 'display-only',
  },
  {
    command: 'redo',
    accelerator: 'CmdOrCtrl+Shift+Z',
    codes: ['KeyZ'],
    primary: true,
    shift: true,
    editable: 'native',
    menuMode: 'display-only',
  },
  // Compare
  {
    command: 'copy-to-right',
    accelerator: 'CmdOrCtrl+Alt+Right',
    codes: ['ArrowRight'],
    primary: true,
    alt: true,
    editable: 'global',
    menuMode: 'display-only',
  },
  {
    command: 'copy-to-left',
    accelerator: 'CmdOrCtrl+Alt+Left',
    codes: ['ArrowLeft'],
    primary: true,
    alt: true,
    editable: 'global',
    menuMode: 'display-only',
  },
  {
    command: 'swap',
    accelerator: 'CmdOrCtrl+Shift+X',
    codes: ['KeyX'],
    primary: true,
    shift: true,
    editable: 'global',
  },
  {
    command: 'toggle-diff-only',
    accelerator: 'CmdOrCtrl+Shift+D',
    codes: ['KeyD'],
    primary: true,
    shift: true,
    editable: 'global',
  },
  {
    command: 'toggle-wrap',
    accelerator: 'CmdOrCtrl+Alt+W',
    codes: ['KeyW'],
    primary: true,
    alt: true,
    editable: 'global',
  },
  // View / zoom
  {
    command: 'toggle-sidebar',
    accelerator: 'CmdOrCtrl+B',
    codes: ['KeyB'],
    primary: true,
    editable: 'global',
  },
  {
    command: 'zoom-in',
    accelerator: 'CmdOrCtrl+=',
    codes: ['Equal', 'NumpadAdd'],
    primary: true,
    plusAlias: true,
    editable: 'global',
  },
  {
    command: 'zoom-out',
    accelerator: 'CmdOrCtrl+-',
    codes: ['Minus', 'NumpadSubtract'],
    primary: true,
    editable: 'global',
  },
  {
    command: 'zoom-reset',
    accelerator: 'CmdOrCtrl+0',
    codes: ['Digit0', 'Numpad0'],
    primary: true,
    editable: 'global',
  },
  // Navigation: F7 / Shift+F7 are shown in the menu; Alt+Up/Down are
  // renderer-visible fallbacks handled here for non-editable focus.
  {
    command: 'prev-diff',
    accelerator: 'Shift+F7',
    codes: ['F7'],
    shift: true,
    editable: 'global',
  },
  {
    command: 'next-diff',
    accelerator: 'F7',
    codes: ['F7'],
    editable: 'global',
  },
  {
    command: 'prev-diff',
    accelerator: 'Alt+Up',
    codes: ['ArrowUp'],
    alt: true,
    editable: 'native',
    inMenu: false,
  },
  {
    command: 'next-diff',
    accelerator: 'Alt+Down',
    codes: ['ArrowDown'],
    alt: true,
    editable: 'native',
    inMenu: false,
  },
];

/** Menu shortcut definition for a command, when it has one. */
export function shortcutByCommand(command: MenuCommand): ShortcutDefinition | undefined {
  return SHORTCUTS.find((shortcut) => shortcut.command === command && shortcut.inMenu !== false);
}

export interface KeyLike {
  code?: string;
  key?: string;
  meta?: boolean;
  control?: boolean;
  alt?: boolean;
  shift?: boolean;
}

/** Best-effort fallback when `code` is missing (e.g. synthetic events). */
function fallbackCode(key: string | undefined): string {
  if (!key) return '';
  if (key === '+' || key === '=') return 'Equal';
  if (key === '-') return 'Minus';
  if (key === '0') return 'Digit0';
  if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight') return key;
  if (/^F\d{1,2}$/.test(key)) return key;
  if (key.length === 1 && /[a-z]/i.test(key)) return `Key${key.toUpperCase()}`;
  return key;
}

/**
 * Match a keyboard input against the native shortcut table.
 * Modifier matching is exact so Cmd+O and Cmd+Shift+O never collide.
 */
export function matchShortcut(input: KeyLike, platform: string = process.platform): ShortcutDefinition | null {
  const isMac = platform === 'darwin';
  const primaryDown = Boolean(isMac ? input.meta : input.control);
  const primaryConflict = Boolean(isMac ? input.control : input.meta);
  const shiftDown = Boolean(input.shift);
  const altDown = Boolean(input.alt);
  const code = input.code || fallbackCode(input.key);

  if (primaryConflict) return null;

  for (const shortcut of SHORTCUTS) {
    if (primaryDown !== Boolean(shortcut.primary)) continue;
    if (altDown !== Boolean(shortcut.alt)) continue;
    if (!shortcut.plusAlias && shiftDown !== Boolean(shortcut.shift)) continue;
    if (shortcut.plusAlias) {
      // Base match (Cmd+= / Cmd+NumpadAdd) uses exact shift matching; the
      // shifted "=" key is the "+" alias. Both map to zoom-in.
      const base = shiftDown === Boolean(shortcut.shift) && shortcut.codes.includes(code);
      const plus = primaryDown && !altDown && code === 'Equal' && shiftDown;
      if (!base && !plus) continue;
      return shortcut;
    }
    if (!shortcut.codes.includes(code)) continue;
    return shortcut;
  }
  return null;
}
