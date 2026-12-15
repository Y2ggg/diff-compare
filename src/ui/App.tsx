import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_DIFF_OPTIONS,
  applyBlockCopy,
  buildHtmlReport,
  buildUnifiedDiff,
  computeDiff,
  normalizeEditedText,
} from '../lib';
import {
  exportTextFile,
  getWindowState,
  isElectron,
  isMac,
  notifyRendererReady,
  openFileDialog,
  readDroppedFile,
  readFileByPath,
  saveFile,
  subscribeMenuCommands,
  subscribeOpenFiles,
  subscribeWindowState,
  toggleWindowFullscreen,
} from '../platform';
import type { MenuCommand, SaveFileRequest, Side, WindowState } from '../shared/contracts';
import type {
  CopyDirection,
  DiffBlock,
  DiffOptions,
  DiffResult,
  DiffRow,
} from '../shared/model';
import { ConfirmDialog, unsavedMessage } from './components/ConfirmDialog';
import { ShortcutsModal } from './components/ShortcutsModal';
import { Statusbar } from './components/Statusbar';
import { Titlebar } from './components/Titlebar';
import { Toasts } from './components/Toasts';
import { Welcome } from './components/Welcome';
import { Workspace, type WorkspaceHandlers } from './components/Workspace';
import { useRecent } from './hooks/useRecent';
import { useTheme } from './hooks/useTheme';
import { useToasts } from './hooks/useToasts';
import { useZoom } from './hooks/useZoom';
import type {
  BlockAnchor,
  DocsState,
  DocState,
  EditingState,
  HistorySnapshot,
  HistoryState,
  ModalState,
  RecentEntry,
  ScrollRequest,
  ScrollRequestInput,
  SelectionIntent,
  ViewportMetrics,
} from './types';
import { openedToDoc, makePastedDoc } from './utils/docs';
import {
  basename,
  byteLength,
  eolLabel,
  errorMessage,
  isDirty,
  sanitizeFileName,
  stripExtension,
} from './utils/format';
import {
  buildDisplayItems,
  computeBlockPositions,
  computeGaps,
} from './utils/display';
import { isEditableElement } from './utils/dom';
import { buildHitMap, findMatches, type RowHits, type SearchMatch } from './utils/search';
import './styles/index.css';

const EMPTY_ROWS: DiffRow[] = [];
const EMPTY_BLOCKS: DiffBlock[] = [];
const EMPTY_HITS: RowHits[] = [];
const EMPTY_DOCS: DocsState = { left: null, right: null };
const SIDEBAR_STORAGE_KEY = 'diffcompare.sidebar';

function initialSidebarOpen(): boolean {
  try {
    const stored = localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (stored === 'open') return true;
    if (stored === 'closed') return false;
  } catch {
    /* ignore */
  }
  // Default closed: the comparison panes get the full width; users can open
  // the navigator from the toolbar (or Cmd+B) and the choice is remembered.
  return false;
}

interface ReadAssignment {
  side: Side;
  doc: DocState | null;
  error: unknown;
}

function isReadOk(item: ReadAssignment): item is ReadAssignment & { doc: DocState } {
  return item.doc !== null;
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const { zoom, zoomIn, zoomOut, zoomReset } = useZoom();
  const { toasts, pushToast, dismissToast } = useToasts();
  const { recent, record: recordRecent, remove: removeRecent, clear: clearRecent } = useRecent();

  const [docs, setDocs] = useState<DocsState>(EMPTY_DOCS);
  const [options, setOptions] = useState<DiffOptions>(DEFAULT_DIFF_OPTIONS);
  const [diffOnly, setDiffOnly] = useState(false);
  const [wrap, setWrap] = useState(true);
  const [expandedGaps, setExpandedGaps] = useState<Set<string>>(new Set());
  const [activeBlock, setActiveBlock] = useState<number | null>(null);
  const [historyState, setHistoryState] = useState<HistoryState>({ past: [], future: [] });
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(initialSidebarOpen);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchCase, setSearchCase] = useState(false);
  const [activeMatch, setActiveMatch] = useState(0);
  const [navTick, setNavTick] = useState(0);
  const [focusTick, setFocusTick] = useState(0);
  const [scrollRequest, setScrollRequest] = useState<ScrollRequest | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const [viewport, setViewport] = useState<ViewportMetrics>({ top: 0, height: 0, scrollHeight: 0 });
  const [windowState, setWindowState] = useState<WindowState>({
    fullscreen: false,
    maximized: false,
    focused: true,
  });
  const windowStateRef = useRef<WindowState>(windowState);
  windowStateRef.current = windowState;
  const [editing, setEditing] = useState<EditingState | null>(null);
  const editingRef = useRef<EditingState | null>(editing);
  editingRef.current = editing;

  /* ---------------------------------------------------------------------- */
  /* Refs: synchronous mirrors for event handlers and imperative effects     */
  /* ---------------------------------------------------------------------- */

  const docsRef = useRef<DocsState>(docs);
  docsRef.current = docs;
  const activeBlockRef = useRef<number | null>(activeBlock);
  activeBlockRef.current = activeBlock;
  const historyRef = useRef<HistoryState>(historyState);
  historyRef.current = historyState;
  const modalRef = useRef<ModalState>(modal);
  modalRef.current = modal;
  const searchOpenRef = useRef(searchOpen);
  searchOpenRef.current = searchOpen;
  const queryRef = useRef(query);
  queryRef.current = query;
  const activeMatchRef = useRef(activeMatch);
  activeMatchRef.current = activeMatch;
  const diffOnlyRef = useRef(diffOnly);
  diffOnlyRef.current = diffOnly;
  const expandedGapsRef = useRef<Set<string>>(expandedGaps);
  expandedGapsRef.current = expandedGaps;
  const selectionIntentRef = useRef<SelectionIntent | null>(null);
  const searchReturnFocusRef = useRef<HTMLElement | null>(null);
  const scrollNonceRef = useRef(0);

  /* ---------------------------------------------------------------------- */
  /* Derived diff state                                                      */
  /* ---------------------------------------------------------------------- */

  const { left, right } = docs;
  const hasAny = Boolean(left || right);
  const hasBoth = Boolean(left && right);

  const diff = useMemo<DiffResult | null>(() => {
    if (!left || !right) return null;
    try {
      return computeDiff(left.text, right.text, options);
    } catch {
      return null;
    }
  }, [left, right, options]);
  const diffRef = useRef<DiffResult | null>(diff);
  diffRef.current = diff;

  const rows = diff?.rows ?? EMPTY_ROWS;
  const blocks = diff?.blocks ?? EMPTY_BLOCKS;
  const stats = diff?.stats ?? null;

  const gaps = useMemo(() => computeGaps(rows), [rows]);
  const gapsRef = useRef(gaps);
  gapsRef.current = gaps;

  const displayItems = useMemo(
    () => buildDisplayItems(rows, diffOnly, expandedGaps),
    [rows, diffOnly, expandedGaps],
  );
  const blockPositions = useMemo(() => computeBlockPositions(displayItems), [displayItems]);

  const matches = useMemo<SearchMatch[]>(() => {
    if (!searchOpen || !query || !diff) return [];
    return findMatches(diff.rows, query, searchCase);
  }, [searchOpen, query, searchCase, diff]);
  const matchesRef = useRef<SearchMatch[]>(matches);
  matchesRef.current = matches;

  const hits = useMemo<RowHits[]>(() => {
    if (!searchOpen || !query || matches.length === 0) return EMPTY_HITS;
    return buildHitMap(matches, activeMatch, rows.length);
  }, [searchOpen, query, matches, activeMatch, rows.length]);

  const activeBlockFirstRow =
    activeBlock != null && blocks[activeBlock] ? blocks[activeBlock].rowStart : -1;
  const comparisonTitle = left && right ? `${left.name} ↔ ${right.name}` : left ? left.name : right ? right.name : null;

  /* ---------------------------------------------------------------------- */
  /* Stable callbacks                                                        */
  /* ---------------------------------------------------------------------- */

  const handleViewportChange = useCallback((metrics: ViewportMetrics) => {
    setViewport((prev) =>
      prev.top === metrics.top &&
      prev.height === metrics.height &&
      prev.scrollHeight === metrics.scrollHeight
        ? prev
        : metrics,
    );
  }, []);

  /* ---------------------------------------------------------------------- */
  /* Small state helpers                                                     */
  /* ---------------------------------------------------------------------- */

  function commitDocs(next: DocsState) {
    docsRef.current = next;
    setDocs(next);
  }

  function commitHistory(next: HistoryState) {
    historyRef.current = next;
    setHistoryState(next);
  }

  function requestScroll(request: ScrollRequestInput) {
    scrollNonceRef.current += 1;
    setScrollRequest({ ...request, nonce: scrollNonceRef.current } as ScrollRequest);
  }

  function captureAnchor(): BlockAnchor | null {
    const index = activeBlockRef.current;
    const currentDiff = diffRef.current;
    if (index == null || !currentDiff) return null;
    const block = currentDiff.blocks[index];
    if (!block) return null;
    return { index, leftStart: block.leftStart, rightStart: block.rightStart };
  }

  function captureSnapshot(): HistorySnapshot {
    const current = docsRef.current;
    return {
      left: current.left ? { text: current.left.text, size: current.left.size } : null,
      right: current.right ? { text: current.right.text, size: current.right.size } : null,
      activeBlock: activeBlockRef.current,
      anchor: captureAnchor(),
    };
  }

  function restoreSnapshot(snapshot: HistorySnapshot) {
    const current = docsRef.current;
    const next: DocsState = {
      left:
        current.left && snapshot.left
          ? { ...current.left, text: snapshot.left.text, size: snapshot.left.size }
          : current.left,
      right:
        current.right && snapshot.right
          ? { ...current.right, text: snapshot.right.text, size: snapshot.right.size }
          : current.right,
    };
    commitDocs(next);
  }

  function pushHistory() {
    const current = historyRef.current;
    commitHistory({
      past: [...current.past, captureSnapshot()].slice(-80),
      future: [],
    });
  }

  function resetForNewDocs() {
    editingRef.current = null;
    setEditing(null);
    commitHistory({ past: [], future: [] });
    setOptions(DEFAULT_DIFF_OPTIONS);
    setDiffOnly(false);
    setWrap(true);
    expandedGapsRef.current = new Set();
    setExpandedGaps(new Set());
    setSearchOpen(false);
    setQuery('');
    setSearchCase(false);
    setActiveMatch(0);
    searchReturnFocusRef.current = null;
    selectionIntentRef.current = null;
    activeBlockRef.current = null;
    setActiveBlock(null);
    setViewport({ top: 0, height: 0, scrollHeight: 0 });
    setScrollRequest(null);
  }

  function clearExpandedGaps() {
    expandedGapsRef.current = new Set();
    setExpandedGaps(new Set());
  }

  /* ---------------------------------------------------------------------- */
  /* Toasts                                                                  */
  /* ---------------------------------------------------------------------- */

  function showError(prefix: string, err: unknown) {
    pushToast(`${prefix}：${errorMessage(err)}`, 'error');
  }

  /* ---------------------------------------------------------------------- */
  /* Opening documents                                                       */
  /* ---------------------------------------------------------------------- */

  /**
   * Apply opened documents atomically. Clears undo history (file replacement
   * cannot be undone), and either selects the first difference or leaves the
   * workspace waiting for the missing side.
   */
  function setOpenedDocs(
    assignments: Array<{ side: Side; doc: DocState }>,
    options?: { freshUi?: boolean },
  ) {
    const previous = docsRef.current;
    const wasEmpty = !previous.left && !previous.right;
    const fresh = Boolean(options?.freshUi || wasEmpty);
    if (fresh) {
      resetForNewDocs();
    } else {
      commitHistory({ past: [], future: [] });
      clearExpandedGaps();
    }
    const next: DocsState = { ...docsRef.current };
    for (const item of assignments) next[item.side] = item.doc;
    if (next.left && next.right) {
      // Queue the selection intent BEFORE committing docs so the effect that
      // runs for the new render always consumes it (see the race guard below).
      selectionIntentRef.current = { policy: 'first', anchor: null, scroll: 'center' };
    } else {
      activeBlockRef.current = null;
      setActiveBlock(null);
    }
    commitDocs(next);
    if (next.left && next.right) {
      recordRecent(next.left, next.right);
    }
  }

  async function openSideNow(side: Side) {
    try {
      const file = await openFileDialog(side);
      if (!file) return;
      setOpenedDocs([{ side, doc: openedToDoc(file) }]);
    } catch (err) {
      showError('打开文件失败', err);
    }
  }

  function requestOpenSide(side: Side) {
    guardUnsaved([side], () => {
      void openSideNow(side);
    });
  }

  async function chooseFiles() {
    try {
      const first = await openFileDialog('left');
      if (!first) return;
      setOpenedDocs([{ side: 'left', doc: openedToDoc(first) }], { freshUi: true });
      const second = await openFileDialog('right');
      if (!second) return;
      setOpenedDocs([{ side: 'right', doc: openedToDoc(second) }]);
    } catch (err) {
      showError('打开文件失败', err);
    }
  }

  async function openRecentNow(entry: RecentEntry) {
    try {
      const [l, r] = await Promise.all([
        readFileByPath(entry.leftPath),
        readFileByPath(entry.rightPath),
      ]);
      setOpenedDocs(
        [
          { side: 'left', doc: openedToDoc(l) },
          { side: 'right', doc: openedToDoc(r) },
        ],
        { freshUi: true },
      );
    } catch (err) {
      removeRecent(entry.id);
      pushToast(`最近记录已失效，已移除：${errorMessage(err)}`, 'error');
    }
  }

  function requestOpenRecent(entry: RecentEntry) {
    guardUnsaved(['left', 'right'], () => {
      void openRecentNow(entry);
    });
  }

  async function handleOpenPaths(paths: string[]) {
    if (!paths || paths.length === 0) return;
    if (editingRef.current) {
      pushToast('请先完成当前编辑（⌘↵）或取消（Esc）', 'info');
      return;
    }
    const current = docsRef.current;
    const targets: Array<{ side: Side; path: string }> = [];
    if (paths.length >= 2) {
      targets.push({ side: 'left', path: paths[0] }, { side: 'right', path: paths[1] });
    } else {
      const side: Side = !current.left ? 'left' : !current.right ? 'right' : 'left';
      targets.push({ side, path: paths[0] });
    }
    const sides = targets.map((target) => target.side);
    guardUnsaved(sides, () => {
      void (async () => {
        const results = await Promise.all(
          targets.map(async (target): Promise<ReadAssignment> => {
            try {
              return { side: target.side, doc: openedToDoc(await readFileByPath(target.path)), error: null };
            } catch (err) {
              return { side: target.side, doc: null, error: err };
            }
          }),
        );
        const ok = results.filter(isReadOk);
        const failed = results.filter((item) => item.doc === null);
        if (failed.length) showError('打开文件失败', failed[0].error);
        if (ok.length) setOpenedDocs(ok.map((item) => ({ side: item.side, doc: item.doc })));
      })();
    });
  }

  async function handleDropFiles(target: Side | 'auto', files: File[]) {
    if (!files || files.length === 0) return;
    if (editingRef.current) {
      pushToast('请先完成当前编辑（⌘↵）或取消（Esc）', 'info');
      return;
    }
    const list = files.slice(0, 2);
    const current = docsRef.current;
    const assignments: Array<{ side: Side; file: File }> = [];
    if (list.length >= 2) {
      assignments.push({ side: 'left', file: list[0] }, { side: 'right', file: list[1] });
    } else {
      let side: Side;
      if (target === 'left' || target === 'right') side = target;
      else if (!current.left) side = 'left';
      else if (!current.right) side = 'right';
      else side = 'left';
      assignments.push({ side, file: list[0] });
    }
    if (files.length > 2) pushToast('一次最多对比两份文件，已使用前两份', 'info');
    const results = await Promise.all(
      assignments.map(async (assignment): Promise<ReadAssignment> => {
        try {
          return { side: assignment.side, doc: openedToDoc(await readDroppedFile(assignment.file)), error: null };
        } catch (err) {
          return { side: assignment.side, doc: null, error: err };
        }
      }),
    );
    const ok = results.filter(isReadOk);
    const failed = results.filter((item) => item.doc === null);
    if (failed.length) showError('打开文件失败', failed[0].error);
    if (!ok.length) return;
    guardUnsaved(
      ok.map((item) => item.side),
      () => setOpenedDocs(ok.map((item) => ({ side: item.side, doc: item.doc }))),
    );
  }

  /* ---------------------------------------------------------------------- */
  /* New comparison / paste / swap                                          */
  /* ---------------------------------------------------------------------- */

  function performNewCompare() {
    resetForNewDocs();
    commitHistory({ past: [], future: [] });
    commitDocs({ left: null, right: null });
    activeBlockRef.current = null;
    setActiveBlock(null);
  }

  function requestNewCompare() {
    if (editingRef.current) {
      setModal({
        type: 'confirm',
        title: '放弃当前编辑？',
        message: '编辑区还有未应用的修改，继续将丢失这些内容。',
        confirmLabel: '放弃并继续',
        cancelLabel: '继续编辑',
        tone: 'danger',
        action: performNewCompare,
      });
      return;
    }
    guardUnsaved(['left', 'right'], performNewCompare);
  }

  function startPasteCompare() {
    resetForNewDocs();
    commitHistory({ past: [], future: [] });
    commitDocs({
      left: makePastedDoc('未命名-左侧.txt', '', '\n'),
      right: makePastedDoc('未命名-右侧.txt', '', '\n'),
    });
    activeBlockRef.current = null;
    setActiveBlock(null);
    const next: EditingState = {
      source: 'paste',
      leftDraft: '',
      rightDraft: '',
      focusSide: 'left',
    };
    editingRef.current = next;
    setEditing(next);
  }

  function performSwap() {
    const current = docsRef.current;
    if (!current.left || !current.right) return;
    commitHistory({ past: [], future: [] });
    clearExpandedGaps();
    selectionIntentRef.current = { policy: 'first', anchor: null, scroll: 'center' };
    activeBlockRef.current = null;
    setActiveBlock(null);
    commitDocs({ left: current.right, right: current.left });
    pushToast('已交换左右两侧', 'success');
  }

  /* ---------------------------------------------------------------------- */
  /* Selection & navigation                                                  */
  /* ---------------------------------------------------------------------- */

  function selectBlock(index: number, scroll = true) {
    const list = diffRef.current?.blocks ?? [];
    if (!list[index]) return;
    activeBlockRef.current = index;
    setActiveBlock(index);
    if (scroll) requestScroll({ kind: 'block', blockIndex: index, align: 'center' });
  }

  function selectBlockFromRow(index: number) {
    selectBlock(index, false);
  }

  function goNextDiff() {
    const list = diffRef.current?.blocks ?? [];
    if (!list.length) return;
    const current = activeBlockRef.current;
    const next = current == null ? 0 : (current + 1) % list.length;
    selectBlock(next, true);
  }

  function goPrevDiff() {
    const list = diffRef.current?.blocks ?? [];
    if (!list.length) return;
    const current = activeBlockRef.current;
    const next = current == null ? list.length - 1 : (current - 1 + list.length) % list.length;
    selectBlock(next, true);
  }

  /* ---------------------------------------------------------------------- */
  /* Merge, undo, redo                                                       */
  /* ---------------------------------------------------------------------- */

  function performCopy(direction: CopyDirection) {
    const current = docsRef.current;
    const currentDiff = diffRef.current;
    const active = activeBlockRef.current;
    if (!current.left || !current.right || !currentDiff || active == null) return;
    const block = currentDiff.blocks[active];
    if (!block) return;
    try {
      const result = applyBlockCopy(current.left.text, current.right.text, block, direction);
      const nextLeft =
        result.leftText === current.left.text
          ? current.left
          : { ...current.left, text: result.leftText, size: byteLength(result.leftText) };
      const nextRight =
        result.rightText === current.right.text
          ? current.right
          : { ...current.right, text: result.rightText, size: byteLength(result.rightText) };
      if (nextLeft === current.left && nextRight === current.right) return;
      const anchor: BlockAnchor = {
        index: active,
        leftStart: block.leftStart,
        rightStart: block.rightStart,
      };
      pushHistory();
      clearExpandedGaps();
      selectionIntentRef.current = { policy: 'merge', anchor, scroll: 'nearest' };
      commitDocs({ left: nextLeft, right: nextRight });
      pushToast(
        direction === 'left-to-right' ? '已复制到右侧' : '已复制到左侧',
        'success',
        1800,
      );
    } catch (err) {
      showError('合并失败', err);
    }
  }

  function performUndo() {
    if (isEditableElement(document.activeElement)) {
      document.execCommand('undo');
      return;
    }
    if (modalRef.current) return;
    const history = historyRef.current;
    if (history.past.length === 0) return;
    const previous = history.past[history.past.length - 1];
    const currentSnapshot = captureSnapshot();
    commitHistory({
      past: history.past.slice(0, -1),
      future: [currentSnapshot, ...history.future],
    });
    const anchor = previous.anchor;
    clearExpandedGaps();
    selectionIntentRef.current = {
      policy: anchor ? 'nearest' : 'first',
      anchor,
      scroll: 'nearest',
    };
    restoreSnapshot(previous);
  }

  function performRedo() {
    if (isEditableElement(document.activeElement)) {
      document.execCommand('redo');
      return;
    }
    if (modalRef.current) return;
    const history = historyRef.current;
    if (history.future.length === 0) return;
    const nextSnapshot = history.future[0];
    const currentSnapshot = captureSnapshot();
    commitHistory({
      past: [...history.past, currentSnapshot],
      future: history.future.slice(1),
    });
    const anchor = nextSnapshot.anchor;
    clearExpandedGaps();
    selectionIntentRef.current = {
      policy: anchor ? 'nearest' : 'first',
      anchor,
      scroll: 'nearest',
    };
    restoreSnapshot(nextSnapshot);
  }

  /* ---------------------------------------------------------------------- */
  /* Editing                                                                 */
  /* ---------------------------------------------------------------------- */

  /* ---------------------------------------------------------------------- */
  /* Inline editing (directly inside the comparison workspace)              */
  /* ---------------------------------------------------------------------- */

  function requestEdit(side: Side) {
    const current = docsRef.current;
    if (!current.left && !current.right) return;
    const next: EditingState = {
      source: 'edit',
      leftDraft: current.left?.text ?? '',
      rightDraft: current.right?.text ?? '',
      focusSide: side,
    };
    setSearchOpen(false);
    setActiveMatch(0);
    editingRef.current = next;
    setEditing(next);
  }

  function handleEditDraftChange(side: Side, value: string) {
    setEditing((prev) => {
      if (!prev) return prev;
      const next: EditingState = {
        ...prev,
        leftDraft: side === 'left' ? value : prev.leftDraft,
        rightDraft: side === 'right' ? value : prev.rightDraft,
      };
      editingRef.current = next;
      return next;
    });
  }

  function cancelEditing() {
    const draft = editingRef.current;
    if (!draft) return;
    editingRef.current = null;
    setEditing(null);
    if (draft.source === 'paste') performNewCompare();
  }

  function applyEditing() {
    const draft = editingRef.current;
    if (!draft) return;
    const current = docsRef.current;
    if (draft.source === 'paste' && draft.leftDraft === '' && draft.rightDraft === '') {
      pushToast('请至少输入一侧文本', 'info');
      return;
    }
    try {
      const leftNormalized = normalizeEditedText(draft.leftDraft);
      const rightNormalized = normalizeEditedText(draft.rightDraft);
      const leftChanged = Boolean(current.left && leftNormalized.text !== current.left.text);
      const rightChanged = Boolean(current.right && rightNormalized.text !== current.right.text);
      if (draft.source === 'edit' && !leftChanged && !rightChanged) {
        editingRef.current = null;
        setEditing(null);
        return;
      }
      const anchor = captureAnchor();
      if (draft.source === 'edit') {
        pushHistory();
      } else {
        commitHistory({ past: [], future: [] });
      }
      clearExpandedGaps();
      const next: DocsState = {
        left: current.left
          ? {
              ...current.left,
              text: leftNormalized.text,
              size: byteLength(leftNormalized.text),
              eol: draft.source === 'paste' ? leftNormalized.eol : current.left.eol,
            }
          : null,
        right: current.right
          ? {
              ...current.right,
              text: rightNormalized.text,
              size: byteLength(rightNormalized.text),
              eol: draft.source === 'paste' ? rightNormalized.eol : current.right.eol,
            }
          : null,
      };
      editingRef.current = null;
      setEditing(null);
      selectionIntentRef.current =
        draft.source === 'edit' && anchor
          ? { policy: 'nearest', anchor, scroll: 'nearest' }
          : { policy: 'first', anchor: null, scroll: 'center' };
      commitDocs(next);
    } catch (err) {
      showError('应用修改失败', err);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Saving                                                                  */
  /* ---------------------------------------------------------------------- */

  async function performSaveSide(side: Side, saveAs = false) {
    const doc = docsRef.current[side];
    if (!doc) return;
    const request: SaveFileRequest = {
      path: doc.path,
      text: doc.text,
      eol: doc.eol,
      encodingId: doc.encodingId,
      bom: doc.bom,
      suggestedName: doc.name,
      saveAs: saveAs || undefined,
    };
    try {
      const result = await saveFile(request);
      if (!result || result.canceled) return;
      const base = docsRef.current[side] ?? doc;
      const nextDoc: DocState = {
        ...base,
        path: result.path ?? base.path,
        name: result.name ?? base.name,
        savedText: base.text,
        size: result.size ?? byteLength(base.text),
        modifiedAt: result.modifiedAt ?? Date.now(),
        encoding: result.encoding ?? base.encoding,
        encodingId: result.encodingId ?? base.encodingId,
        bom: result.bom ?? base.bom,
        eol: result.eol ?? base.eol,
        origin: 'file',
      };
      const nextDocs: DocsState = { ...docsRef.current, [side]: nextDoc };
      commitDocs(nextDocs);
      if (nextDocs.left && nextDocs.right) recordRecent(nextDocs.left, nextDocs.right);
      pushToast(`已保存 ${nextDoc.name}`, 'success');
    } catch (err) {
      showError('保存失败', err);
    }
  }

  async function performSaveAll() {
    const current = docsRef.current;
    const dirtySides = (['left', 'right'] as Side[]).filter((side) => {
      const doc = current[side];
      return Boolean(doc && isDirty(doc));
    });
    if (dirtySides.length === 0) {
      if (current.left || current.right) pushToast('没有需要保存的修改', 'info');
      return;
    }
    for (const side of dirtySides) {
      const doc = docsRef.current[side];
      if (!doc || !isDirty(doc)) continue;
      await performSaveSide(side, false);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Export                                                                  */
  /* ---------------------------------------------------------------------- */

  function exportBaseName(leftDoc: DocState, rightDoc: DocState): string {
    return sanitizeFileName(
      `${stripExtension(leftDoc.name)}-vs-${stripExtension(rightDoc.name)}`,
    );
  }

  async function performExportHtml() {
    const current = docsRef.current;
    const currentDiff = diffRef.current;
    if (!current.left || !current.right || !currentDiff) return;
    try {
      const content = buildHtmlReport({
        leftName: current.left.name,
        rightName: current.right.name,
        leftText: current.left.text,
        rightText: current.right.text,
        result: currentDiff,
        options: currentDiff.options ?? options,
        leftMeta: {
          path: current.left.path,
          encoding: current.left.encoding,
          eol: eolLabel(current.left.eol),
        },
        rightMeta: {
          path: current.right.path,
          encoding: current.right.encoding,
          eol: eolLabel(current.right.eol),
        },
      });
      const result = await exportTextFile({
        suggestedName: `${exportBaseName(current.left, current.right)}.html`,
        content,
        filterName: 'HTML 报告',
        extensions: ['html', 'htm'],
      });
      if (!result || result.canceled) return;
      pushToast(
        result.path ? `已导出 HTML 报告：${basename(result.path)}` : '已导出 HTML 报告',
        'success',
      );
    } catch (err) {
      showError('导出 HTML 报告失败', err);
    }
  }

  async function performExportPatch() {
    const current = docsRef.current;
    const currentDiff = diffRef.current;
    if (!current.left || !current.right || !currentDiff) return;
    if (currentDiff.blocks.length === 0) {
      pushToast('两侧内容完全一致，无需导出补丁', 'info');
      return;
    }
    try {
      const content = buildUnifiedDiff({
        leftName: current.left.name,
        rightName: current.right.name,
        leftText: current.left.text,
        rightText: current.right.text,
        options: currentDiff.options ?? options,
      });
      if (!content) {
        pushToast('两侧内容完全一致，无需导出补丁', 'info');
        return;
      }
      const result = await exportTextFile({
        suggestedName: `${exportBaseName(current.left, current.right)}.patch`,
        content,
        filterName: 'Unified Diff',
        extensions: ['patch', 'diff'],
      });
      if (!result || result.canceled) return;
      pushToast(
        result.path ? `已导出补丁：${basename(result.path)}` : '已导出 Unified Diff 补丁',
        'success',
      );
    } catch (err) {
      showError('导出补丁失败', err);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Options, sidebar, wrap, theme                                           */
  /* ---------------------------------------------------------------------- */

  function toggleOption(key: keyof DiffOptions) {
    const anchor = captureAnchor();
    selectionIntentRef.current = {
      policy: anchor ? 'nearest' : 'first',
      anchor,
      scroll: anchor ? 'nearest' : 'none',
    };
    clearExpandedGaps();
    setOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function toggleDiffOnly() {
    clearExpandedGaps();
    setDiffOnly((prev) => !prev);
  }

  function toggleWrap() {
    setWrap((prev) => !prev);
  }

  function toggleSidebar() {
    setSidebarOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? 'open' : 'closed');
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  /* ---------------------------------------------------------------------- */
  /* Search                                                                  */
  /* ---------------------------------------------------------------------- */

  function bumpNavTick() {
    setNavTick((tick) => tick + 1);
  }

  function openSearch() {
    if (!docsRef.current.left || !docsRef.current.right || !diffRef.current) return;
    const alreadyOpen = searchOpenRef.current;
    if (!alreadyOpen) {
      searchReturnFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    setSearchOpen(true);
    setFocusTick((tick) => tick + 1);
    if (!alreadyOpen) setNavTick((tick) => tick + 1);
  }

  function closeSearch() {
    setSearchOpen(false);
    setActiveMatch(0);
    const previous = searchReturnFocusRef.current;
    searchReturnFocusRef.current = null;
    if (previous && previous.isConnected) {
      window.setTimeout(() => previous.focus?.(), 0);
    }
  }

  function handleSearchQueryChange(value: string) {
    setQuery(value);
    setActiveMatch(0);
    bumpNavTick();
  }

  function handleSearchToggleCase() {
    setSearchCase((prev) => !prev);
    setActiveMatch(0);
    bumpNavTick();
  }

  function stepMatch(direction: 1 | -1) {
    const list = matchesRef.current;
    if (list.length === 0) return;
    const current = Math.min(Math.max(0, activeMatchRef.current), list.length - 1);
    const next = (current + direction + list.length) % list.length;
    setActiveMatch(next);
    bumpNavTick();
  }

  function handleExpandGap(key: string) {
    setExpandedGaps((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }

  function handleJumpRatio(ratio: number) {
    requestScroll({ kind: 'ratio', ratio });
  }

  /* ---------------------------------------------------------------------- */
  /* Confirm dialog & modal                                                  */
  /* ---------------------------------------------------------------------- */

  function guardUnsaved(sides: Side[], action: () => void) {
    const current = docsRef.current;
    const dirty = sides.filter((side) => {
      const doc = current[side];
      return Boolean(doc && isDirty(doc));
    });
    if (dirty.length === 0) {
      action();
      return;
    }
    const names = dirty.map((side) => ({ side, name: current[side]!.name }));
    setModal({
      type: 'confirm',
      title: '有未保存的修改',
      message: unsavedMessage(names),
      confirmLabel: '继续',
      cancelLabel: '取消',
      tone: 'danger',
      action,
    });
  }

  function handleConfirmAccept() {
    const current = modalRef.current;
    if (!current || current.type !== 'confirm') return;
    setModal(null);
    current.action();
  }

  function openShortcuts() {
    setModal({ type: 'shortcuts' });
  }

  /* ---------------------------------------------------------------------- */
  /* Menu commands                                                           */
  /* ---------------------------------------------------------------------- */

  function handleMenuCommand(command: MenuCommand) {
    if (command === 'undo' || command === 'redo') {
      if (isEditableElement(document.activeElement)) {
        document.execCommand(command === 'undo' ? 'undo' : 'redo');
        return;
      }
      if (modalRef.current || editingRef.current) return;
      if (command === 'undo') performUndo();
      else performRedo();
      return;
    }
    if (modalRef.current) return;
    if (editingRef.current) {
      if (command === 'save' || command === 'save-as-left' || command === 'save-as-right') {
        pushToast('请先完成编辑（⌘↵）再保存', 'info');
      } else if (command === 'shortcuts') {
        openShortcuts();
      } else if (command === 'toggle-theme') {
        toggleTheme();
      }
      return;
    }
    switch (command) {
      case 'open-left':
        requestOpenSide('left');
        break;
      case 'open-right':
        requestOpenSide('right');
        break;
      case 'edit-left':
        requestEdit('left');
        break;
      case 'edit-right':
        requestEdit('right');
        break;
      case 'save':
        void performSaveAll();
        break;
      case 'save-as-left':
        void performSaveSide('left', true);
        break;
      case 'save-as-right':
        void performSaveSide('right', true);
        break;
      case 'find':
        openSearch();
        break;
      case 'next-diff':
        goNextDiff();
        break;
      case 'prev-diff':
        goPrevDiff();
        break;
      case 'copy-to-right':
        performCopy('left-to-right');
        break;
      case 'copy-to-left':
        performCopy('right-to-left');
        break;
      case 'swap':
        performSwap();
        break;
      case 'toggle-diff-only':
        toggleDiffOnly();
        break;
      case 'toggle-wrap':
        toggleWrap();
        break;
      case 'toggle-ignore-case':
        toggleOption('ignoreCase');
        break;
      case 'toggle-ignore-whitespace':
        toggleOption('ignoreWhitespace');
        break;
      case 'toggle-sidebar':
        toggleSidebar();
        break;
      case 'toggle-theme':
        toggleTheme();
        break;
      case 'zoom-in':
        zoomIn();
        break;
      case 'zoom-out':
        zoomOut();
        break;
      case 'zoom-reset':
        zoomReset();
        break;
      case 'export-html':
        void performExportHtml();
        break;
      case 'export-patch':
        void performExportPatch();
        break;
      case 'new-compare':
        requestNewCompare();
        break;
      case 'shortcuts':
        openShortcuts();
        break;
      default:
        break;
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Global keyboard shortcuts                                               */
  /* ---------------------------------------------------------------------- */

  function handleGlobalKeyDown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (modalRef.current) return;
    // In the browser preview on macOS the facade reports platform "web", so
    // accept ⌘ as well there to match the physical keyboard.
    const modPressed = isMac ? event.metaKey : event.ctrlKey || (!isElectron && event.metaKey);
    const target = event.target instanceof HTMLElement ? event.target : null;
    const editable = isEditableElement(target) || isEditableElement(document.activeElement);
    const code = event.code;
    const key = event.key;

    // Inline editor owns Esc / ⌘Enter; block other app shortcuts while editing.
    if (editingRef.current) {
      if (key === 'Escape') {
        event.preventDefault();
        cancelEditing();
        return;
      }
      if (modPressed && (code === 'Enter' || code === 'NumpadEnter')) {
        event.preventDefault();
        applyEditing();
        return;
      }
      if (modPressed && code === 'KeyS') {
        event.preventDefault();
        pushToast('请先完成编辑（⌘↵）再保存', 'info');
        return;
      }
      return;
    }

    if (key === 'Escape') {
      if (searchOpenRef.current) {
        event.preventDefault();
        closeSearch();
      } else if (windowStateRef.current.fullscreen) {
        event.preventDefault();
        toggleWindowFullscreen();
      }
      return;
    }

    // Global shortcuts that also work while a text field is focused.
    if (modPressed && !event.altKey) {
      if (code === 'KeyF' && !event.shiftKey) {
        event.preventDefault();
        openSearch();
        return;
      }
      if (code === 'KeyS' && !event.shiftKey) {
        event.preventDefault();
        void performSaveAll();
        return;
      }
      if (code === 'KeyO' && event.shiftKey) {
        event.preventDefault();
        requestOpenSide('right');
        return;
      }
      if (code === 'KeyO' && !event.shiftKey) {
        event.preventDefault();
        requestOpenSide('left');
        return;
      }
    }

    // Everything below preserves native text editing inside inputs/textareas.
    if (editable) return;

    if (!modPressed && event.altKey && !event.shiftKey) {
      if (code === 'ArrowDown') {
        event.preventDefault();
        goNextDiff();
        return;
      }
      if (code === 'ArrowUp') {
        event.preventDefault();
        goPrevDiff();
        return;
      }
    }

    if (modPressed && event.altKey && !event.shiftKey) {
      if (code === 'KeyW') {
        event.preventDefault();
        toggleWrap();
        return;
      }
      if (code === 'ArrowRight') {
        event.preventDefault();
        performCopy('left-to-right');
        return;
      }
      if (code === 'ArrowLeft') {
        event.preventDefault();
        performCopy('right-to-left');
        return;
      }
    }

    if (modPressed && !event.altKey) {
      if (code === 'KeyZ') {
        event.preventDefault();
        if (event.shiftKey) performRedo();
        else performUndo();
        return;
      }
      if (code === 'KeyN' && !event.shiftKey) {
        event.preventDefault();
        requestNewCompare();
        return;
      }
      if (code === 'KeyB' && !event.shiftKey) {
        event.preventDefault();
        toggleSidebar();
        return;
      }
      if (code === 'KeyD' && event.shiftKey) {
        event.preventDefault();
        toggleDiffOnly();
        return;
      }
      if (code === 'KeyX' && event.shiftKey) {
        event.preventDefault();
        performSwap();
        return;
      }
      if (code === 'KeyE' && event.shiftKey) {
        event.preventDefault();
        void performExportHtml();
        return;
      }
      if (code === 'Equal' || code === 'NumpadAdd') {
        event.preventDefault();
        zoomIn();
        return;
      }
      if (code === 'Minus' || code === 'NumpadSubtract') {
        event.preventDefault();
        zoomOut();
        return;
      }
      if (code === 'Digit0' || code === 'Numpad0') {
        event.preventDefault();
        zoomReset();
        return;
      }
    }

    if (!modPressed && !event.altKey) {
      if (key === 'F7') {
        event.preventDefault();
        if (event.shiftKey) goPrevDiff();
        else goNextDiff();
        return;
      }
      if (key === '?' || (code === 'Slash' && event.shiftKey)) {
        event.preventDefault();
        openShortcuts();
        return;
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Mounted-once subscriptions                                              */
  /* ---------------------------------------------------------------------- */

  const keyHandlerRef = useRef(handleGlobalKeyDown);
  keyHandlerRef.current = handleGlobalKeyDown;
  const menuHandlerRef = useRef(handleMenuCommand);
  menuHandlerRef.current = handleMenuCommand;
  const openPathsRef = useRef(handleOpenPaths);
  openPathsRef.current = handleOpenPaths;
  const dropHandlerRef = useRef(handleDropFiles);
  dropHandlerRef.current = handleDropFiles;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => keyHandlerRef.current(event);
    window.addEventListener('keydown', onKeyDown);
    const unsubscribeMenu = subscribeMenuCommands((command) => menuHandlerRef.current(command));
    const unsubscribeOpenFiles = subscribeOpenFiles((paths) => {
      void openPathsRef.current(paths);
    });
    const unsubscribeWindow = subscribeWindowState((state) => {
      setWindowState(state);
    });
    void getWindowState().then((state) => setWindowState(state));
    notifyRendererReady();
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unsubscribeMenu();
      unsubscribeOpenFiles();
      unsubscribeWindow();
    };
  }, []);

  // Window-level file drop (drop zones handle their own drops and stop propagation).
  useEffect(() => {
    const hasFiles = (event: DragEvent) =>
      Boolean(event.dataTransfer && Array.from(event.dataTransfer.types || []).includes('Files'));
    const onDragOver = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const onDrop = (event: DragEvent) => {
      const files = event.dataTransfer?.files;
      if (!files || files.length === 0) return;
      event.preventDefault();
      void dropHandlerRef.current('auto', Array.from(files));
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  /* ---------------------------------------------------------------------- */
  /* Effects                                                                 */
  /* ---------------------------------------------------------------------- */

  // Apply the pending selection intent once a new diff result is available.
  useEffect(() => {
    const intent = selectionIntentRef.current;
    if (!intent) return;
    // A queued intent must only be consumed once both documents (and their
    // diff) are rendered. Without this guard, a fast second open could let the
    // intermediate one-sided render consume the intent and leave no active block.
    if (!docs.left || !docs.right || !diffRef.current) return;
    selectionIntentRef.current = null;
    const nextBlocks = diffRef.current.blocks;
    let next: number | null = null;
    if (nextBlocks.length > 0) {
      if (intent.policy === 'first' || !intent.anchor) {
        next = 0;
      } else if (intent.policy === 'merge') {
        next = Math.min(Math.max(intent.anchor.index, 0), nextBlocks.length - 1);
      } else {
        let best = 0;
        let bestScore = Number.POSITIVE_INFINITY;
        for (let i = 0; i < nextBlocks.length; i += 1) {
          const block = nextBlocks[i];
          const score =
            Math.abs(block.leftStart - intent.anchor.leftStart) +
            Math.abs(block.rightStart - intent.anchor.rightStart);
          if (score < bestScore) {
            bestScore = score;
            best = i;
          }
        }
        next = best;
      }
    }
    activeBlockRef.current = next;
    setActiveBlock(next);
    if (next !== null) {
      if (intent.scroll !== 'none') {
        requestScroll({ kind: 'block', blockIndex: next, align: intent.scroll });
      }
    } else if (intent.policy === 'merge' || intent.scroll === 'center') {
      requestScroll({ kind: 'top' });
    }
    // Only runs when documents or options change and an intent was queued.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docs, options]);

  // Close search if the comparison is no longer available.
  useEffect(() => {
    if (!hasBoth && searchOpen) {
      setSearchOpen(false);
      setActiveMatch(0);
    }
  }, [hasBoth, searchOpen]);

  // Keep the active match index valid after the diff is recomputed.
  useEffect(() => {
    if (matches.length === 0) {
      if (activeMatch !== 0) setActiveMatch(0);
      return;
    }
    if (activeMatch > matches.length - 1) setActiveMatch(matches.length - 1);
  }, [matches, activeMatch]);

  // Auto-expand the collapsed run that holds the active match (no scrolling).
  useEffect(() => {
    if (!searchOpen || matches.length === 0 || !diffOnly) return;
    const index = Math.min(Math.max(0, activeMatch), matches.length - 1);
    const match = matches[index];
    if (!match) return;
    const gap = gaps.find((item) => match.rowIndex >= item.start && match.rowIndex < item.end);
    if (!gap) return;
    setExpandedGaps((prev) => {
      if (prev.has(gap.key)) return prev;
      const next = new Set(prev);
      next.add(gap.key);
      return next;
    });
  }, [searchOpen, matches, activeMatch, diffOnly, gaps]);

  // Scroll to the active match whenever search navigation is triggered.
  useEffect(() => {
    if (navTick === 0) return;
    if (!searchOpenRef.current || !queryRef.current) return;
    const list = matchesRef.current;
    if (list.length === 0) return;
    const index = Math.min(Math.max(0, activeMatchRef.current), list.length - 1);
    const match = list[index];
    if (!match) return;
    if (diffOnlyRef.current) {
      const gap = gapsRef.current.find((item) => match.rowIndex >= item.start && match.rowIndex < item.end);
      if (gap) {
        setExpandedGaps((prev) => {
          if (prev.has(gap.key)) return prev;
          const next = new Set(prev);
          next.add(gap.key);
          return next;
        });
      }
    }
    requestScroll({ kind: 'match', matchIndex: index });
    // Triggered explicitly by search open/query/case/step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navTick]);

  // Keep the window title in sync with the current comparison.
  useEffect(() => {
    if (left && right) document.title = `${left.name} ↔ ${right.name} — DiffCompare`;
    else if (left || right) document.title = `${(left ?? right)!.name} — DiffCompare`;
    else document.title = 'DiffCompare — 文本对比';
  }, [left, right]);

  /* ---------------------------------------------------------------------- */
  /* Render                                                                  */
  /* ---------------------------------------------------------------------- */

  const workspaceHandlers: WorkspaceHandlers = {
    onOpen: requestOpenSide,
    onEdit: requestEdit,
    onSave: (side) => {
      void performSaveSide(side, false);
    },
    onSwap: performSwap,
    onDropFiles: (side, files) => {
      void handleDropFiles(side, files);
    },
    onPrev: goPrevDiff,
    onNext: goNextDiff,
    onCopyRight: () => performCopy('left-to-right'),
    onCopyLeft: () => performCopy('right-to-left'),
    onToggleDiffOnly: toggleDiffOnly,
    onToggleIgnoreCase: () => toggleOption('ignoreCase'),
    onToggleIgnoreWhitespace: () => toggleOption('ignoreWhitespace'),
    onToggleWrap: toggleWrap,
    onToggleSidebar: toggleSidebar,
    onExportHtml: () => {
      void performExportHtml();
    },
    onExportPatch: () => {
      void performExportPatch();
    },
    onSelectBlock: (index) => selectBlock(index, true),
    onSelectBlockFromRow: selectBlockFromRow,
    onCopy: performCopy,
    onExpandGap: handleExpandGap,
    onViewportChange: handleViewportChange,
    onJumpRatio: handleJumpRatio,
    onSearchQueryChange: handleSearchQueryChange,
    onSearchToggleCase: handleSearchToggleCase,
    onSearchNext: () => stepMatch(1),
    onSearchPrev: () => stepMatch(-1),
    onSearchClose: closeSearch,
  };

  return (
    <div
      className={`app${isElectron ? ' is-electron' : ''}${windowState.fullscreen ? ' is-fullscreen' : ''}`}
      data-platform={isMac ? 'mac' : 'other'}
      data-fullscreen={windowState.fullscreen ? 'true' : 'false'}
    >
      <Titlebar
        comparisonTitle={comparisonTitle}
        canUndo={!editing && historyState.past.length > 0}
        canRedo={!editing && historyState.future.length > 0}
        theme={theme}
        windowState={windowState}
        onNewCompare={requestNewCompare}
        onUndo={performUndo}
        onRedo={performRedo}
        onShortcuts={openShortcuts}
        onToggleTheme={toggleTheme}
      />

      <main className="app-main">
        {!hasAny ? (
          <Welcome
            recent={recent}
            showRecent={isElectron && recent.length > 0}
            onChooseFiles={() => {
              void chooseFiles();
            }}
            onPasteCompare={startPasteCompare}
            onOpenRecent={requestOpenRecent}
            onClearRecent={clearRecent}
            onDropFiles={(files) => {
              void handleDropFiles('auto', files);
            }}
          />
        ) : (
          <Workspace
            docs={docs}
            diff={diff}
            rows={rows}
            blocks={blocks}
            stats={stats}
            displayItems={displayItems}
            options={options}
            diffOnly={diffOnly}
            wrap={wrap}
            sidebarOpen={sidebarOpen}
            activeBlock={activeBlock}
            activeBlockFirstRow={activeBlockFirstRow}
            hits={hits}
            searchOpen={searchOpen}
            searchQuery={query}
            searchCase={searchCase}
            searchCount={matches.length}
            searchActiveIndex={activeMatch}
            searchFocusTick={focusTick}
            scrollRequest={scrollRequest}
            viewport={viewport}
            blockPositions={blockPositions}
            zoom={zoom}
            editing={editing}
            onEditDraftChange={handleEditDraftChange}
            onEditApply={applyEditing}
            onEditCancel={cancelEditing}
            handlers={workspaceHandlers}
          />
        )}
      </main>

      <Statusbar
        docs={docs}
        diff={diff}
        zoom={zoom}
        editingLabel={
          editing
            ? editing.source === 'paste'
              ? '粘贴文本 · 输入后点击「开始对比」'
              : '编辑模式 · 修改后点击「重新对比」'
            : null
        }
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onZoomReset={zoomReset}
      />

      {modal?.type === 'shortcuts' ? <ShortcutsModal onClose={() => setModal(null)} /> : null}
      {modal?.type === 'confirm' ? (
        <ConfirmDialog
          title={modal.title}
          message={modal.message}
          confirmLabel={modal.confirmLabel}
          cancelLabel={modal.cancelLabel}
          tone={modal.tone}
          onConfirm={handleConfirmAccept}
          onCancel={() => setModal(null)}
        />
      ) : null}

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
