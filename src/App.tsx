import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Clipboard,
  Copy,
  Download,
  FileDown,
  ImagePlus,
  Layers,
  MousePointer2,
  Palette,
  Plus,
  RotateCcw,
  RotateCw,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Group, Image as KonvaImage, Layer, Rect, Stage, Text as KonvaText, Transformer } from 'react-konva';

const CANVAS_WIDTH = 1080;
const CANVAS_HEIGHT = 1440;
const EXPORT_PIXEL_RATIO = 2;
const HISTORY_LIMIT = 60;
const MAX_PAGES = 18;
const FLOW_PAGE_BOTTOM_SAFE_LINES = 1;
const PREFERENCES_STORAGE_KEY = 'redbook-editor-preferences-v2';
const WORKSPACE_STORAGE_KEY = 'redbook-editor-workspace-v1';
const TEMPLATE_MANIFEST_URL = '/templates/templates.json';

type ToolMode = 'select' | 'text' | 'image';
type ToastKind = 'success' | 'error' | 'info';
type TextAlign = 'left' | 'center' | 'right';
type BackgroundFit = 'cover' | 'contain' | 'stretch' | 'repeat';

type BaseElement = {
  id: string;
  type: 'text' | 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  zIndex: number;
};

type TextElement = BaseElement & {
  type: 'text';
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: '400' | '600' | '700' | '800';
  fill: string;
  align: TextAlign;
  lineHeight: number;
  letterSpacing: number;
  backgroundColor: string;
  padding: number;
  flowId?: string;
  flowSegmentIndex?: number;
  flowStartOffset?: number;
  flowEndOffset?: number;
};

type ImageElement = BaseElement & {
  type: 'image';
  src: string;
};

type CanvasElement = TextElement | ImageElement;

type BackgroundImage = {
  src: string;
  fit: BackgroundFit;
  templateId?: string;
  name?: string;
};

type Page = {
  id: string;
  name: string;
  backgroundColor: string;
  backgroundImage: BackgroundImage | null;
  elements: CanvasElement[];
  generatedByAutoLayout: boolean;
};

type Snapshot = {
  pages: Page[];
  activePageId: string;
  articleText: string;
  flowText: string;
  flowId: string | null;
  hasFlowLayout: boolean;
};

type WorkspaceState = Snapshot & {
  version: 1;
};

type InitialEditorState = WorkspaceState & {
  preferences: EditorPreferences;
  restoredFromWorkspace: boolean;
};

type Toast = {
  id: number;
  kind: ToastKind;
  message: string;
};

type TemplateItem = {
  id: string;
  name: string;
  src: string;
};

type TextStylePreferences = Pick<
  TextElement,
  'fontFamily' | 'fontSize' | 'fontWeight' | 'fill' | 'align' | 'lineHeight' | 'letterSpacing' | 'backgroundColor' | 'padding' | 'opacity'
>;

type ImageStylePreferences = Pick<ImageElement, 'opacity'>;

type EditorPreferences = {
  backgroundColor: string;
  backgroundFit: BackgroundFit;
  backgroundTemplateId: string;
  textStyle: TextStylePreferences;
  imageStyle: ImageStylePreferences;
};

type FlowLine = {
  text: string;
  startOffset: number;
  endOffset: number;
  width: number;
};

type FlowChunk = {
  text: string;
  startOffset: number;
  endOffset: number;
  lines: FlowLine[];
};

type InlineEditorState = {
  pageId: string;
  elementId: string;
  flowId: string;
  startOffset: number;
  endOffset: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: TextElement['fontWeight'];
  fill: string;
  align: TextAlign;
  lineHeight: number;
  letterSpacing: number;
  padding: number;
  left: number;
  top: number;
  width: number;
  height: number;
  selectionStart: number;
  selectionEnd: number;
};

const fontOptions = [
  {
    label: '醒目黑体',
    value:
      '"Noto Sans SC", "Source Han Sans SC", "Microsoft YaHei", "PingFang SC", "Heiti SC", sans-serif',
    url: 'https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;600;700;800&display=swap',
  },
  {
    label: '清爽无衬线',
    value:
      '"LXGW WenKai Screen", "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif',
    url: 'https://fonts.googleapis.com/css2?family=LXGW+WenKai+Screen&display=swap',
  },
  {
    label: '温柔宋体',
    value:
      '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "SimSun", serif',
    url: 'https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;600;700&display=swap',
  },
  {
    label: '手写文艺',
    value:
      '"Long Cang", "LXGW WenKai Screen", "STKaiti", "KaiTi", cursive',
    url: 'https://fonts.googleapis.com/css2?family=Long+Cang&display=swap',
  },
  {
    label: '圆体可爱',
    value:
      '"ZCOOL KuaiLe", "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif',
    url: 'https://fonts.googleapis.com/css2?family=ZCOOL+KuaiLe&display=swap',
  },
  {
    label: '标题黄油体',
    value:
      '"ZCOOL QingKe HuangYou", "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif',
    url: 'https://fonts.googleapis.com/css2?family=ZCOOL+QingKe+HuangYou&display=swap',
  },
  {
    label: '复古小薇体',
    value:
      '"ZCOOL XiaoWei", "Noto Serif SC", "Songti SC", "SimSun", serif',
    url: 'https://fonts.googleapis.com/css2?family=ZCOOL+XiaoWei&display=swap',
  },
  {
    label: '手写马克笔',
    value:
      '"Ma Shan Zheng", "Long Cang", "LXGW WenKai Screen", "STKaiti", "KaiTi", cursive',
    url: 'https://fonts.googleapis.com/css2?family=Ma+Shan+Zheng&display=swap',
  },
  {
    label: '行书氛围',
    value:
      '"Zhi Mang Xing", "Long Cang", "STKaiti", "KaiTi", cursive',
    url: 'https://fonts.googleapis.com/css2?family=Zhi+Mang+Xing&display=swap',
  },
  {
    label: '毛笔草书',
    value:
      '"Liu Jian Mao Cao", "Zhi Mang Xing", "STKaiti", "KaiTi", cursive',
    url: 'https://fonts.googleapis.com/css2?family=Liu+Jian+Mao+Cao&display=swap',
  },
];

const backgroundSwatches = ['#ffffff', '#fff7ed', '#fef2f2', '#fdf2f8', '#f5f3ff', '#ecfeff', '#f0fdf4', '#111827'];
const textSwatches = ['#111827', '#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#6366f1', '#ec4899', '#ffffff'];
const fontWeights: TextElement['fontWeight'][] = ['400', '600', '700', '800'];
const textAligns: TextAlign[] = ['left', 'center', 'right'];
const backgroundFits: BackgroundFit[] = ['cover', 'contain', 'stretch', 'repeat'];

const defaultTextStyle: TextStylePreferences = {
  fontFamily: fontOptions[1]?.value ?? fontOptions[0].value,
  fontSize: 56,
  fontWeight: '400',
  fill: '#111827',
  align: 'left',
  lineHeight: 1.18,
  letterSpacing: 0,
  backgroundColor: 'transparent',
  padding: 18,
  opacity: 1,
};

const defaultPreferences: EditorPreferences = {
  backgroundColor: '#ffffff',
  backgroundFit: 'cover',
  backgroundTemplateId: '',
  textStyle: defaultTextStyle,
  imageStyle: {
    opacity: 1,
  },
};

const textStylePreferenceKeys: ReadonlySet<keyof TextStylePreferences> = new Set([
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fill',
  'align',
  'lineHeight',
  'letterSpacing',
  'backgroundColor',
  'padding',
  'opacity',
]);

const cloneElements = (elements: CanvasElement[]) => elements.map((element) => ({ ...element }));

const clonePage = (page: Page): Page => ({
  ...page,
  backgroundImage: page.backgroundImage ? { ...page.backgroundImage } : null,
  elements: cloneElements(page.elements),
});

const clonePages = (pages: Page[]) => pages.map(clonePage);

const cloneSnapshot = (snapshot: Snapshot): Snapshot => ({
  ...snapshot,
  pages: clonePages(snapshot.pages),
});

const makeId = () => {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const readString = (value: unknown, fallback: string) => (typeof value === 'string' ? value : fallback);

const readNumber = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback;

const readFontWeight = (value: unknown, fallback: TextElement['fontWeight']) =>
  fontWeights.includes(value as TextElement['fontWeight']) ? (value as TextElement['fontWeight']) : fallback;

const readTextAlign = (value: unknown, fallback: TextAlign) => (textAligns.includes(value as TextAlign) ? (value as TextAlign) : fallback);

const readBackgroundFit = (value: unknown, fallback: BackgroundFit) =>
  backgroundFits.includes(value as BackgroundFit) ? (value as BackgroundFit) : fallback;

const normalizePreferences = (input: unknown): EditorPreferences => {
  if (!isRecord(input)) {
    return defaultPreferences;
  }

  const textStyleInput = isRecord(input.textStyle) ? input.textStyle : {};
  const imageStyleInput = isRecord(input.imageStyle) ? input.imageStyle : {};

  return {
    backgroundColor: readString(input.backgroundColor, defaultPreferences.backgroundColor),
    backgroundFit: readBackgroundFit(input.backgroundFit, defaultPreferences.backgroundFit),
    backgroundTemplateId: readString(input.backgroundTemplateId, defaultPreferences.backgroundTemplateId),
    textStyle: {
      fontFamily: readString(textStyleInput.fontFamily, defaultTextStyle.fontFamily),
      fontSize: readNumber(textStyleInput.fontSize, defaultTextStyle.fontSize, 18, 220),
      fontWeight: readFontWeight(textStyleInput.fontWeight, defaultTextStyle.fontWeight),
      fill: readString(textStyleInput.fill, defaultTextStyle.fill),
      align: readTextAlign(textStyleInput.align, defaultTextStyle.align),
      lineHeight: readNumber(textStyleInput.lineHeight, defaultTextStyle.lineHeight, 0.8, 2.4),
      letterSpacing: readNumber(textStyleInput.letterSpacing, defaultTextStyle.letterSpacing, -6, 24),
      backgroundColor: readString(textStyleInput.backgroundColor, defaultTextStyle.backgroundColor),
      padding: readNumber(textStyleInput.padding, defaultTextStyle.padding, 0, 80),
      opacity: readNumber(textStyleInput.opacity, defaultTextStyle.opacity, 0.1, 1),
    },
    imageStyle: {
      opacity: readNumber(imageStyleInput.opacity, defaultPreferences.imageStyle.opacity, 0.1, 1),
    },
  };
};

const readPreferences = () => {
  if (typeof window === 'undefined') {
    return defaultPreferences;
  }

  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    return normalizePreferences(raw ? JSON.parse(raw) : null);
  } catch {
    return defaultPreferences;
  }
};

const writePreferences = (preferences: EditorPreferences) => {
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // localStorage can be unavailable in strict privacy modes.
  }
};

const isTextStylePreferenceKey = (key: keyof TextElement): key is keyof TextStylePreferences =>
  textStylePreferenceKeys.has(key as keyof TextStylePreferences);

const sortByLayer = (elements: CanvasElement[]) => [...elements].sort((a, b) => a.zIndex - b.zIndex);

const fileToDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

const dataUrlToBlob = async (dataUrl: string) => {
  const response = await fetch(dataUrl);
  return response.blob();
};

const formatFileName = (pageIndex?: number) => {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(
    date.getMinutes(),
  )}`;

  if (typeof pageIndex === 'number') {
    return `redbook-page-${pad(pageIndex + 1)}-${stamp}.png`;
  }

  return `redbook-image-${stamp}.png`;
};

const createPage = (index: number, preferences: EditorPreferences, backgroundImage: BackgroundImage | null = null): Page => ({
  id: makeId(),
  name: `第 ${index + 1} 页`,
  backgroundColor: preferences.backgroundColor,
  backgroundImage,
  elements: [],
  generatedByAutoLayout: false,
});

const normalizeBackgroundImage = (input: unknown, fallbackFit: BackgroundFit): BackgroundImage | null => {
  if (!isRecord(input)) {
    return null;
  }

  const src = readString(input.src, '').trim();
  if (!src) {
    return null;
  }

  const templateId = readString(input.templateId, '').trim();
  const name = readString(input.name, '').trim();

  return {
    src,
    fit: readBackgroundFit(input.fit, fallbackFit),
    ...(templateId ? { templateId } : {}),
    ...(name ? { name } : {}),
  };
};

const normalizeBaseElement = (input: Record<string, unknown>, index: number) => ({
  id: readString(input.id, makeId()) || makeId(),
  x: readNumber(input.x, 120, -CANVAS_WIDTH * 2, CANVAS_WIDTH * 2),
  y: readNumber(input.y, 120, -CANVAS_HEIGHT * 2, CANVAS_HEIGHT * 2),
  width: readNumber(input.width, 360, 30, CANVAS_WIDTH * 3),
  height: readNumber(input.height, 220, 30, CANVAS_HEIGHT * 3),
  rotation: readNumber(input.rotation, 0, -3600, 3600),
  opacity: readNumber(input.opacity, 1, 0.05, 1),
  zIndex: Math.round(readNumber(input.zIndex, index + 1, -10000, 10000)),
});

const normalizeCanvasElement = (input: unknown, preferences: EditorPreferences, index: number): CanvasElement | null => {
  if (!isRecord(input)) {
    return null;
  }

  const type = input.type;
  if (type === 'text') {
    const base = normalizeBaseElement(input, index);
    const flowId = readString(input.flowId, '').trim();
    const flowStartOffset = readNumber(input.flowStartOffset, 0, 0, 1_000_000);
    const flowEndOffset = readNumber(input.flowEndOffset, flowStartOffset, flowStartOffset, 1_000_000);

    return {
      ...base,
      type: 'text',
      text: readString(input.text, ''),
      fontFamily: readString(input.fontFamily, preferences.textStyle.fontFamily),
      fontSize: readNumber(input.fontSize, preferences.textStyle.fontSize, 8, 260),
      fontWeight: readFontWeight(input.fontWeight, preferences.textStyle.fontWeight),
      fill: readString(input.fill, preferences.textStyle.fill),
      align: readTextAlign(input.align, preferences.textStyle.align),
      lineHeight: readNumber(input.lineHeight, preferences.textStyle.lineHeight, 0.6, 3),
      letterSpacing: readNumber(input.letterSpacing, preferences.textStyle.letterSpacing, -20, 60),
      backgroundColor: readString(input.backgroundColor, preferences.textStyle.backgroundColor),
      padding: readNumber(input.padding, preferences.textStyle.padding, 0, 120),
      ...(flowId
        ? {
            flowId,
            flowSegmentIndex: Math.round(readNumber(input.flowSegmentIndex, 0, 0, MAX_PAGES - 1)),
            flowStartOffset,
            flowEndOffset,
          }
        : {}),
    };
  }

  if (type === 'image') {
    const src = readString(input.src, '').trim();
    if (!src) {
      return null;
    }

    return {
      ...normalizeBaseElement(input, index),
      type: 'image',
      src,
    };
  }

  return null;
};

const normalizePage = (input: unknown, index: number, preferences: EditorPreferences): Page | null => {
  if (!isRecord(input)) {
    return null;
  }

  const rawElements = Array.isArray(input.elements) ? input.elements : [];
  const elements = rawElements
    .slice(0, 300)
    .map((element, elementIndex) => normalizeCanvasElement(element, preferences, elementIndex))
    .filter((element): element is CanvasElement => Boolean(element));

  return {
    id: readString(input.id, makeId()) || makeId(),
    name: readString(input.name, `第 ${index + 1} 页`) || `第 ${index + 1} 页`,
    backgroundColor: readString(input.backgroundColor, preferences.backgroundColor),
    backgroundImage: normalizeBackgroundImage(input.backgroundImage, preferences.backgroundFit),
    elements,
    generatedByAutoLayout: input.generatedByAutoLayout === true,
  };
};

const normalizeWorkspace = (input: unknown, preferences: EditorPreferences): WorkspaceState | null => {
  if (!isRecord(input) || !Array.isArray(input.pages)) {
    return null;
  }

  const pages = input.pages
    .slice(0, MAX_PAGES)
    .map((page, pageIndex) => normalizePage(page, pageIndex, preferences))
    .filter((page): page is Page => Boolean(page));

  if (!pages.length) {
    return null;
  }

  const savedFlowId = readString(input.flowId, '').trim();
  const derivedFlowId =
    savedFlowId ||
    pages
      .flatMap((page) => page.elements)
      .find((element): element is TextElement => element.type === 'text' && Boolean(element.flowId))?.flowId ||
    null;
  const activePageIdInput = readString(input.activePageId, pages[0].id);
  const activePageId = pages.some((page) => page.id === activePageIdInput) ? activePageIdInput : pages[0].id;
  const flowText = readString(input.flowText, '');

  return {
    version: 1,
    pages: pages.map((page, index) => ({ ...page, name: page.name || `第 ${index + 1} 页` })),
    activePageId,
    articleText: readString(input.articleText, flowText),
    flowText,
    flowId: derivedFlowId,
    hasFlowLayout: input.hasFlowLayout === true && Boolean(derivedFlowId),
  };
};

const readWorkspace = (preferences: EditorPreferences): WorkspaceState | null => {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    return normalizeWorkspace(raw ? JSON.parse(raw) : null, preferences);
  } catch {
    return null;
  }
};

const writeWorkspace = (workspace: WorkspaceState) => {
  if (typeof window === 'undefined') {
    return true;
  }

  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(workspace));
    return true;
  } catch {
    return false;
  }
};

const createInitialEditorState = (): InitialEditorState => {
  const preferences = readPreferences();
  const workspace = readWorkspace(preferences);

  if (workspace) {
    const restoredPages =
      workspace.hasFlowLayout && workspace.flowId
        ? reflowPages(workspace.flowText, workspace.pages, preferences, workspace.flowId, workspace.pages[0]?.backgroundImage ?? null).pages
        : workspace.pages;
    const restoredActivePageId = restoredPages.some((page) => page.id === workspace.activePageId) ? workspace.activePageId : restoredPages[0]?.id ?? '';

    return {
      ...workspace,
      pages: clonePages(restoredPages),
      activePageId: restoredActivePageId,
      preferences,
      restoredFromWorkspace: true,
    };
  }

  const page = createPage(0, preferences);

  return {
    version: 1,
    preferences,
    pages: [page],
    activePageId: page.id,
    articleText: '',
    flowText: '',
    flowId: null,
    hasFlowLayout: false,
    restoredFromWorkspace: false,
  };
};

const getPageIndex = (pages: Page[], pageId: string) => Math.max(0, pages.findIndex((page) => page.id === pageId));

const normalizeParagraphs = (text: string) =>
  text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replace(/\n+/g, '\n').trim())
    .filter(Boolean);

const splitLongParagraph = (paragraph: string, maxChars: number) => {
  if (paragraph.length <= maxChars) {
    return [paragraph];
  }

  const sentences = paragraph.match(/[^。！？!?；;]+[。！？!?；;]?/g) ?? [paragraph];
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    const next = current ? `${current}${sentence}` : sentence;
    if (next.length > maxChars && current) {
      chunks.push(current.trim());
      current = sentence;
    } else if (sentence.length > maxChars) {
      if (current) {
        chunks.push(current.trim());
        current = '';
      }

      for (let index = 0; index < sentence.length; index += maxChars) {
        chunks.push(sentence.slice(index, index + maxChars).trim());
      }
    } else {
      current = next;
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  return chunks;
};

const buildTextElement = (
  text: string,
  preferences: EditorPreferences,
  index: number,
  flowMeta?: Pick<TextElement, 'flowId' | 'flowSegmentIndex' | 'flowStartOffset' | 'flowEndOffset'>,
): TextElement => {
  const marginX = 96;
  const marginY = 120;

  return {
    id: makeId(),
    type: 'text',
    x: marginX,
    y: marginY,
    width: CANVAS_WIDTH - marginX * 2,
    height: CANVAS_HEIGHT - marginY * 2,
    rotation: 0,
    opacity: preferences.textStyle.opacity,
    zIndex: index + 1,
    text,
    fontFamily: preferences.textStyle.fontFamily,
    fontSize: preferences.textStyle.fontSize,
    fontWeight: preferences.textStyle.fontWeight,
    fill: preferences.textStyle.fill,
    align: preferences.textStyle.align,
    lineHeight: preferences.textStyle.lineHeight,
    letterSpacing: preferences.textStyle.letterSpacing,
    backgroundColor: preferences.textStyle.backgroundColor,
    padding: preferences.textStyle.padding,
    ...flowMeta,
  };
};

const estimateCharsPerPage = (preferences: EditorPreferences) => {
  const textWidth = CANVAS_WIDTH - 192 - preferences.textStyle.padding * 2;
  const textHeight = CANVAS_HEIGHT - 240 - preferences.textStyle.padding * 2;
  const charWidth = Math.max(18, preferences.textStyle.fontSize * 0.95 + Math.max(0, preferences.textStyle.letterSpacing));
  const lineHeight = preferences.textStyle.fontSize * preferences.textStyle.lineHeight;
  const charsPerLine = Math.max(8, Math.floor(textWidth / charWidth));
  const linesPerPage = Math.max(4, Math.floor(textHeight / lineHeight));

  return Math.max(32, Math.floor(charsPerLine * linesPerPage * 0.92));
};

const getMeasureContext = (() => {
  let context: CanvasRenderingContext2D | null = null;

  return () => {
    if (!context) {
      context = document.createElement('canvas').getContext('2d');
    }

    return context;
  };
})();

const getTextFont = (style: TextStylePreferences) => {
  const weight = style.fontWeight === '400' ? '400' : '700';
  return `${weight} ${style.fontSize}px ${style.fontFamily}`;
};

const appendLineToPages = (pages: FlowLine[][], currentLines: FlowLine[], line: FlowLine, maxLinesPerPage: number) => {
  if (currentLines.length >= maxLinesPerPage) {
    pages.push([...currentLines]);
    currentLines.length = 0;
  }

  currentLines.push(line);
};

const paginateFlowText = (text: string, preferences: EditorPreferences): { chunks: FlowChunk[]; truncated: boolean } => {
  const context = getMeasureContext();
  if (!context) {
    return { chunks: [], truncated: false };
  }

  const style = preferences.textStyle;
  context.font = getTextFont(style);
  const maxWidth = CANVAS_WIDTH - 192 - style.padding * 2;
  const maxHeight = CANVAS_HEIGHT - 240 - style.padding * 2;
  const lineHeightPx = Math.max(1, style.fontSize * style.lineHeight);
  const maxLinesPerPage = Math.max(1, Math.floor(maxHeight / lineHeightPx) - FLOW_PAGE_BOTTOM_SAFE_LINES);
  const pages: FlowLine[][] = [];
  const currentLines: FlowLine[] = [];
  let lineText = '';
  let lineStart = 0;
  let lineWidth = 0;
  let truncated = false;

  const measure = (value: string) => context.measureText(value).width + Math.max(0, value.length - 1) * style.letterSpacing;
  const flushLine = (endOffset: number, force = false) => {
    if (!force && !lineText) {
      return;
    }

    appendLineToPages(
      pages,
      currentLines,
      {
        text: lineText,
        startOffset: lineStart,
        endOffset,
        width: lineWidth,
      },
      maxLinesPerPage,
    );
    lineText = '';
    lineStart = endOffset;
    lineWidth = 0;
  };

  for (let index = 0; index < text.length; index += 1) {
    if (pages.length >= MAX_PAGES) {
      truncated = true;
      break;
    }

    const char = text[index];
    if (char === '\n') {
      flushLine(index, true);
      lineStart = index + 1;
      continue;
    }

    const nextText = `${lineText}${char}`;
    const nextWidth = measure(nextText);
    if (lineText && nextWidth > maxWidth) {
      flushLine(index);
      if (pages.length >= MAX_PAGES) {
        truncated = true;
        break;
      }
      lineText = char;
      lineStart = index;
      lineWidth = measure(char);
    } else {
      lineText = nextText;
      lineWidth = nextWidth;
    }
  }

  if (!truncated && (lineText || text.endsWith('\n') || !text.length)) {
    flushLine(text.length, true);
  }

  if (currentLines.length && pages.length < MAX_PAGES) {
    pages.push([...currentLines]);
  } else if (currentLines.length) {
    truncated = true;
  }

  const chunks = pages.slice(0, MAX_PAGES).map((lines) => {
    const startOffset = lines[0]?.startOffset ?? 0;
    const endOffset = lines[lines.length - 1]?.endOffset ?? startOffset;
    return {
      text: text.slice(startOffset, endOffset),
      startOffset,
      endOffset,
      lines,
    };
  });

  return { chunks, truncated };
};

const buildAutoLayoutPages = (
  articleText: string,
  preferences: EditorPreferences,
  backgroundImage: BackgroundImage | null,
) => {
  const maxChars = estimateCharsPerPage(preferences);
  const paragraphs = normalizeParagraphs(articleText);
  const chunks: string[] = [];

  for (const paragraph of paragraphs) {
    for (const chunk of splitLongParagraph(paragraph, maxChars)) {
      if (!chunks.length) {
        chunks.push(chunk);
        continue;
      }

      const last = chunks[chunks.length - 1];
      const joined = `${last}\n\n${chunk}`;
      if (joined.length <= maxChars) {
        chunks[chunks.length - 1] = joined;
      } else {
        chunks.push(chunk);
      }
    }
  }

  const truncated = chunks.length > MAX_PAGES;
  const pageChunks = chunks.slice(0, MAX_PAGES);

  if (!pageChunks.length) {
    return {
      pages: [{ ...createPage(0, preferences, backgroundImage), generatedByAutoLayout: true }],
      truncated: false,
    };
  }

  return {
    pages: pageChunks.map((text, index) => ({
      ...createPage(index, preferences, backgroundImage ? { ...backgroundImage } : null),
      generatedByAutoLayout: true,
      elements: [buildTextElement(text, preferences, 0)],
    })),
    truncated,
  };
};

const buildFlowChunks = (text: string, preferences: EditorPreferences): { chunks: FlowChunk[]; truncated: boolean } =>
  paginateFlowText(text, preferences);

const hasManualElements = (page: Page, flowId: string) =>
  page.elements.some((element) => element.type !== 'text' || element.flowId !== flowId);

const findFlowElementByOffset = (pages: Page[], flowId: string, offset: number) => {
  for (const page of pages) {
    for (const element of page.elements) {
      if (element.type !== 'text' || element.flowId !== flowId) {
        continue;
      }

      const start = element.flowStartOffset ?? 0;
      const end = element.flowEndOffset ?? start;
      if ((offset >= start && offset <= end) || (offset === 0 && start === 0)) {
        return { page, element };
      }
    }
  }

  const flowElements = pages.flatMap((page) =>
    page.elements
      .filter((element): element is TextElement => element.type === 'text' && element.flowId === flowId)
      .map((element) => ({ page, element })),
  );

  return flowElements[flowElements.length - 1] ?? null;
};

const getFlowBackgroundSource = (pages: Page[], flowId: string, preferences: EditorPreferences, fallbackImage: BackgroundImage | null) => {
  const flowPages = pages.filter((page) => page.elements.some((element) => element.type === 'text' && element.flowId === flowId));
  const source = flowPages[flowPages.length - 1] ?? pages[pages.length - 1];

  return {
    backgroundColor: source?.backgroundColor ?? preferences.backgroundColor,
    backgroundImage: source?.backgroundImage ? { ...source.backgroundImage } : fallbackImage ? { ...fallbackImage } : null,
  };
};

const reflowPages = (
  text: string,
  currentPages: Page[],
  preferences: EditorPreferences,
  flowId: string,
  fallbackBackgroundImage: BackgroundImage | null,
) => {
  const { chunks, truncated } = buildFlowChunks(text, preferences);
  const backgroundSource = getFlowBackgroundSource(currentPages, flowId, preferences, fallbackBackgroundImage);
  const basePages = currentPages.map((page) => ({
    ...clonePage(page),
    elements: page.elements.filter((element) => element.type !== 'text' || element.flowId !== flowId),
  }));

  const requiredPageCount = Math.max(1, chunks.length);
  const workingPages = [...basePages];

  while (workingPages.length < requiredPageCount && workingPages.length < MAX_PAGES) {
    const page = createPage(workingPages.length, preferences, backgroundSource.backgroundImage ? { ...backgroundSource.backgroundImage } : null);
    page.backgroundColor = backgroundSource.backgroundColor;
    page.generatedByAutoLayout = true;
    workingPages.push(page);
  }

  for (let index = 0; index < workingPages.length; index += 1) {
    const chunk = chunks[index];
    if (!chunk) {
      continue;
    }

    const flowElement = buildTextElement(chunk.text, preferences, index, {
      flowId,
      flowSegmentIndex: index,
      flowStartOffset: chunk.startOffset,
      flowEndOffset: chunk.endOffset,
    });
    const manualElements = workingPages[index].elements;
    const nextZ = manualElements.length ? Math.min(...manualElements.map((element) => element.zIndex)) - 1 : 1;
    workingPages[index] = {
      ...workingPages[index],
      generatedByAutoLayout: true,
      elements: [{ ...flowElement, zIndex: nextZ }, ...manualElements],
    };
  }

  const trimmedPages = workingPages.filter((page, index) => {
    if (index < requiredPageCount) {
      return true;
    }

    return hasManualElements(page, flowId);
  });

  return {
    pages: trimmedPages.map((page, index) => ({ ...page, name: `第 ${index + 1} 页` })),
    truncated,
  };
};

const getBackgroundImageRect = (image: HTMLImageElement, fit: BackgroundFit) => {
  if (fit === 'stretch' || fit === 'repeat') {
    return {
      x: 0,
      y: 0,
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      crop: undefined,
    };
  }

  const imageRatio = image.width / image.height;
  const canvasRatio = CANVAS_WIDTH / CANVAS_HEIGHT;

  if (fit === 'contain') {
    const width = imageRatio > canvasRatio ? CANVAS_WIDTH : CANVAS_HEIGHT * imageRatio;
    const height = imageRatio > canvasRatio ? CANVAS_WIDTH / imageRatio : CANVAS_HEIGHT;

    return {
      x: (CANVAS_WIDTH - width) / 2,
      y: (CANVAS_HEIGHT - height) / 2,
      width,
      height,
      crop: undefined,
    };
  }

  const cropWidth = imageRatio > canvasRatio ? image.height * canvasRatio : image.width;
  const cropHeight = imageRatio > canvasRatio ? image.height : image.width / canvasRatio;

  return {
    x: 0,
    y: 0,
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    crop: {
      x: (image.width - cropWidth) / 2,
      y: (image.height - cropHeight) / 2,
      width: cropWidth,
      height: cropHeight,
    },
  };
};

function useImage(src: string) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!src) {
      setImage(null);
      return;
    }

    const nextImage = new window.Image();
    nextImage.crossOrigin = 'anonymous';
    nextImage.onload = () => setImage(nextImage);
    nextImage.onerror = () => setImage(null);
    nextImage.src = src;

    return () => {
      nextImage.onload = null;
      nextImage.onerror = null;
    };
  }, [src]);

  return image;
}

type BackgroundLayerProps = {
  page: Page;
  onSelectPage: () => void;
};

function BackgroundLayer({ page, onSelectPage }: BackgroundLayerProps) {
  const image = useImage(page.backgroundImage?.src ?? '');
  const fit = page.backgroundImage?.fit ?? 'cover';
  const rect = image ? getBackgroundImageRect(image, fit) : null;

  return (
    <>
      <Rect width={CANVAS_WIDTH} height={CANVAS_HEIGHT} fill={page.backgroundColor} onMouseDown={onSelectPage} onTouchStart={onSelectPage} />
      {image && rect && fit === 'repeat' && (
        <Rect
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          fillPatternImage={image}
          fillPatternRepeat="repeat"
          fillPatternScaleX={CANVAS_WIDTH / Math.max(image.width, 1)}
          fillPatternScaleY={CANVAS_WIDTH / Math.max(image.width, 1)}
          listening={false}
        />
      )}
      {image && rect && fit !== 'repeat' && (
        <KonvaImage
          image={image}
          x={rect.x}
          y={rect.y}
          width={rect.width}
          height={rect.height}
          crop={rect.crop}
          listening={false}
        />
      )}
    </>
  );
}

type ElementNodeProps = {
  element: CanvasElement;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onChange: (id: string, patch: Partial<CanvasElement>) => void;
  onBeginEditText: (id: string) => void;
};

function ElementNode({ element, onSelect, onChange, onBeginEditText }: ElementNodeProps) {
  const image = useImage(element.type === 'image' ? element.src : '');

  const commonProps = {
    id: element.id,
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
    rotation: element.rotation,
    opacity: element.opacity,
    draggable: true,
    onClick: (event: KonvaEventObject<MouseEvent>) => {
      event.cancelBubble = true;
      onSelect(element.id);
    },
    onTap: (event: KonvaEventObject<TouchEvent>) => {
      event.cancelBubble = true;
      onSelect(element.id);
    },
    onDragStart: () => onSelect(element.id),
    onDragEnd: (event: KonvaEventObject<DragEvent>) => {
      onChange(element.id, {
        x: event.target.x(),
        y: event.target.y(),
      } as Partial<CanvasElement>);
    },
    onTransformEnd: (event: KonvaEventObject<Event>) => {
      const node = event.target;
      const scaleX = node.scaleX();
      const scaleY = node.scaleY();

      node.scaleX(1);
      node.scaleY(1);

      onChange(element.id, {
        x: node.x(),
        y: node.y(),
        width: Math.max(30, node.width() * scaleX),
        height: Math.max(30, node.height() * scaleY),
        rotation: node.rotation(),
      } as Partial<CanvasElement>);
    },
  };

  if (element.type === 'image') {
    return <KonvaImage {...commonProps} image={image ?? undefined} listening={Boolean(image)} />;
  }

  return (
    <Group {...commonProps}>
      <Rect
        width={element.width}
        height={element.height}
        fill={element.backgroundColor === 'transparent' ? undefined : element.backgroundColor}
        cornerRadius={22}
        listening={false}
      />
      <KonvaText
        width={element.width}
        height={element.height}
        text={element.text}
        fill={element.fill}
        fontFamily={element.fontFamily}
        fontSize={element.fontSize}
        fontStyle={element.fontWeight === '400' ? 'normal' : 'bold'}
        fontVariant="normal"
        align={element.align}
        lineHeight={element.lineHeight}
        letterSpacing={element.letterSpacing}
        padding={element.padding}
        verticalAlign="top"
        wrap="word"
        fillAfterStrokeEnabled
        onDblClick={() => onBeginEditText(element.id)}
        onDblTap={() => onBeginEditText(element.id)}
      />
    </Group>
  );
}

type PageCanvasProps = {
  page: Page;
  pageIndex: number;
  totalPages: number;
  isActive: boolean;
  selectedId: string | null;
  scale: number;
  canDelete: boolean;
  setStageRef: (pageId: string, stage: Konva.Stage | null) => void;
  setTransformerRef: (pageId: string, transformer: Konva.Transformer | null) => void;
  onSelectPage: (pageId: string) => void;
  onSelectElement: (pageId: string, elementId: string) => void;
  onChangeElement: (pageId: string, elementId: string, patch: Partial<CanvasElement>) => void;
  onBeginEditText: (pageId: string, elementId: string) => void;
  onDeletePage: (pageId: string) => void;
  onDuplicatePage: (pageId: string) => void;
};

function PageCanvas({
  page,
  pageIndex,
  totalPages,
  isActive,
  selectedId,
  scale,
  canDelete,
  setStageRef,
  setTransformerRef,
  onSelectPage,
  onSelectElement,
  onChangeElement,
  onBeginEditText,
  onDeletePage,
  onDuplicatePage,
}: PageCanvasProps) {
  const transformerRef = useRef<Konva.Transformer | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);

  useEffect(() => {
    setStageRef(page.id, stageRef.current);
    return () => setStageRef(page.id, null);
  }, [page.id, setStageRef]);

  useEffect(() => {
    setTransformerRef(page.id, transformerRef.current);
    return () => setTransformerRef(page.id, null);
  }, [page.id, setTransformerRef]);

  useEffect(() => {
    const transformer = transformerRef.current;
    const stage = stageRef.current;

    if (!transformer || !stage || !isActive || !selectedId) {
      transformer?.nodes([]);
      transformer?.getLayer()?.batchDraw();
      return;
    }

    const selectedNode = stage.findOne(`#${selectedId}`);
    if (selectedNode) {
      transformer.nodes([selectedNode]);
    } else {
      transformer.nodes([]);
    }
    transformer.getLayer()?.batchDraw();
  }, [isActive, page.elements, selectedId]);

  return (
    <article className={`page-card ${isActive ? 'active' : ''}`} onMouseDown={() => onSelectPage(page.id)}>
      <div className="page-card-header">
        <button className="page-title-button" type="button" onClick={() => onSelectPage(page.id)}>
          {pageIndex + 1} / {totalPages}
        </button>
        <div className="page-card-actions">
          <button className="mini-icon-button" type="button" title="复制页面" onClick={() => onDuplicatePage(page.id)}>
            <Copy size={15} />
          </button>
          <button
            className="mini-icon-button danger"
            type="button"
            title="删除页面"
            disabled={!canDelete}
            onClick={() => onDeletePage(page.id)}
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>
      <div className="stage-wrap" style={{ width: CANVAS_WIDTH * scale, height: CANVAS_HEIGHT * scale }}>
        <Stage
          ref={stageRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          style={{
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
          onMouseDown={(event) => {
            onSelectPage(page.id);
            if (event.target === event.target.getStage()) {
              onSelectElement(page.id, '');
            }
          }}
          onTouchStart={(event) => {
            onSelectPage(page.id);
            if (event.target === event.target.getStage()) {
              onSelectElement(page.id, '');
            }
          }}
        >
          <Layer>
            <BackgroundLayer page={page} onSelectPage={() => onSelectElement(page.id, '')} />
            {sortByLayer(page.elements).map((element) => (
              <ElementNode
                key={element.id}
                element={element}
                isSelected={isActive && selectedId === element.id}
                onSelect={(elementId) => onSelectElement(page.id, elementId)}
                onChange={(elementId, patch) => onChangeElement(page.id, elementId, patch)}
                onBeginEditText={(elementId) => onBeginEditText(page.id, elementId)}
              />
            ))}
            <Transformer
              ref={transformerRef}
              rotateEnabled
              enabledAnchors={[
                'top-left',
                'top-center',
                'top-right',
                'middle-left',
                'middle-right',
                'bottom-left',
                'bottom-center',
                'bottom-right',
              ]}
              anchorSize={16}
              anchorCornerRadius={8}
              anchorStroke="#ef4444"
              borderStroke="#ef4444"
              boundBoxFunc={(oldBox, newBox) => {
                if (newBox.width < 30 || newBox.height < 30) {
                  return oldBox;
                }

                return newBox;
              }}
            />
          </Layer>
        </Stage>
      </div>
    </article>
  );
}

function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const backgroundInputRef = useRef<HTMLInputElement>(null);
  const pagesAreaRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const stageRefs = useRef(new Map<string, Konva.Stage>());
  const transformerRefs = useRef(new Map<string, Konva.Transformer>());
  const initialStateRef = useRef<InitialEditorState>(createInitialEditorState());
  const initialSnapshotRef = useRef<Snapshot>({
    pages: clonePages(initialStateRef.current.pages),
    activePageId: initialStateRef.current.activePageId,
    articleText: initialStateRef.current.articleText,
    flowText: initialStateRef.current.flowText,
    flowId: initialStateRef.current.flowId,
    hasFlowLayout: initialStateRef.current.hasFlowLayout,
  });
  const restoredFromWorkspaceRef = useRef(initialStateRef.current.restoredFromWorkspace);

  const [preferences, setPreferences] = useState<EditorPreferences>(() => initialStateRef.current.preferences);
  const [pages, setPages] = useState<Page[]>(() => clonePages(initialStateRef.current.pages));
  const [activePageId, setActivePageId] = useState(() => initialStateRef.current.activePageId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toolMode, setToolMode] = useState<ToolMode>('select');
  const [articleText, setArticleText] = useState(() => initialStateRef.current.articleText);
  const [flowText, setFlowText] = useState(() => initialStateRef.current.flowText);
  const [flowId, setFlowId] = useState<string | null>(() => initialStateRef.current.flowId);
  const [hasFlowLayout, setHasFlowLayout] = useState(() => initialStateRef.current.hasFlowLayout);
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [templateStatus, setTemplateStatus] = useState('模板加载中');
  const [history, setHistory] = useState<Snapshot[]>(() => [cloneSnapshot(initialSnapshotRef.current)]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [editingText, setEditingText] = useState<{ pageId: string; elementId: string } | null>(null);
  const [inlineEditor, setInlineEditor] = useState<InlineEditorState | null>(null);
  const [textDraft, setTextDraft] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [stageScale, setStageScale] = useState(0.32);
  const [fontStatus, setFontStatus] = useState('字体加载中');
  const historyRef = useRef<Snapshot[]>([cloneSnapshot(initialSnapshotRef.current)]);
  const historyIndexRef = useRef(0);
  const pendingReflowTimerRef = useRef<number | null>(null);
  const workspaceSaveTimerRef = useRef<number | null>(null);
  const workspaceQuotaToastShownRef = useRef(false);
  const latestWorkspaceRef = useRef<WorkspaceState>({
    version: 1,
    pages: clonePages(initialStateRef.current.pages),
    activePageId: initialStateRef.current.activePageId,
    articleText: initialStateRef.current.articleText,
    flowText: initialStateRef.current.flowText,
    flowId: initialStateRef.current.flowId,
    hasFlowLayout: initialStateRef.current.hasFlowLayout,
  });

  const activePage = useMemo(() => pages.find((page) => page.id === activePageId) ?? pages[0], [activePageId, pages]);
  const activePageIndex = activePage ? getPageIndex(pages, activePage.id) : 0;
  const selectedElement = useMemo(
    () => activePage?.elements.find((element) => element.id === selectedId) ?? null,
    [activePage, selectedId],
  );
  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;
  const displayText = hasFlowLayout ? flowText : articleText;
  const estimatedPages = useMemo(() => {
    const chunks = normalizeParagraphs(displayText).flatMap((paragraph) => splitLongParagraph(paragraph, estimateCharsPerPage(preferences)));
    return clamp(Math.max(1, chunks.length), 1, MAX_PAGES);
  }, [displayText, preferences]);
  const currentBackgroundImage = activePage?.backgroundImage ?? null;

  const showToast = useCallback((kind: ToastKind, message: string) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, kind, message }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 2800);
  }, []);

  useEffect(() => {
    if (workspaceSaveTimerRef.current) {
      window.clearTimeout(workspaceSaveTimerRef.current);
    }

    const nextActivePageId = pages.some((page) => page.id === activePageId) ? activePageId : pages[0]?.id ?? '';
    latestWorkspaceRef.current = {
      version: 1,
      pages: clonePages(pages),
      activePageId: nextActivePageId,
      articleText,
      flowText,
      flowId,
      hasFlowLayout,
    };

    workspaceSaveTimerRef.current = window.setTimeout(() => {
      const saved = writeWorkspace(latestWorkspaceRef.current);

      if (!saved && !workspaceQuotaToastShownRef.current) {
        workspaceQuotaToastShownRef.current = true;
        showToast('error', '浏览器缓存空间不足，当前草稿可能无法完整保存');
      }
    }, 400);

    return () => {
      if (workspaceSaveTimerRef.current) {
        window.clearTimeout(workspaceSaveTimerRef.current);
      }
    };
  }, [activePageId, articleText, flowId, flowText, hasFlowLayout, pages, showToast]);

  useEffect(() => {
    const saveLatestWorkspace = () => {
      writeWorkspace(latestWorkspaceRef.current);
    };

    window.addEventListener('beforeunload', saveLatestWorkspace);
    return () => window.removeEventListener('beforeunload', saveLatestWorkspace);
  }, []);

  const persistPreferences = useCallback((producer: (current: EditorPreferences) => EditorPreferences) => {
    setPreferences((current) => {
      const next = producer(current);
      writePreferences(next);
      return next;
    });
  }, []);

  const pushHistory = useCallback(
    (
      nextPages: Page[],
      nextActivePageId: string,
      nextArticleText: string,
      nextFlowText: string,
      nextFlowId: string | null,
      nextHasFlowLayout: boolean,
    ) => {
      const base = historyRef.current.slice(0, historyIndexRef.current + 1);
      let next = [
        ...base,
        {
          pages: clonePages(nextPages),
          activePageId: nextActivePageId,
          articleText: nextArticleText,
          flowText: nextFlowText,
          flowId: nextFlowId,
          hasFlowLayout: nextHasFlowLayout,
        },
      ];

      if (next.length > HISTORY_LIMIT) {
        next = next.slice(next.length - HISTORY_LIMIT);
      }

      const nextIndex = next.length - 1;
      historyRef.current = next;
      historyIndexRef.current = nextIndex;
      setHistory(next);
      setHistoryIndex(nextIndex);
    },
    [],
  );

  const commitPages = useCallback(
    (
      producer: (current: Page[]) => {
        pages: Page[];
        activePageId?: string;
        selectedId?: string | null;
        articleText?: string;
        flowText?: string;
        flowId?: string | null;
        hasFlowLayout?: boolean;
      },
      options?: { message?: string; kind?: ToastKind },
    ) => {
      setPages((current) => {
        const produced = producer(clonePages(current));
        const nextActivePageId = produced.activePageId ?? activePageId;
        const nextArticleText = produced.articleText ?? (produced.flowText !== undefined ? produced.flowText : articleText);
        const nextFlowText = produced.flowText ?? flowText;
        const nextFlowId = produced.flowId !== undefined ? produced.flowId : flowId;
        const nextHasFlowLayout = produced.hasFlowLayout ?? hasFlowLayout;
        pushHistory(produced.pages, nextActivePageId, nextArticleText, nextFlowText, nextFlowId, nextHasFlowLayout);

        if (produced.activePageId !== undefined) {
          setActivePageId(produced.activePageId);
        }

        if (produced.selectedId !== undefined) {
          setSelectedId(produced.selectedId);
        }

        if (produced.flowText !== undefined) {
          setFlowText(produced.flowText);
        }

        if (produced.articleText !== undefined) {
          setArticleText(produced.articleText);
        } else if (produced.flowText !== undefined) {
          setArticleText(produced.flowText);
        }

        if (produced.flowId !== undefined) {
          setFlowId(produced.flowId);
        }

        if (produced.hasFlowLayout !== undefined) {
          setHasFlowLayout(produced.hasFlowLayout);
        }

        return produced.pages;
      });

      if (options?.message) {
        showToast(options.kind ?? 'success', options.message);
      }
    },
    [activePageId, flowId, flowText, hasFlowLayout, pushHistory, showToast],
  );

  const setStageRef = useCallback((pageId: string, stage: Konva.Stage | null) => {
    if (stage) {
      stageRefs.current.set(pageId, stage);
    } else {
      stageRefs.current.delete(pageId);
    }
  }, []);

  const setTransformerRef = useCallback((pageId: string, transformer: Konva.Transformer | null) => {
    if (transformer) {
      transformerRefs.current.set(pageId, transformer);
    } else {
      transformerRefs.current.delete(pageId);
    }
  }, []);

  const updateActivePage = useCallback(
    (patch: Partial<Page>, options?: { message?: string }) => {
      if (!activePage) {
        return;
      }

      commitPages(
        (current) => ({
          pages: current.map((page) => (page.id === activePage.id ? { ...page, ...patch } : page)),
        }),
        options,
      );
    },
    [activePage, commitPages],
  );

  const updateAllBackgroundColor = useCallback(
    (color: string) => {
      persistPreferences((current) => ({ ...current, backgroundColor: color }));
      commitPages((current) => ({
        pages: current.map((page) => ({ ...page, backgroundColor: color })),
      }));
    },
    [commitPages, persistPreferences],
  );

  const updateAllBackgroundImage = useCallback(
    (backgroundImage: BackgroundImage | null, options?: { persistTemplateId?: string; message?: string }) => {
      persistPreferences((current) => ({
        ...current,
        backgroundFit: backgroundImage?.fit ?? current.backgroundFit,
        backgroundTemplateId: options?.persistTemplateId ?? current.backgroundTemplateId,
      }));
      commitPages(
        (current) => ({
          pages: current.map((page) => ({
            ...page,
            backgroundImage: backgroundImage ? { ...backgroundImage } : null,
          })),
        }),
        { message: options?.message },
      );
    },
    [commitPages, persistPreferences],
  );

  const updateBackgroundFit = useCallback(
    (fit: BackgroundFit) => {
      persistPreferences((current) => ({ ...current, backgroundFit: fit }));
      commitPages((current) => ({
        pages: current.map((page) => ({
          ...page,
          backgroundImage: page.backgroundImage ? { ...page.backgroundImage, fit } : page.backgroundImage,
        })),
      }));
    },
    [commitPages, persistPreferences],
  );

  const updateElement = useCallback(
    (pageId: string, id: string, patch: Partial<CanvasElement>) => {
      commitPages((current) => ({
        pages: current.map((page) =>
          page.id === pageId
            ? {
                ...page,
                elements: page.elements.map((element) => (element.id === id ? ({ ...element, ...patch } as CanvasElement) : element)),
              }
            : page,
        ),
      }));
    },
    [commitPages],
  );

  const applyFlowText = useCallback(
    (nextText: string, options?: { immediate?: boolean; message?: string; selectionOffset?: number }) => {
      const nextFlowId = flowId ?? makeId();
      const sourceBackground = currentBackgroundImage ? { ...currentBackgroundImage } : null;
      const run = () => {
        commitPages(
          (current) => {
            const result = reflowPages(nextText, current, preferences, nextFlowId, sourceBackground);
            const target = typeof options?.selectionOffset === 'number' ? findFlowElementByOffset(result.pages, nextFlowId, options.selectionOffset) : null;
            return {
              pages: result.pages,
              activePageId: target?.page.id ?? activePageId ?? result.pages[0]?.id,
              selectedId: target?.element.id ?? null,
              flowText: nextText,
              flowId: nextFlowId,
              hasFlowLayout: true,
            };
          },
          options?.message
            ? { message: options.message }
            : undefined,
        );
      };

      setArticleText(nextText);
      setFlowText(nextText);
      setFlowId(nextFlowId);
      setHasFlowLayout(true);

      if (pendingReflowTimerRef.current) {
        window.clearTimeout(pendingReflowTimerRef.current);
        pendingReflowTimerRef.current = null;
      }

      if (options?.immediate) {
        run();
        return;
      }

      pendingReflowTimerRef.current = window.setTimeout(run, 300);
    },
    [activePageId, commitPages, currentBackgroundImage, flowId, preferences],
  );

  const addText = useCallback(() => {
    if (!activePage) {
      return;
    }

    const id = makeId();
    const textElement: TextElement = {
      id,
      type: 'text',
      x: 120,
      y: 180,
      width: 840,
      height: 260,
      rotation: 0,
      opacity: preferences.textStyle.opacity,
      zIndex: 1,
      text: '双击编辑文案',
      fontFamily: preferences.textStyle.fontFamily,
      fontSize: preferences.textStyle.fontSize,
      fontWeight: preferences.textStyle.fontWeight,
      fill: preferences.textStyle.fill,
      align: preferences.textStyle.align,
      lineHeight: preferences.textStyle.lineHeight,
      letterSpacing: preferences.textStyle.letterSpacing,
      backgroundColor: preferences.textStyle.backgroundColor,
      padding: preferences.textStyle.padding,
    };

    commitPages(
      (current) => ({
        pages: current.map((page) => {
          if (page.id !== activePage.id) {
            return page;
          }
          const nextZ = page.elements.length ? Math.max(...page.elements.map((element) => element.zIndex)) + 1 : 1;
          return { ...page, elements: [...page.elements, { ...textElement, zIndex: nextZ }] };
        }),
        selectedId: id,
      }),
      { message: '文本已插入' },
    );
  }, [activePage, commitPages, preferences.textStyle]);

  const addImageDataUrl = useCallback(
    (src: string, imageWidth: number, imageHeight: number) => {
      if (!activePage) {
        return;
      }

      const maxWidth = CANVAS_WIDTH * 0.68;
      const maxHeight = CANVAS_HEIGHT * 0.62;
      const ratio = Math.min(maxWidth / imageWidth, maxHeight / imageHeight, 1);
      const width = imageWidth * ratio;
      const height = imageHeight * ratio;
      const id = makeId();
      const imageElement: ImageElement = {
        id,
        type: 'image',
        x: (CANVAS_WIDTH - width) / 2,
        y: (CANVAS_HEIGHT - height) / 2,
        width,
        height,
        rotation: 0,
        opacity: preferences.imageStyle.opacity,
        zIndex: 1,
        src,
      };

      commitPages(
        (current) => ({
          pages: current.map((page) => {
            if (page.id !== activePage.id) {
              return page;
            }
            const nextZ = page.elements.length ? Math.max(...page.elements.map((element) => element.zIndex)) + 1 : 1;
            return { ...page, elements: [...page.elements, { ...imageElement, zIndex: nextZ }] };
          }),
          selectedId: id,
        }),
        { message: '图片已插入' },
      );
    },
    [activePage, commitPages, preferences.imageStyle.opacity],
  );

  const addImageFromFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) {
        showToast('error', '请选择图片文件');
        return;
      }

      try {
        const src = await fileToDataUrl(file);
        const probe = new window.Image();
        probe.onload = () => addImageDataUrl(src, probe.width, probe.height);
        probe.onerror = () => showToast('error', '图片读取失败');
        probe.src = src;
      } catch {
        showToast('error', '图片上传失败');
      }
    },
    [addImageDataUrl, showToast],
  );

  const addImagesFromFiles = useCallback(
    async (files: FileList | File[]) => {
      const imageFiles = Array.from(files).filter((file) => file.type.startsWith('image/'));

      if (!imageFiles.length) {
        showToast('error', '没有找到可用图片');
        return;
      }

      for (const file of imageFiles) {
        await addImageFromFile(file);
      }
    },
    [addImageFromFile, showToast],
  );

  const uploadBackgroundFromFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) {
        showToast('error', '请选择图片文件');
        return;
      }

      try {
        const src = await fileToDataUrl(file);
        updateAllBackgroundImage(
          {
            src,
            fit: preferences.backgroundFit,
            name: file.name,
          },
          { persistTemplateId: '', message: '背景图已应用' },
        );
    } catch {
      showToast('error', '背景图上传失败');
    }
  },
    [preferences.backgroundFit, showToast, updateAllBackgroundImage],
  );

  const deleteSelected = useCallback(() => {
    if (!selectedId || !activePage) {
      return;
    }

    commitPages(
      (current) => ({
        pages: current.map((page) =>
          page.id === activePage.id ? { ...page, elements: page.elements.filter((element) => element.id !== selectedId) } : page,
        ),
        selectedId: null,
      }),
      { message: '已删除' },
    );
  }, [activePage, commitPages, selectedId]);

  const duplicateSelected = useCallback(() => {
    if (!selectedElement || !activePage) {
      return;
    }

    const id = makeId();
    const duplicate = {
      ...selectedElement,
      id,
      x: selectedElement.x + 36,
      y: selectedElement.y + 36,
      zIndex: 1,
    } as CanvasElement;

    commitPages(
      (current) => ({
        pages: current.map((page) => {
          if (page.id !== activePage.id) {
            return page;
          }
          const nextZ = page.elements.length ? Math.max(...page.elements.map((element) => element.zIndex)) + 1 : 1;
          return { ...page, elements: [...page.elements, { ...duplicate, zIndex: nextZ }] };
        }),
        selectedId: id,
      }),
      { message: '已复制元素' },
    );
  }, [activePage, commitPages, selectedElement]);

  const moveLayer = useCallback(
    (direction: 'up' | 'down') => {
      if (!selectedId || !activePage) {
        return;
      }

      const ordered = sortByLayer(cloneElements(activePage.elements));
      const index = ordered.findIndex((element) => element.id === selectedId);
      const targetIndex = direction === 'up' ? index + 1 : index - 1;

      if (index < 0 || targetIndex < 0 || targetIndex >= ordered.length) {
        return;
      }

      const currentZ = ordered[index].zIndex;
      ordered[index].zIndex = ordered[targetIndex].zIndex;
      ordered[targetIndex].zIndex = currentZ;
      const byId = new Map(ordered.map((element) => [element.id, element]));

      commitPages((current) => ({
        pages: current.map((page) => (page.id === activePage.id ? { ...page, elements: page.elements.map((element) => byId.get(element.id) ?? element) } : page)),
      }));
    },
    [activePage, commitPages, selectedId],
  );

  const addPage = useCallback(() => {
    if (pages.length >= MAX_PAGES) {
      showToast('error', '最多支持 18 页');
      return;
    }

    const page = createPage(pages.length, preferences, currentBackgroundImage ? { ...currentBackgroundImage } : null);
    commitPages(
      (current) => ({
        pages: [...current, page],
        activePageId: page.id,
        selectedId: null,
      }),
      { message: '页面已新增' },
    );
  }, [commitPages, currentBackgroundImage, pages.length, preferences, showToast]);

  const deletePage = useCallback(
    (pageId: string) => {
      if (pages.length <= 1) {
        showToast('error', '至少保留 1 页');
        return;
      }

      commitPages(
        (current) => {
          const index = getPageIndex(current, pageId);
          const nextPages = current.filter((page) => page.id !== pageId);
          const nextActivePageId = pageId === activePageId ? nextPages[Math.max(0, index - 1)]?.id ?? nextPages[0].id : activePageId;
          return {
            pages: nextPages.map((page, pageIndex) => ({ ...page, name: `第 ${pageIndex + 1} 页` })),
            activePageId: nextActivePageId,
            selectedId: null,
          };
        },
        { message: '页面已删除' },
      );
    },
    [activePageId, commitPages, pages.length, showToast],
  );

  const duplicatePage = useCallback(
    (pageId: string) => {
      if (pages.length >= MAX_PAGES) {
        showToast('error', '最多支持 18 页');
        return;
      }

      const source = pages.find((page) => page.id === pageId);
      if (!source) {
        return;
      }

      const duplicate: Page = {
        ...clonePage(source),
        id: makeId(),
        name: `第 ${pages.length + 1} 页`,
        elements: source.elements.map((element) => ({ ...element, id: makeId() })),
        generatedByAutoLayout: false,
      };

      commitPages(
        (current) => ({
          pages: [...current, duplicate],
          activePageId: duplicate.id,
          selectedId: null,
        }),
        { message: '页面已复制' },
      );
    },
    [commitPages, pages, showToast],
  );

  const runAutoLayout = useCallback(() => {
    const sourceText = displayText;
    if (!sourceText.trim()) {
      showToast('error', '请先输入文案');
      return;
    }

    const nextFlowId = flowId ?? makeId();
    commitPages(
      (current) => {
        const result = reflowPages(sourceText, current, preferences, nextFlowId, currentBackgroundImage ? { ...currentBackgroundImage } : null);
        return {
          pages: result.pages,
          activePageId: result.pages[0]?.id ?? activePageId,
          selectedId: null,
          flowText: sourceText,
          flowId: nextFlowId,
          hasFlowLayout: true,
        };
      },
      { message: '正文流已创建，修改文案会自动重排' },
    );
  }, [activePageId, commitPages, currentBackgroundImage, displayText, flowId, preferences, showToast]);

  const undo = useCallback(() => {
    if (!canUndo) {
      return;
    }

    const nextIndex = historyIndex - 1;
    const snapshot = history[nextIndex];
    historyIndexRef.current = nextIndex;
    setHistoryIndex(nextIndex);
    setPages(clonePages(snapshot.pages));
    setActivePageId(snapshot.activePageId);
    setArticleText(snapshot.articleText);
    setFlowText(snapshot.flowText);
    setFlowId(snapshot.flowId);
    setHasFlowLayout(snapshot.hasFlowLayout);
    setSelectedId(null);
  }, [canUndo, history, historyIndex]);

  const redo = useCallback(() => {
    if (!canRedo) {
      return;
    }

    const nextIndex = historyIndex + 1;
    const snapshot = history[nextIndex];
    historyIndexRef.current = nextIndex;
    setHistoryIndex(nextIndex);
    setPages(clonePages(snapshot.pages));
    setActivePageId(snapshot.activePageId);
    setArticleText(snapshot.articleText);
    setFlowText(snapshot.flowText);
    setFlowId(snapshot.flowId);
    setHasFlowLayout(snapshot.hasFlowLayout);
    setSelectedId(null);
  }, [canRedo, history, historyIndex]);

  const clearAllPages = useCallback(() => {
    const page = createPage(0, preferences, currentBackgroundImage ? { ...currentBackgroundImage } : null);
    commitPages(
      () => ({
        pages: [page],
        activePageId: page.id,
        selectedId: null,
        articleText: '',
        flowText: '',
        flowId: null,
        hasFlowLayout: false,
      }),
      { kind: 'info', message: '画布已清空' },
    );
    setArticleText('');
  }, [commitPages, currentBackgroundImage, preferences]);

  const clearFlowLayout = useCallback(() => {
    if (!flowId) {
      setArticleText('');
      setFlowText('');
      pushHistory(pages, activePageId, '', '', null, false);
      return;
    }

    commitPages(
      (current) => ({
        pages: current.map((page, index) => ({
          ...page,
          name: `第 ${index + 1} 页`,
          elements: page.elements.filter((element) => element.type !== 'text' || element.flowId !== flowId),
        })),
        selectedId: null,
        articleText: '',
        flowText: '',
        flowId: null,
        hasFlowLayout: false,
      }),
      { kind: 'info', message: '正文流已清空' },
    );
    setArticleText('');
  }, [activePageId, commitPages, flowId, pages, pushHistory]);

  const beginEditText = useCallback(
    (pageId: string, elementId: string) => {
      const page = pages.find((item) => item.id === pageId);
      const element = page?.elements.find((item) => item.id === elementId);
      if (element?.type !== 'text') {
        return;
      }

      setActivePageId(pageId);
      setSelectedId(elementId);

      if (element.flowId) {
        const stage = stageRefs.current.get(pageId);
        const containerRect = stage?.container().getBoundingClientRect();
        if (containerRect) {
          const sourceText = flowText || articleText;
          const startOffset = clamp(element.flowStartOffset ?? 0, 0, sourceText.length);
          const endOffset = clamp(element.flowEndOffset ?? startOffset + element.text.length, startOffset, sourceText.length);
          setTextDraft(element.text);
          setInlineEditor({
            pageId,
            elementId,
            flowId: element.flowId,
            startOffset,
            endOffset,
            fontFamily: element.fontFamily,
            fontSize: element.fontSize,
            fontWeight: element.fontWeight,
            fill: element.fill,
            align: element.align,
            lineHeight: element.lineHeight,
            letterSpacing: element.letterSpacing,
            padding: element.padding,
            left: containerRect.left + element.x * stageScale,
            top: containerRect.top + element.y * stageScale,
            width: element.width * stageScale,
            height: element.height * stageScale,
            selectionStart: 0,
            selectionEnd: 0,
          });
          window.setTimeout(() => {
            textareaRef.current?.focus();
            textareaRef.current?.setSelectionRange(0, 0);
          }, 20);
          return;
        }
      }

      setTextDraft(element.text);
      setEditingText({ pageId, elementId });
      window.setTimeout(() => textareaRef.current?.focus(), 20);
    },
    [articleText, flowText, pages, stageScale],
  );

  const commitTextDraft = useCallback(() => {
    if (!editingText) {
      return;
    }

    updateElement(editingText.pageId, editingText.elementId, { text: textDraft || ' ' } as Partial<CanvasElement>);
    setEditingText(null);
  }, [editingText, textDraft, updateElement]);

  const commitInlineEditor = useCallback(() => {
    if (!inlineEditor) {
      return;
    }

    pushHistory(pages, activePageId, articleText, flowText, flowId, hasFlowLayout);
    setInlineEditor(null);
  }, [activePageId, articleText, flowId, flowText, hasFlowLayout, inlineEditor, pages, pushHistory]);

  const updateInlineFlowText = useCallback(
    (nextText: string, absoluteCursor: number, editor: InlineEditorState) => {
      const nextFlowId = editor.flowId;
      const sourceBackground = currentBackgroundImage ? { ...currentBackgroundImage } : null;
      const result = reflowPages(nextText, pages, preferences, nextFlowId, sourceBackground);
      const target = findFlowElementByOffset(result.pages, nextFlowId, absoluteCursor);

      setFlowText(nextText);
      setArticleText(nextText);
      setPages(result.pages);

      if (!target) {
        return;
      }

      const targetStart = target.element.flowStartOffset ?? 0;
      const targetEnd = target.element.flowEndOffset ?? targetStart;
      const localCursor = clamp(absoluteCursor - targetStart, 0, Math.max(0, targetEnd - targetStart));
      const stage = stageRefs.current.get(target.page.id);
      const containerRect = stage?.container().getBoundingClientRect();

      setActivePageId(target.page.id);
      setSelectedId(target.element.id);
      setTextDraft(target.element.text);
      setInlineEditor((current) => {
        if (!current) {
          return current;
        }

        return {
          ...current,
          pageId: target.page.id,
          elementId: target.element.id,
          startOffset: targetStart,
          endOffset: targetEnd,
          left: containerRect ? containerRect.left + target.element.x * stageScale : current.left,
          top: containerRect ? containerRect.top + target.element.y * stageScale : current.top,
          width: target.element.width * stageScale,
          height: target.element.height * stageScale,
          selectionStart: localCursor,
          selectionEnd: localCursor,
        };
      });
      window.setTimeout(() => textareaRef.current?.setSelectionRange(localCursor, localCursor), 0);
    },
    [currentBackgroundImage, pages, preferences, stageScale],
  );

  const updateArticleText = useCallback(
    (nextText: string) => {
      if (hasFlowLayout) {
        applyFlowText(nextText);
        return;
      }

      setArticleText(nextText);
      pushHistory(pages, activePageId, nextText, flowText, flowId, hasFlowLayout);
    },
    [activePageId, applyFlowText, flowId, flowText, hasFlowLayout, pages, pushHistory],
  );

  const updateInlineDraft = useCallback(
    (nextDraft: string, selectionStart: number, selectionEnd: number) => {
      setTextDraft(nextDraft);
      if (!inlineEditor) {
        return;
      }

      const sourceText = flowText || articleText;
      const nextText = `${sourceText.slice(0, inlineEditor.startOffset)}${nextDraft}${sourceText.slice(inlineEditor.endOffset)}`;
      const absoluteCursor = inlineEditor.startOffset + selectionStart;
      updateInlineFlowText(nextText, absoluteCursor, inlineEditor);
    },
    [articleText, flowText, inlineEditor, updateInlineFlowText],
  );

  const createImageBlob = useCallback(async (pageId: string) => {
    const stage = stageRefs.current.get(pageId);
    if (!stage) {
      throw new Error('画布未准备好');
    }

    const transformer = transformerRefs.current.get(pageId);
    const wasVisible = transformer?.visible();
    transformer?.visible(false);
    transformer?.getLayer()?.batchDraw();

    const dataUrl = stage.toDataURL({
      mimeType: 'image/png',
      pixelRatio: EXPORT_PIXEL_RATIO,
      x: 0,
      y: 0,
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
    });

    transformer?.visible(wasVisible ?? true);
    transformer?.getLayer()?.batchDraw();

    return dataUrlToBlob(dataUrl);
  }, []);

  const downloadPageImage = useCallback(
    async (pageId = activePageId) => {
      setIsExporting(true);

      try {
        const blob = await createImageBlob(pageId);
        const pageIndex = getPageIndex(pages, pageId);
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = formatFileName(pageIndex);
        anchor.click();
        URL.revokeObjectURL(url);
        showToast('success', '当前页已下载');
      } catch {
        showToast('error', '下载失败');
      } finally {
        setIsExporting(false);
      }
    },
    [activePageId, createImageBlob, pages, showToast],
  );

  const downloadAllImages = useCallback(async () => {
    setIsExporting(true);

    try {
      for (const page of pages) {
        await downloadPageImage(page.id);
        await new Promise((resolve) => window.setTimeout(resolve, 120));
      }
      showToast('success', '已开始下载全部页面');
    } finally {
      setIsExporting(false);
    }
  }, [downloadPageImage, pages, showToast]);

  const copyImage = useCallback(async () => {
    setIsExporting(true);

    try {
      const blob = await createImageBlob(activePageId);

      if (!window.isSecureContext || !navigator.clipboard || typeof ClipboardItem === 'undefined') {
        throw new Error('clipboard-unavailable');
      }

      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('success', '当前页已复制到剪贴板');
    } catch {
      showToast('error', '当前浏览器不支持复制图片，请使用下载');
    } finally {
      setIsExporting(false);
    }
  }, [activePageId, createImageBlob, showToast]);

  const handleFilesPicked = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (event.target.files) {
        void addImagesFromFiles(event.target.files);
      }

      event.target.value = '';
    },
    [addImagesFromFiles],
  );

  const handleBackgroundPicked = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (file) {
        void uploadBackgroundFromFile(file);
      }

      event.target.value = '';
    },
    [uploadBackgroundFromFile],
  );

  const updateSelectedText = <K extends keyof TextElement>(key: K, value: TextElement[K]) => {
    if (!selectedElement || selectedElement.type !== 'text' || !activePage) {
      return;
    }

    if (selectedElement.flowId && isTextStylePreferenceKey(key) && flowId) {
      const nextPreferences = {
        ...preferences,
        textStyle: {
          ...preferences.textStyle,
          [key]: value,
        },
      };

      persistPreferences(() => nextPreferences);
      commitPages((current) => {
        const result = reflowPages(flowText, current, nextPreferences, flowId, currentBackgroundImage ? { ...currentBackgroundImage } : null);
        return {
          pages: result.pages,
          selectedId: null,
        };
      });
      return;
    }

    updateElement(activePage.id, selectedElement.id, { [key]: value } as Partial<CanvasElement>);

    if (isTextStylePreferenceKey(key)) {
      persistPreferences((current) => ({
        ...current,
        textStyle: {
          ...current.textStyle,
          [key]: value,
        },
      }));
    }
  };

  const updateSelectedImage = <K extends keyof ImageElement>(key: K, value: ImageElement[K]) => {
    if (!selectedElement || selectedElement.type !== 'image' || !activePage) {
      return;
    }

    updateElement(activePage.id, selectedElement.id, { [key]: value } as Partial<CanvasElement>);

    if (key === 'opacity') {
      persistPreferences((current) => ({
        ...current,
        imageStyle: {
          ...current.imageStyle,
          opacity: value as ImageElement['opacity'],
        },
      }));
    }
  };

  const updateGlobalTextStyle = <K extends keyof TextStylePreferences>(key: K, value: TextStylePreferences[K]) => {
    const nextPreferences = {
      ...preferences,
      textStyle: {
        ...preferences.textStyle,
        [key]: value,
      },
    };

    persistPreferences((current) => ({
      ...current,
      textStyle: {
        ...current.textStyle,
        [key]: value,
      },
    }));

    if (hasFlowLayout && flowId) {
      commitPages((current) => {
        const result = reflowPages(flowText, current, nextPreferences, flowId, currentBackgroundImage ? { ...currentBackgroundImage } : null);
        return {
          pages: result.pages,
          selectedId: null,
        };
      });
      return;
    }

    if (selectedElement?.type === 'text') {
      updateSelectedText(key as keyof TextElement, value as TextElement[keyof TextElement]);
    }
  };

  useEffect(() => {
    const urls = Array.from(new Set(fontOptions.map((font) => font.url)));

    urls.forEach((url) => {
      if (document.querySelector(`link[href="${url}"]`)) {
        return;
      }

      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = url;
      document.head.appendChild(link);
    });

    document.fonts.ready
      .then(() => {
        setFontStatus('字体已就绪');
        stageRefs.current.forEach((stage) => stage.batchDraw());
      })
      .catch(() => {
        setFontStatus('字体加载失败，已使用系统字体');
      });
  }, []);

  useEffect(() => {
    fetch(TEMPLATE_MANIFEST_URL, { cache: 'no-cache' })
      .then((response) => (response.ok ? response.json() : []))
      .then((data: unknown) => {
        if (!Array.isArray(data)) {
          setTemplates([]);
          setTemplateStatus('暂无模板');
          return;
        }

        const nextTemplates = data
          .filter((item): item is TemplateItem => isRecord(item) && typeof item.id === 'string' && typeof item.name === 'string' && typeof item.src === 'string')
          .slice(0, 60);
        setTemplates(nextTemplates);
        setTemplateStatus(nextTemplates.length ? `已加载 ${nextTemplates.length} 个模板` : '暂无模板');
      })
      .catch(() => {
        setTemplates([]);
        setTemplateStatus('暂无模板');
      });
  }, []);

  useEffect(() => {
    if (!preferences.backgroundTemplateId || !templates.length || pages.some((page) => page.backgroundImage?.templateId === preferences.backgroundTemplateId)) {
      return;
    }

    if (restoredFromWorkspaceRef.current && pages.some((page) => page.backgroundImage)) {
      return;
    }

    const template = templates.find((item) => item.id === preferences.backgroundTemplateId);
    if (!template) {
      return;
    }

    const backgroundImage: BackgroundImage = {
      src: template.src,
      fit: preferences.backgroundFit,
      templateId: template.id,
      name: template.name,
    };

    setPages((current) => {
      const nextPages = current.map((page) => ({
        ...page,
        backgroundColor: preferences.backgroundColor,
        backgroundImage: { ...backgroundImage },
      }));
      const snapshot = {
        pages: clonePages(nextPages),
        activePageId,
        articleText,
        flowText,
        flowId,
        hasFlowLayout,
      };
      historyRef.current = [snapshot];
      historyIndexRef.current = 0;
      setHistory([snapshot]);
      setHistoryIndex(0);
      return nextPages;
    });
  }, [activePageId, articleText, flowId, flowText, hasFlowLayout, pages, preferences.backgroundColor, preferences.backgroundFit, preferences.backgroundTemplateId, templates]);

  useEffect(() => {
    const updateScale = () => {
      const pagesArea = pagesAreaRef.current;
      if (!pagesArea) {
        return;
      }

      const rect = pagesArea.getBoundingClientRect();
      const availableHeight = Math.max(520, rect.height - 118);
      const nextScale = Math.min(availableHeight / CANVAS_HEIGHT, 0.42);
      setStageScale(nextScale);
    };

    updateScale();
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, []);

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (editingText) {
        return;
      }

      const imageItems = Array.from(event.clipboardData?.items ?? []).filter((item) => item.type.startsWith('image/'));

      if (imageItems.length) {
        event.preventDefault();
        const files = imageItems.map((item) => item.getAsFile()).filter((file): file is File => Boolean(file));
        void addImagesFromFiles(files);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [addImagesFromFiles, editingText]);

  useEffect(() => {
    return () => {
      if (pendingReflowTimerRef.current) {
        window.clearTimeout(pendingReflowTimerRef.current);
      }
      if (workspaceSaveTimerRef.current) {
        window.clearTimeout(workspaceSaveTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isFormInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT';

      if (editingText || isFormInput) {
        if (event.key === 'Escape') {
          setEditingText(null);
        }
        return;
      }

      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId) {
        event.preventDefault();
        deleteSelected();
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          redo();
        } else {
          undo();
        }
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        redo();
      }

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && selectedElement) {
        event.preventDefault();
        duplicateSelected();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deleteSelected, duplicateSelected, editingText, redo, selectedElement, selectedId, undo]);

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setIsDraggingFile(false);
      if (event.dataTransfer.files.length) {
        void addImagesFromFiles(event.dataTransfer.files);
      }
    },
    [addImagesFromFiles],
  );

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">RED</div>
          <div>
            <h1>小红书多页编辑器</h1>
            <span>
              {fontStatus} · {templateStatus} · {pages.length}/{MAX_PAGES} 页
            </span>
          </div>
        </div>

        <div className="topbar-controls">
          <div className="toolbar-group">
            <button className="icon-button" type="button" onClick={undo} disabled={!canUndo} title="撤销 Ctrl+Z">
              <RotateCcw size={18} />
            </button>
            <button className="icon-button" type="button" onClick={redo} disabled={!canRedo} title="重做 Ctrl+Y">
              <RotateCw size={18} />
            </button>
          </div>

          <div className="toolbar-group color-toolbar">
            <label className="toolbar-field compact-field">
              <span>背景</span>
              <input
                className="toolbar-color"
                type="color"
                value={preferences.backgroundColor}
                onChange={(event) => updateAllBackgroundColor(event.target.value)}
              />
            </label>
            <select
              className="toolbar-select"
              value={preferences.backgroundTemplateId}
              onChange={(event) => {
                const template = templates.find((item) => item.id === event.target.value);
                if (!template) {
                  updateAllBackgroundImage(null, { persistTemplateId: '' });
                  return;
                }
                updateAllBackgroundImage(
                  { src: template.src, fit: preferences.backgroundFit, templateId: template.id, name: template.name },
                  { persistTemplateId: template.id, message: '模板已应用' },
                );
              }}
              title="背景模板"
            >
              <option value="">无模板</option>
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                </option>
              ))}
            </select>
            <select
              className="toolbar-select fit-select"
              value={preferences.backgroundFit}
              onChange={(event) => updateBackgroundFit(event.target.value as BackgroundFit)}
              title="背景填充方式"
            >
              <option value="cover">铺满裁切</option>
              <option value="contain">完整显示</option>
              <option value="stretch">拉伸填满</option>
              <option value="repeat">平铺</option>
            </select>
            <button className="icon-button" type="button" title="上传背景图" onClick={() => backgroundInputRef.current?.click()}>
              <Palette size={18} />
            </button>
          </div>

          <div className="toolbar-group text-toolbar">
            <select
              className="toolbar-select font-select"
              value={preferences.textStyle.fontFamily}
              onChange={(event) => updateGlobalTextStyle('fontFamily', event.target.value)}
              title="字体"
            >
              {fontOptions.map((font) => (
                <option key={font.label} value={font.value}>
                  {font.label}
                </option>
              ))}
            </select>
            <input
              className="toolbar-number"
              type="number"
              min={18}
              max={220}
              value={Math.round(preferences.textStyle.fontSize)}
              onChange={(event) => updateGlobalTextStyle('fontSize', clamp(Number(event.target.value), 18, 220))}
              title="字号"
            />
            <input
              className="toolbar-color"
              type="color"
              value={preferences.textStyle.fill}
              onChange={(event) => updateGlobalTextStyle('fill', event.target.value)}
              title="文字颜色"
            />
            <select
              className="toolbar-select weight-select"
              value={preferences.textStyle.fontWeight}
              onChange={(event) => updateGlobalTextStyle('fontWeight', event.target.value as TextElement['fontWeight'])}
              title="字重"
            >
              <option value="400">常规</option>
              <option value="600">半粗</option>
              <option value="700">加粗</option>
              <option value="800">特粗</option>
            </select>
            <div className="segmented toolbar-segmented" title="对齐">
              <button
                type="button"
                className={preferences.textStyle.align === 'left' ? 'active' : ''}
                onClick={() => updateGlobalTextStyle('align', 'left')}
              >
                <AlignLeft size={17} />
              </button>
              <button
                type="button"
                className={preferences.textStyle.align === 'center' ? 'active' : ''}
                onClick={() => updateGlobalTextStyle('align', 'center')}
              >
                <AlignCenter size={17} />
              </button>
              <button
                type="button"
                className={preferences.textStyle.align === 'right' ? 'active' : ''}
                onClick={() => updateGlobalTextStyle('align', 'right')}
              >
                <AlignRight size={17} />
              </button>
            </div>
          </div>

          <div className="toolbar-group export-toolbar">
            <button className="text-button quiet" type="button" onClick={clearAllPages}>
              清空全部
            </button>
            <button className="text-button" type="button" onClick={copyImage} disabled={isExporting}>
              <Clipboard size={18} />
              复制当前页
            </button>
            <button className="text-button" type="button" onClick={() => void downloadPageImage()} disabled={isExporting}>
              <Download size={18} />
              下载当前页
            </button>
            <button className="text-button primary" type="button" onClick={() => void downloadAllImages()} disabled={isExporting}>
              <FileDown size={18} />
              下载全部
            </button>
          </div>
        </div>
      </header>

      <main
        className={`editor multi-editor ${isDraggingFile ? 'is-dragging-file' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDraggingFile(true);
        }}
        onDragLeave={(event) => {
          if (event.currentTarget === event.target) {
            setIsDraggingFile(false);
          }
        }}
        onDrop={handleDrop}
      >
        <aside className="article-panel">
          <div className="panel-heading">
            <div>
              <h2>文案输入</h2>
              <span>{displayText.trim().length} 字 · 预计 {estimatedPages} 页</span>
            </div>
            <Type size={20} />
          </div>

          <textarea
            className="article-textarea"
            value={displayText}
            placeholder="把小红书正文粘贴到这里。空行会优先作为自然段，点击一键排版后会自动拆成多页。"
            onChange={(event) => {
              updateArticleText(event.target.value);
            }}
          />

          <div className="article-actions">
            <button className="text-button primary" type="button" disabled={!displayText.trim()} onClick={runAutoLayout}>
              {hasFlowLayout ? '重排正文流' : '一键排版'}
            </button>
            <button
              className="text-button quiet"
              type="button"
              onClick={() => {
                if (hasFlowLayout) {
                  clearFlowLayout();
                } else {
                  setArticleText('');
                  pushHistory(pages, activePageId, '', flowText, flowId, hasFlowLayout);
                }
              }}
            >
              清空文案
            </button>
          </div>

          <div className="article-meta">
            <span>最多 {MAX_PAGES} 页</span>
            <span>默认字号 {preferences.textStyle.fontSize}</span>
            <span>{hasFlowLayout ? '修改文案会自动联动重排' : '一键排版后启用正文流'}</span>
          </div>

          <div className="insert-tools">
            <button
              className={`tool-tile ${toolMode === 'select' ? 'active' : ''}`}
              type="button"
              onClick={() => setToolMode('select')}
            >
              <MousePointer2 size={18} />
              选择
            </button>
            <button
              className={`tool-tile ${toolMode === 'text' ? 'active' : ''}`}
              type="button"
              onClick={() => {
                setToolMode('text');
                addText();
              }}
            >
              <Type size={18} />
              插入文本
            </button>
            <button
              className={`tool-tile ${toolMode === 'image' ? 'active' : ''}`}
              type="button"
              onClick={() => {
                setToolMode('image');
                fileInputRef.current?.click();
              }}
            >
              <ImagePlus size={18} />
              上传图片
            </button>
          </div>

          <div className="element-panel">
            <div className="panel-heading compact-heading">
              <div>
                <h2>{selectedElement ? (selectedElement.type === 'text' ? '文本元素' : '图片元素') : '元素属性'}</h2>
                <span>
                  {selectedElement
                    ? selectedElement.type === 'text' && selectedElement.flowId
                      ? '正文流文本，会联动后续页面'
                      : `当前第 ${activePageIndex + 1} 页`
                    : '选中画布元素后编辑'}
                </span>
              </div>
              <Layers size={18} />
            </div>

            {selectedElement?.type === 'text' && (
              <>
                {selectedElement.flowId ? (
                  <div className="flow-notice">这是正文流的一页，双击画布文字可原地编辑整篇正文，或直接修改左侧文案。</div>
                ) : (
                  <>
                    <label className="field-label" htmlFor="text-content">
                      文案
                    </label>
                    <textarea
                      id="text-content"
                      value={selectedElement.text}
                      rows={4}
                      onChange={(event) => updateSelectedText('text', event.target.value)}
                    />
                  </>
                )}
                <div className="control-grid">
                  <label>
                    <span>行高</span>
                    <input
                      type="number"
                      min={0.8}
                      max={2.4}
                      step={0.05}
                      value={selectedElement.lineHeight}
                      onChange={(event) => updateSelectedText('lineHeight', clamp(Number(event.target.value), 0.8, 2.4))}
                    />
                  </label>
                  <label>
                    <span>字距</span>
                    <input
                      type="number"
                      min={-6}
                      max={24}
                      value={selectedElement.letterSpacing}
                      onChange={(event) => updateSelectedText('letterSpacing', clamp(Number(event.target.value), -6, 24))}
                    />
                  </label>
                </div>
                <div className="panel-section">
                  <label className="field-label">文本背景</label>
                  <div className="inline-controls">
                    <button className="text-button quiet compact" type="button" onClick={() => updateSelectedText('backgroundColor', 'transparent')}>
                      透明
                    </button>
                    <input
                      className="color-input"
                      type="color"
                      value={selectedElement.backgroundColor === 'transparent' ? '#ffffff' : selectedElement.backgroundColor}
                      onChange={(event) => updateSelectedText('backgroundColor', event.target.value)}
                    />
                  </div>
                </div>
              </>
            )}

            {selectedElement && (
              <>
                <div className="panel-section">
                  <label className="field-label">透明度</label>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={selectedElement.opacity}
                    onChange={(event) => {
                      if (selectedElement.type === 'image') {
                        updateSelectedImage('opacity', Number(event.target.value));
                      } else {
                        updateSelectedText('opacity', Number(event.target.value));
                      }
                    }}
                  />
                </div>
                <div className="element-actions">
                  <button className="icon-button" type="button" title="上移一层" onClick={() => moveLayer('up')}>
                    <ArrowUp size={18} />
                  </button>
                  <button className="icon-button" type="button" title="下移一层" onClick={() => moveLayer('down')}>
                    <ArrowDown size={18} />
                  </button>
                  <button className="text-button quiet" type="button" onClick={duplicateSelected}>
                    复制元素
                  </button>
                  <button className="text-button danger" type="button" onClick={deleteSelected}>
                    <Trash2 size={17} />
                    删除
                  </button>
                </div>
              </>
            )}
          </div>
        </aside>

        <section className="pages-workspace" ref={pagesAreaRef}>
          <div className="pages-strip">
            {pages.map((page, pageIndex) => (
              <PageCanvas
                key={page.id}
                page={page}
                pageIndex={pageIndex}
                totalPages={pages.length}
                isActive={page.id === activePageId}
                selectedId={page.id === activePageId ? selectedId : null}
                scale={stageScale}
                canDelete={pages.length > 1}
                setStageRef={setStageRef}
                setTransformerRef={setTransformerRef}
                onSelectPage={(pageId) => {
                  setActivePageId(pageId);
                  if (pageId !== activePageId) {
                    setSelectedId(null);
                  }
                }}
                onSelectElement={(pageId, elementId) => {
                  setActivePageId(pageId);
                  setSelectedId(elementId || null);
                }}
                onChangeElement={updateElement}
                onBeginEditText={beginEditText}
                onDeletePage={deletePage}
                onDuplicatePage={duplicatePage}
              />
            ))}

            <button className="add-page-card" type="button" disabled={pages.length >= MAX_PAGES} onClick={addPage}>
              <Plus size={28} />
              <span>{pages.length >= MAX_PAGES ? '已达 18 页上限' : '新增页面'}</span>
            </button>
          </div>

          <div className="drop-hint">
            <Upload size={18} />
            拖拽图片到当前页，或使用 Ctrl+V 粘贴截图
          </div>
        </section>
      </main>

      <input ref={fileInputRef} type="file" accept="image/*" multiple hidden onChange={handleFilesPicked} />
      <input ref={backgroundInputRef} type="file" accept="image/*" hidden onChange={handleBackgroundPicked} />

      {editingText && (
        <div className="text-edit-modal" role="dialog" aria-modal="true">
          <div className="text-edit-card">
            <h2>编辑文案</h2>
            <textarea ref={textareaRef} value={textDraft} rows={7} onChange={(event) => setTextDraft(event.target.value)} />
            <div className="modal-actions">
              <button className="text-button quiet" type="button" onClick={() => setEditingText(null)}>
                取消
              </button>
              <button className="text-button primary" type="button" onClick={commitTextDraft}>
                完成
              </button>
            </div>
          </div>
        </div>
      )}

      {inlineEditor && (
        <textarea
          ref={textareaRef}
          className="inline-flow-editor"
          value={textDraft}
          style={{
            left: inlineEditor.left,
            top: inlineEditor.top,
            width: inlineEditor.width,
            height: inlineEditor.height,
            padding: inlineEditor.padding * stageScale,
            fontFamily: inlineEditor.fontFamily,
            fontSize: inlineEditor.fontSize * stageScale,
            fontWeight: inlineEditor.fontWeight,
            color: inlineEditor.fill,
            textAlign: inlineEditor.align,
            lineHeight: inlineEditor.lineHeight,
            letterSpacing: inlineEditor.letterSpacing * stageScale,
          }}
          onChange={(event) => updateInlineDraft(event.target.value, event.target.selectionStart, event.target.selectionEnd)}
          onBlur={commitInlineEditor}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              setInlineEditor(null);
              return;
            }

            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              commitInlineEditor();
              return;
            }

            if (!inlineEditor) {
              return;
            }

            const sourceText = flowText || articleText;
            const selectionStart = event.currentTarget.selectionStart;
            const selectionEnd = event.currentTarget.selectionEnd;

            if (event.key === 'Backspace' && selectionStart === 0 && selectionEnd === 0 && inlineEditor.startOffset > 0) {
              event.preventDefault();
              const deleteStart = inlineEditor.startOffset - 1;
              const nextText = `${sourceText.slice(0, deleteStart)}${sourceText.slice(inlineEditor.startOffset)}`;
              updateInlineFlowText(nextText, deleteStart, inlineEditor);
              return;
            }

            if (
              event.key === 'Delete' &&
              selectionStart === textDraft.length &&
              selectionEnd === textDraft.length &&
              inlineEditor.endOffset < sourceText.length
            ) {
              event.preventDefault();
              const nextText = `${sourceText.slice(0, inlineEditor.endOffset)}${sourceText.slice(inlineEditor.endOffset + 1)}`;
              updateInlineFlowText(nextText, inlineEditor.endOffset, inlineEditor);
            }
          }}
        />
      )}

      <div className="toast-stack">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast ${toast.kind}`}>
            {toast.message}
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;
