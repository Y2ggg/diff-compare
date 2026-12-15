/**
 * Native Chinese application menu for DiffCompare.
 *
 * Shortcut strategy (verified on Electron 45 / macOS):
 *  - The main process intercepts native shortcuts in `before-input-event`
 *    (see electron/shortcuts.ts) so a real key press triggers exactly one
 *    `menu:command` and never double-fires through the renderer keydown
 *    listener. Menu accelerators below mirror that table for display and as
 *    an OS-level fallback.
 *  - Undo/redo and copy-to-left/right are shown in the menu as display-only
 *    accelerators (`registerAccelerator: false`) so they cannot preempt the
 *    main process's editable-aware handling.
 *  - Playwright/CDP key presses bypass native menus and `before-input-event`;
 *    the renderer's keydown handler covers those (and browser preview).
 *
 * Menu items are never disabled based on application state (the main process
 * has no document state); the renderer ignores commands that do not apply.
 */

import { app, Menu, type MenuItemConstructorOptions } from 'electron';
import { APP_NAME } from '../src/shared/contracts';
import type { MenuCommand } from '../src/shared/contracts';
import { shortcutByCommand } from './shortcuts';

const isMac = process.platform === 'darwin';

export interface MenuBuildOptions {
  /** Send a command to the renderer (queued by main if it is not ready yet). */
  sendCommand: (command: MenuCommand) => void;
  /** Show developer items (reload / devtools) in the View menu. */
  isDev?: boolean;
}

function separator(): MenuItemConstructorOptions {
  return { type: 'separator' };
}

// The active command sink is set by buildApplicationMenu; module-level so
// commandItem can stay a small pure helper.
let sendCommandRef: (command: MenuCommand) => void = () => {};
let isDevRef = false;

/**
 * Build a menu item for a MenuCommand, deriving its accelerator and display
 * mode from the shared shortcut table (or none when the command has no
 * shortcut, e.g. save-as / edit / toggles).
 */
function commandItem(label: string, command: MenuCommand): MenuItemConstructorOptions {
  const shortcut = shortcutByCommand(command);
  const item: MenuItemConstructorOptions = {
    label,
    click: () => {
      try {
        sendCommandRef(command);
      } catch (error) {
        console.error(`[menu] failed to dispatch "${command}"`, error);
      }
    },
  };
  if (shortcut) {
    if (shortcut.menuMode === 'display-only') {
      // macOS: show the shortcut but do not register it with the system; the
      // main process handles the key itself. Other platforms omit it entirely
      // so the renderer keydown handler is the single implementation.
      if (isMac) {
        item.accelerator = shortcut.accelerator;
        item.registerAccelerator = false;
      }
    } else {
      item.accelerator = shortcut.accelerator;
    }
  }
  return item;
}

function buildTemplate(): MenuItemConstructorOptions[] {
  const cmd = commandItem;

  const appMenu: MenuItemConstructorOptions = {
    label: APP_NAME,
    submenu: [
      { role: 'about', label: `关于 ${APP_NAME}` },
      separator(),
      { role: 'services', label: '服务' },
      separator(),
      { role: 'hide', label: `隐藏 ${APP_NAME}` },
      { role: 'hideOthers', label: '隐藏其他' },
      { role: 'unhide', label: '显示全部' },
      separator(),
      { role: 'quit', label: `退出 ${APP_NAME}` },
    ],
  };

  const fileMenu: MenuItemConstructorOptions = {
    label: '文件',
    submenu: [
      cmd('打开左侧文件…', 'open-left'),
      cmd('打开右侧文件…', 'open-right'),
      separator(),
      cmd('保存', 'save'),
      cmd('另存为左侧…', 'save-as-left'),
      cmd('另存为右侧…', 'save-as-right'),
      separator(),
      cmd('导出 HTML 对比报告…', 'export-html'),
      cmd('导出 Unified Diff (.patch)…', 'export-patch'),
      separator(),
      cmd('新建对比', 'new-compare'),
      separator(),
      { role: 'close', label: '关闭窗口' },
    ],
  };

  const editMenu: MenuItemConstructorOptions = {
    label: '编辑',
    submenu: [
      cmd('撤销', 'undo'),
      cmd('重做', 'redo'),
      separator(),
      { role: 'cut', label: '剪切' },
      { role: 'copy', label: '复制' },
      { role: 'paste', label: '粘贴' },
      { role: 'selectAll', label: '全选' },
      separator(),
      cmd('查找…', 'find'),
      separator(),
      cmd('编辑左侧文本…', 'edit-left'),
      cmd('编辑右侧文本…', 'edit-right'),
    ],
  };

  const compareMenu: MenuItemConstructorOptions = {
    label: '对比',
    submenu: [
      cmd('上一处差异', 'prev-diff'),
      cmd('下一处差异', 'next-diff'),
      separator(),
      cmd('复制到右侧', 'copy-to-right'),
      cmd('复制到左侧', 'copy-to-left'),
      cmd('交换左右', 'swap'),
      separator(),
      cmd('仅显示差异', 'toggle-diff-only'),
      cmd('忽略大小写', 'toggle-ignore-case'),
      cmd('忽略空白', 'toggle-ignore-whitespace'),
      cmd('自动换行', 'toggle-wrap'),
    ],
  };

  const viewMenu: MenuItemConstructorOptions = {
    label: '查看',
    submenu: [
      cmd('切换主题', 'toggle-theme'),
      cmd('差异列表', 'toggle-sidebar'),
      separator(),
      cmd('放大', 'zoom-in'),
      cmd('缩小', 'zoom-out'),
      cmd('重置缩放', 'zoom-reset'),
      separator(),
      { role: 'togglefullscreen', label: '切换全屏' },
      ...(isDevRef
        ? [
            separator(),
            { role: 'reload', label: '重新加载' } as MenuItemConstructorOptions,
            {
              role: 'toggleDevTools',
              label: '开发者工具',
              accelerator: 'CmdOrCtrl+Alt+I',
            } as MenuItemConstructorOptions,
          ]
        : []),
    ],
  };

  const windowMenu: MenuItemConstructorOptions = {
    label: '窗口',
    role: 'windowMenu',
    submenu: [
      { role: 'minimize', label: '最小化' },
      { role: 'zoom', label: '缩放窗口' },
      separator(),
      { role: 'front', label: '前置全部窗口' },
    ],
  };

  const helpMenu: MenuItemConstructorOptions = {
    label: '帮助',
    role: 'help',
    submenu: [
      cmd('键盘快捷键', 'shortcuts'),
      separator(),
      {
        label: `关于 ${APP_NAME}`,
        click: () => {
          try {
            app.showAboutPanel();
          } catch (error) {
            console.error('[menu] failed to show about panel', error);
          }
        },
      },
    ],
  };

  const menus: MenuItemConstructorOptions[] = [];
  if (isMac) menus.push(appMenu);
  menus.push(fileMenu, editMenu, compareMenu, viewMenu, windowMenu, helpMenu);
  if (!isMac) {
    // Non-macOS platforms have no app menu; expose quit in the File menu.
    (fileMenu.submenu as MenuItemConstructorOptions[]).push(separator(), {
      role: 'quit',
      label: `退出 ${APP_NAME}`,
    });
  }
  return menus;
}

/** Build the application menu. */
export function buildApplicationMenu(options: MenuBuildOptions): Menu {
  sendCommandRef = options.sendCommand;
  isDevRef = Boolean(options.isDev);
  return Menu.buildFromTemplate(buildTemplate());
}

/** Build the right-click context menu for editable fields / selected text. */
export function buildContextMenu(params: {
  isEditable?: boolean;
  selectionText?: string;
}): Menu | null {
  const template: MenuItemConstructorOptions[] = [];
  if (params.isEditable) {
    template.push(
      { role: 'undo', label: '撤销' },
      { role: 'redo', label: '重做' },
      separator(),
      { role: 'cut', label: '剪切' },
      { role: 'copy', label: '复制' },
      { role: 'paste', label: '粘贴' },
      separator(),
      { role: 'selectAll', label: '全选' },
    );
  } else if (params.selectionText && params.selectionText.trim().length > 0) {
    template.push({ role: 'copy', label: '复制' }, { role: 'selectAll', label: '全选' });
  }
  if (template.length === 0) return null;
  return Menu.buildFromTemplate(template);
}
