import { useMemo } from 'react';
import {
  ArrowLeftRight,
  FileText,
  Keyboard,
  Search,
  X,
  type LucideIcon,
} from 'lucide-react';
import { altKeyLabel, isMac, modKeyLabel } from '../../platform';
import { Modal } from './Modal';

interface ShortcutItem {
  label: string;
  /** Each inner array is one alternative chord; tokens become kbd chips. */
  keys: string[][];
}

interface ShortcutGroup {
  title: string;
  icon: LucideIcon;
  items: ShortcutItem[];
}

function buildGroups(): ShortcutGroup[] {
  const mod = modKeyLabel();
  const alt = altKeyLabel();
  const shift = isMac ? '⇧' : 'Shift';
  const enter = isMac ? '↵' : 'Enter';

  return [
    {
      title: '文件',
      icon: FileText,
      items: [
        { label: '打开左侧文件', keys: [[mod, 'O']] },
        { label: '打开右侧文件', keys: [[mod, shift, 'O']] },
        { label: '保存全部修改', keys: [[mod, 'S']] },
        { label: '新建对比', keys: [[mod, 'N']] },
        { label: '导出 HTML 报告', keys: [[mod, shift, 'E']] },
        { label: '编辑左侧 / 右侧文本', keys: [['应用菜单']] },
        { label: '另存为左侧 / 右侧', keys: [['应用菜单']] },
      ],
    },
    {
      title: '差异导航与合并',
      icon: ArrowLeftRight,
      items: [
        { label: '下一处差异', keys: [[alt, '↓'], ['F7']] },
        { label: '上一处差异', keys: [[alt, '↑'], [shift, 'F7']] },
        { label: '复制到右侧', keys: [[mod, alt, '→']] },
        { label: '复制到左侧', keys: [[mod, alt, '←']] },
        { label: '交换左右两侧', keys: [[mod, shift, 'X']] },
        { label: '仅显示差异', keys: [[mod, shift, 'D']] },
        { label: '自动换行', keys: [[mod, alt, 'W']] },
        { label: '差异列表', keys: [[mod, 'B']] },
      ],
    },
    {
      title: '查找与视图',
      icon: Search,
      items: [
        { label: '查找', keys: [[mod, 'F']] },
        { label: '放大代码字号', keys: [[mod, '=']] },
        { label: '缩小代码字号', keys: [[mod, '-']] },
        { label: '重置缩放', keys: [[mod, '0']] },
        { label: '撤销', keys: [[mod, 'Z']] },
        { label: '重做', keys: [[mod, shift, 'Z']] },
        { label: '切换主题', keys: [['标题栏按钮']] },
      ],
    },
    {
      title: '帮助与编辑',
      icon: Keyboard,
      items: [
        { label: '快捷键面板', keys: [['?'], ['应用菜单']] },
        { label: '应用编辑 / 开始对比', keys: [[mod, enter]] },
        { label: '取消编辑 / 关闭搜索或弹窗', keys: [['Esc']] },
        { label: '退出全屏（空闲时）', keys: [['Esc']] },
        { label: '确认弹窗中的继续 / 取消', keys: [['↵'], ['Esc']] },
      ],
    },
  ];
}

function KeyChord({ tokens }: { tokens: string[] }) {
  if (tokens.length === 1 && (tokens[0] === '应用菜单' || tokens[0] === '标题栏按钮')) {
    return <span className="kbd-text">{tokens[0]}</span>;
  }
  return (
    <span className="kbd-chord">
      {tokens.map((token) => (
        <kbd key={token} className="kbd">
          {token}
        </kbd>
      ))}
    </span>
  );
}

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  const groups = useMemo(buildGroups, []);
  const mod = modKeyLabel();
  const enter = isMac ? '↵' : 'Enter';

  return (
    <Modal
      onClose={onClose}
      labelledBy="shortcuts-title"
      className="modal-shortcuts"
      testId="shortcuts-modal"
      width={780}
    >
      <div className="modal-inner">
        <div className="modal-head">
          <span className="modal-head-icon is-shortcuts" aria-hidden="true">
            <Keyboard size={18} strokeWidth={1.8} />
          </span>
          <div className="modal-head-copy">
            <h2 className="modal-title" id="shortcuts-title">
              键盘快捷键
            </h2>
            <div className="modal-subtitle">
              输入框聚焦时保留原生文本编辑；编辑区内 {mod}
              {enter} 应用、Esc 取消，{mod}F、{mod}S 等全局键仍然生效。
            </div>
          </div>
          <button
            type="button"
            className="icon-btn icon-btn--sm modal-close"
            data-testid="shortcuts-close"
            aria-label="关闭"
            title="关闭 (Esc)"
            onClick={onClose}
          >
            <X size={16} strokeWidth={2} />
          </button>
        </div>
        <div className="shortcut-groups">
          {groups.map((group) => {
            const Icon = group.icon;
            return (
              <section key={group.title} className="shortcut-group">
                <h3 className="shortcut-group-title">
                  <Icon size={13} strokeWidth={1.9} />
                  {group.title}
                </h3>
                <ul className="shortcut-list">
                  {group.items.map((item) => (
                    <li key={item.label} className="shortcut-row">
                      <span className="shortcut-label">{item.label}</span>
                      <span className="shortcut-keys">
                        {item.keys.map((alt, index) => (
                          <span key={index} className="shortcut-alt">
                            {index > 0 ? (
                              <span className="shortcut-or" aria-hidden="true">
                                或
                              </span>
                            ) : null}
                            <KeyChord tokens={alt} />
                          </span>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
        <div className="modal-foot">
          <span className="shortcut-foot-note">提示：按 ? 可随时打开此面板；全屏时把指针移到屏幕顶部可唤出标题栏</span>
          <div className="modal-actions">
            <button
              type="button"
              className="btn btn--outline"
              data-testid="shortcuts-done"
              data-autofocus
              onClick={onClose}
            >
              知道了
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
