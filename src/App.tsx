import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Clipboard,
  Download,
  ImagePlus,
  Layers,
  MousePointer2,
  Palette,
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
const PREFERENCES_STORAGE_KEY = 'redbook-editor-preferences-v1';

type ToolMode = 'select' | 'text' | 'image';
type ToastKind = 'success' | 'error' | 'info';
type TextAlign = 'left' | 'center' | 'right';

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
};

type ImageElement = BaseElement & {
  type: 'image';
  src: string;
};

type CanvasElement = TextElement | ImageElement;

type Snapshot = {
  elements: CanvasElement[];
  backgroundColor: string;
};

type Toast = {
  id: number;
  kind: ToastKind;
  message: string;
};

type TextStylePreferences = Pick<
  TextElement,
  'fontFamily' | 'fontSize' | 'fontWeight' | 'fill' | 'align' | 'lineHeight' | 'letterSpacing' | 'backgroundColor' | 'padding' | 'opacity'
>;

type ImageStylePreferences = Pick<ImageElement, 'opacity'>;

type EditorPreferences = {
  backgroundColor: string;
  textStyle: TextStylePreferences;
  imageStyle: ImageStylePreferences;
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

const defaultTextStyle: TextStylePreferences = {
  fontFamily: fontOptions[1]?.value ?? fontOptions[0].value,
  fontSize: 76,
  fontWeight: '400',
  fill: '#111827',
  align: 'left',
  lineHeight: 1.16,
  letterSpacing: 0,
  backgroundColor: 'transparent',
  padding: 18,
  opacity: 1,
};

const defaultPreferences: EditorPreferences = {
  backgroundColor: '#ffffff',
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

const makeId = () => {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const readString = (value: unknown, fallback: string) => (typeof value === 'string' && value.length ? value : fallback);

const readNumber = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback;

const readFontWeight = (value: unknown, fallback: TextElement['fontWeight']) =>
  fontWeights.includes(value as TextElement['fontWeight']) ? (value as TextElement['fontWeight']) : fallback;

const readTextAlign = (value: unknown, fallback: TextAlign) => (textAligns.includes(value as TextAlign) ? (value as TextAlign) : fallback);

const normalizePreferences = (input: unknown): EditorPreferences => {
  if (!isRecord(input)) {
    return defaultPreferences;
  }

  const textStyleInput = isRecord(input.textStyle) ? input.textStyle : {};
  const imageStyleInput = isRecord(input.imageStyle) ? input.imageStyle : {};

  return {
    backgroundColor: readString(input.backgroundColor, defaultPreferences.backgroundColor),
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
    return normalizePreferences(window.localStorage.getItem(PREFERENCES_STORAGE_KEY) ? JSON.parse(window.localStorage.getItem(PREFERENCES_STORAGE_KEY)!) : null);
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

const formatFileName = () => {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(
    date.getMinutes(),
  )}`;

  return `redbook-image-${stamp}.png`;
};

function useImage(src: string) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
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

type ElementNodeProps = {
  element: CanvasElement;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onChange: (id: string, patch: Partial<CanvasElement>) => void;
  onBeginEditText: (id: string) => void;
};

function ElementNode({ element, isSelected, onSelect, onChange, onBeginEditText }: ElementNodeProps) {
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
        verticalAlign="middle"
        wrap="word"
        fillAfterStrokeEnabled
        onDblClick={() => onBeginEditText(element.id)}
        onDblTap={() => onBeginEditText(element.id)}
      />
    </Group>
  );
}

function App() {
  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [preferences, setPreferences] = useState<EditorPreferences>(() => readPreferences());
  const [elements, setElements] = useState<CanvasElement[]>([]);
  const [backgroundColor, setBackgroundColor] = useState(() => preferences.backgroundColor);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toolMode, setToolMode] = useState<ToolMode>('select');
  const [history, setHistory] = useState<Snapshot[]>(() => [{ elements: [], backgroundColor: preferences.backgroundColor }]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [stageScale, setStageScale] = useState(0.45);
  const [fontStatus, setFontStatus] = useState('字体加载中');
  const historyRef = useRef<Snapshot[]>([{ elements: [], backgroundColor: preferences.backgroundColor }]);
  const historyIndexRef = useRef(0);

  const selectedElement = useMemo(
    () => elements.find((element) => element.id === selectedId) ?? null,
    [elements, selectedId],
  );

  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;

  const showToast = useCallback((kind: ToastKind, message: string) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, kind, message }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 2800);
  }, []);

  const persistPreferences = useCallback((producer: (current: EditorPreferences) => EditorPreferences) => {
    setPreferences((current) => {
      const next = producer(current);
      writePreferences(next);
      return next;
    });
  }, []);

  const pushHistory = useCallback((nextElements: CanvasElement[], nextBackgroundColor: string) => {
    const base = historyRef.current.slice(0, historyIndexRef.current + 1);
    let next = [...base, { elements: cloneElements(nextElements), backgroundColor: nextBackgroundColor }];

    if (next.length > HISTORY_LIMIT) {
      next = next.slice(next.length - HISTORY_LIMIT);
    }

    const nextIndex = next.length - 1;
    historyRef.current = next;
    historyIndexRef.current = nextIndex;
    setHistory(next);
    setHistoryIndex(nextIndex);
  }, []);

  const commitElements = useCallback(
    (producer: (current: CanvasElement[]) => CanvasElement[], options?: { selectId?: string | null; message?: string }) => {
      setElements((current) => {
        const next = producer(cloneElements(current));
        pushHistory(next, backgroundColor);
        return next;
      });

      if (options?.selectId !== undefined) {
        setSelectedId(options.selectId);
      }

      if (options?.message) {
        showToast('success', options.message);
      }
    },
    [backgroundColor, pushHistory, showToast],
  );

  const updateBackground = useCallback(
    (color: string) => {
      setBackgroundColor(color);
      persistPreferences((current) => ({ ...current, backgroundColor: color }));
      pushHistory(elements, color);
    },
    [elements, persistPreferences, pushHistory],
  );

  const updateElement = useCallback(
    (id: string, patch: Partial<CanvasElement>) => {
      commitElements((current) =>
        current.map((element) => (element.id === id ? ({ ...element, ...patch } as CanvasElement) : element)),
      );
    },
    [commitElements],
  );

  const addText = useCallback(() => {
    const id = makeId();
    const textElement: TextElement = {
      id,
      type: 'text',
      x: 190,
      y: 250,
      width: 700,
      height: 220,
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

    commitElements(
      (current) => {
        const nextZ = current.length ? Math.max(...current.map((element) => element.zIndex)) + 1 : 1;
        return [...current, { ...textElement, zIndex: nextZ }];
      },
      { selectId: id, message: '文本已插入' },
    );
  }, [commitElements, preferences.textStyle]);

  const addImageFromFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) {
        showToast('error', '请选择图片文件');
        return;
      }

      try {
        const src = await fileToDataUrl(file);
        const probe = new window.Image();
        probe.onload = () => {
          const maxWidth = CANVAS_WIDTH * 0.68;
          const maxHeight = CANVAS_HEIGHT * 0.62;
          const ratio = Math.min(maxWidth / probe.width, maxHeight / probe.height, 1);
          const width = probe.width * ratio;
          const height = probe.height * ratio;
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

          commitElements(
            (current) => {
              const nextZ = current.length ? Math.max(...current.map((element) => element.zIndex)) + 1 : 1;
              return [...current, { ...imageElement, zIndex: nextZ }];
            },
            { selectId: id, message: '图片已插入' },
          );
        };
        probe.onerror = () => showToast('error', '图片读取失败');
        probe.src = src;
      } catch {
        showToast('error', '图片上传失败');
      }
    },
    [commitElements, preferences.imageStyle.opacity, showToast],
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

  const deleteSelected = useCallback(() => {
    if (!selectedId) {
      return;
    }

    commitElements((current) => current.filter((element) => element.id !== selectedId), {
      selectId: null,
      message: '已删除',
    });
  }, [commitElements, selectedId]);

  const duplicateSelected = useCallback(() => {
    if (!selectedElement) {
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

    commitElements(
      (current) => {
        const nextZ = current.length ? Math.max(...current.map((element) => element.zIndex)) + 1 : 1;
        return [...current, { ...duplicate, zIndex: nextZ }];
      },
      { selectId: id, message: '已复制元素' },
    );
  }, [commitElements, selectedElement]);

  const moveLayer = useCallback(
    (direction: 'up' | 'down') => {
      if (!selectedId) {
        return;
      }

      const ordered = sortByLayer(elements);
      const index = ordered.findIndex((element) => element.id === selectedId);
      const targetIndex = direction === 'up' ? index + 1 : index - 1;

      if (index < 0 || targetIndex < 0 || targetIndex >= ordered.length) {
        return;
      }

      const currentZ = ordered[index].zIndex;
      ordered[index].zIndex = ordered[targetIndex].zIndex;
      ordered[targetIndex].zIndex = currentZ;

      const byId = new Map(ordered.map((element) => [element.id, element]));
      commitElements((current) => current.map((element) => byId.get(element.id) ?? element));
    },
    [commitElements, elements, selectedId],
  );

  const undo = useCallback(() => {
    if (!canUndo) {
      return;
    }

    const nextIndex = historyIndex - 1;
    const snapshot = history[nextIndex];
    historyIndexRef.current = nextIndex;
    setHistoryIndex(nextIndex);
    setElements(cloneElements(snapshot.elements));
    setBackgroundColor(snapshot.backgroundColor);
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
    setElements(cloneElements(snapshot.elements));
    setBackgroundColor(snapshot.backgroundColor);
    setSelectedId(null);
  }, [canRedo, history, historyIndex]);

  const clearCanvas = useCallback(() => {
    setSelectedId(null);
    setElements([]);
    setBackgroundColor(preferences.backgroundColor);
    pushHistory([], preferences.backgroundColor);
    showToast('info', '画布已清空');
  }, [preferences.backgroundColor, pushHistory, showToast]);

  const beginEditText = useCallback(
    (id: string) => {
      const element = elements.find((item) => item.id === id);
      if (element?.type !== 'text') {
        return;
      }

      setSelectedId(id);
      setTextDraft(element.text);
      setEditingTextId(id);
      window.setTimeout(() => textareaRef.current?.focus(), 20);
    },
    [elements],
  );

  const commitTextDraft = useCallback(() => {
    if (!editingTextId) {
      return;
    }

    updateElement(editingTextId, { text: textDraft || ' ' } as Partial<CanvasElement>);
    setEditingTextId(null);
  }, [editingTextId, textDraft, updateElement]);

  const createImageBlob = useCallback(async () => {
    if (!stageRef.current) {
      throw new Error('画布未准备好');
    }

    const transformer = transformerRef.current;
    const wasVisible = transformer?.visible();
    transformer?.visible(false);
    transformer?.getLayer()?.batchDraw();

    const dataUrl = stageRef.current.toDataURL({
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

  const downloadImage = useCallback(async () => {
    setIsExporting(true);

    try {
      const blob = await createImageBlob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = formatFileName();
      anchor.click();
      URL.revokeObjectURL(url);
      showToast('success', '图片已下载');
    } catch {
      showToast('error', '下载失败');
    } finally {
      setIsExporting(false);
    }
  }, [createImageBlob, showToast]);

  const copyImage = useCallback(async () => {
    setIsExporting(true);

    try {
      const blob = await createImageBlob();

      if (!window.isSecureContext || !navigator.clipboard || typeof ClipboardItem === 'undefined') {
        throw new Error('clipboard-unavailable');
      }

      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('success', '图片已复制到剪贴板');
    } catch {
      showToast('error', '当前浏览器不支持复制图片，请使用下载');
    } finally {
      setIsExporting(false);
    }
  }, [createImageBlob, showToast]);

  const handleFilesPicked = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      if (event.target.files) {
        void addImagesFromFiles(event.target.files);
      }

      event.target.value = '';
    },
    [addImagesFromFiles],
  );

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
        stageRef.current?.batchDraw();
      })
      .catch(() => {
        setFontStatus('字体加载失败，已使用系统字体');
      });
  }, []);

  useEffect(() => {
    const updateScale = () => {
      const workspace = workspaceRef.current;
      if (!workspace) {
        return;
      }

      const rect = workspace.getBoundingClientRect();
      const availableWidth = Math.max(320, rect.width - 96);
      const availableHeight = Math.max(420, rect.height - 96);
      const nextScale = Math.min(availableWidth / CANVAS_WIDTH, availableHeight / CANVAS_HEIGHT, 0.68);
      setStageScale(nextScale);
    };

    updateScale();
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    const transformer = transformerRef.current;

    if (!stage || !transformer) {
      return;
    }

    if (!selectedId) {
      transformer.nodes([]);
      transformer.getLayer()?.batchDraw();
      return;
    }

    const selectedNode = stage.findOne(`#${selectedId}`);

    if (selectedNode) {
      transformer.nodes([selectedNode]);
      transformer.getLayer()?.batchDraw();
    }
  }, [selectedId, elements]);

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (editingTextId) {
        return;
      }

      const imageItems = Array.from(event.clipboardData?.items ?? []).filter((item) => item.type.startsWith('image/'));

      if (imageItems.length) {
        event.preventDefault();
        const files = imageItems.map((item) => item.getAsFile()).filter((file): file is File => Boolean(file));
        void addImagesFromFiles(files);
        return;
      }

      if (selectedElement && event.clipboardData?.getData('text/plain')) {
        return;
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [addImagesFromFiles, editingTextId, selectedElement]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isFormInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT';

      if (editingTextId || isFormInput) {
        if (event.key === 'Escape') {
          setEditingTextId(null);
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
  }, [deleteSelected, duplicateSelected, editingTextId, redo, selectedElement, selectedId, undo]);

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

  const updateSelectedText = <K extends keyof TextElement>(key: K, value: TextElement[K]) => {
    if (!selectedElement || selectedElement.type !== 'text') {
      return;
    }

    updateElement(selectedElement.id, { [key]: value } as Partial<CanvasElement>);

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
    if (!selectedElement || selectedElement.type !== 'image') {
      return;
    }

    updateElement(selectedElement.id, { [key]: value } as Partial<CanvasElement>);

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

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">RED</div>
          <div>
            <h1>小红书内容编辑器</h1>
            <span>{fontStatus} · 1080 x 1440</span>
          </div>
        </div>

        <div className="topbar-actions">
          <button className="icon-button" type="button" onClick={undo} disabled={!canUndo} title="撤销 Ctrl+Z">
            <RotateCcw size={18} />
          </button>
          <button className="icon-button" type="button" onClick={redo} disabled={!canRedo} title="重做 Ctrl+Y">
            <RotateCw size={18} />
          </button>
          <button className="text-button quiet" type="button" onClick={clearCanvas}>
            清空画布
          </button>
          <button className="text-button" type="button" onClick={copyImage} disabled={isExporting}>
            <Clipboard size={18} />
            复制图片
          </button>
          <button className="text-button primary" type="button" onClick={downloadImage} disabled={isExporting}>
            <Download size={18} />
            下载 PNG
          </button>
        </div>
      </header>

      <main
        className={`editor ${isDraggingFile ? 'is-dragging-file' : ''}`}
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
        <aside className="tool-rail" aria-label="插入工具">
          <button
            className={`rail-button ${toolMode === 'select' ? 'active' : ''}`}
            type="button"
            title="选择"
            onClick={() => setToolMode('select')}
          >
            <MousePointer2 size={19} />
          </button>
          <button
            className={`rail-button ${toolMode === 'text' ? 'active' : ''}`}
            type="button"
            title="插入文本"
            onClick={() => {
              setToolMode('text');
              addText();
            }}
          >
            <Type size={20} />
          </button>
          <button
            className={`rail-button ${toolMode === 'image' ? 'active' : ''}`}
            type="button"
            title="上传图片"
            onClick={() => {
              setToolMode('image');
              fileInputRef.current?.click();
            }}
          >
            <ImagePlus size={20} />
          </button>
          <div className="rail-divider" />
          <button className="rail-button" type="button" title="上移一层" disabled={!selectedId} onClick={() => moveLayer('up')}>
            <ArrowUp size={19} />
          </button>
          <button className="rail-button" type="button" title="下移一层" disabled={!selectedId} onClick={() => moveLayer('down')}>
            <ArrowDown size={19} />
          </button>
          <button className="rail-button danger" type="button" title="删除" disabled={!selectedId} onClick={deleteSelected}>
            <Trash2 size={19} />
          </button>
        </aside>

        <section className="workspace" ref={workspaceRef}>
          <div className="stage-wrap" style={{ width: CANVAS_WIDTH * stageScale, height: CANVAS_HEIGHT * stageScale }}>
            <Stage
              ref={stageRef}
              width={CANVAS_WIDTH}
              height={CANVAS_HEIGHT}
              style={{
                transform: `scale(${stageScale})`,
                transformOrigin: 'top left',
              }}
              onMouseDown={(event) => {
                if (event.target === event.target.getStage()) {
                  setSelectedId(null);
                }
              }}
              onTouchStart={(event) => {
                if (event.target === event.target.getStage()) {
                  setSelectedId(null);
                }
              }}
            >
              <Layer>
                <Rect
                  width={CANVAS_WIDTH}
                  height={CANVAS_HEIGHT}
                  fill={backgroundColor}
                  onMouseDown={() => setSelectedId(null)}
                  onTouchStart={() => setSelectedId(null)}
                />
                {sortByLayer(elements).map((element) => (
                  <ElementNode
                    key={element.id}
                    element={element}
                    isSelected={selectedId === element.id}
                    onSelect={setSelectedId}
                    onChange={updateElement}
                    onBeginEditText={beginEditText}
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

          <div className="drop-hint">
            <Upload size={18} />
            拖拽图片到画布，或使用 Ctrl+V 粘贴截图
          </div>
        </section>

        <aside className="properties-panel">
          <div className="panel-heading">
            <div>
              <h2>{selectedElement ? (selectedElement.type === 'text' ? '文本属性' : '图片属性') : '画布设置'}</h2>
              <span>{selectedElement ? '选中元素后可自由调整' : '设置导出底色'}</span>
            </div>
            <Layers size={20} />
          </div>

          <div className="panel-section canvas-background-section">
            <label className="field-label">画布背景色</label>
            <div className="swatch-grid">
              {backgroundSwatches.map((color) => (
                <button
                  key={color}
                  className={`swatch ${backgroundColor === color ? 'active' : ''}`}
                  style={{ backgroundColor: color }}
                  type="button"
                  title={color}
                  onClick={() => updateBackground(color)}
                />
              ))}
            </div>
            <input className="color-input" type="color" value={backgroundColor} onChange={(event) => updateBackground(event.target.value)} />
          </div>

          {selectedElement?.type === 'text' && (
            <>
              <div className="panel-section">
                <label className="field-label" htmlFor="text-content">
                  文案
                </label>
                <textarea
                  id="text-content"
                  value={selectedElement.text}
                  rows={4}
                  onChange={(event) => updateSelectedText('text', event.target.value)}
                />
              </div>

              <div className="panel-section">
                <label className="field-label" htmlFor="font-family">
                  字体风格
                </label>
                <select
                  id="font-family"
                  value={selectedElement.fontFamily}
                  onChange={(event) => updateSelectedText('fontFamily', event.target.value)}
                >
                  {fontOptions.map((font) => (
                    <option key={font.label} value={font.value}>
                      {font.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="control-grid">
                <label>
                  <span>字号</span>
                  <input
                    type="number"
                    min={18}
                    max={220}
                    value={Math.round(selectedElement.fontSize)}
                    onChange={(event) => updateSelectedText('fontSize', clamp(Number(event.target.value), 18, 220))}
                  />
                </label>
                <label>
                  <span>字重</span>
                  <select
                    value={selectedElement.fontWeight}
                    onChange={(event) => updateSelectedText('fontWeight', event.target.value as TextElement['fontWeight'])}
                  >
                    <option value="400">常规</option>
                    <option value="600">半粗</option>
                    <option value="700">加粗</option>
                    <option value="800">特粗</option>
                  </select>
                </label>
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
                <label className="field-label">对齐</label>
                <div className="segmented">
                  <button
                    type="button"
                    className={selectedElement.align === 'left' ? 'active' : ''}
                    onClick={() => updateSelectedText('align', 'left')}
                    title="左对齐"
                  >
                    <AlignLeft size={18} />
                  </button>
                  <button
                    type="button"
                    className={selectedElement.align === 'center' ? 'active' : ''}
                    onClick={() => updateSelectedText('align', 'center')}
                    title="居中"
                  >
                    <AlignCenter size={18} />
                  </button>
                  <button
                    type="button"
                    className={selectedElement.align === 'right' ? 'active' : ''}
                    onClick={() => updateSelectedText('align', 'right')}
                    title="右对齐"
                  >
                    <AlignRight size={18} />
                  </button>
                </div>
              </div>

              <div className="panel-section">
                <label className="field-label">文字颜色</label>
                <div className="swatch-grid">
                  {textSwatches.map((color) => (
                    <button
                      key={color}
                      className={`swatch ${selectedElement.fill === color ? 'active' : ''}`}
                      style={{ backgroundColor: color }}
                      type="button"
                      title={color}
                      onClick={() => updateSelectedText('fill', color)}
                    />
                  ))}
                </div>
                <input className="color-input" type="color" value={selectedElement.fill} onChange={(event) => updateSelectedText('fill', event.target.value)} />
              </div>

              <div className="panel-section">
                <label className="field-label">文本背景</label>
                <div className="inline-controls">
                  <button
                    className="text-button quiet compact"
                    type="button"
                    onClick={() => updateSelectedText('backgroundColor', 'transparent')}
                  >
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

          {selectedElement?.type === 'image' && (
            <div className="panel-section">
              <div className="empty-preview">
                <Palette size={26} />
                <span>图片可在画布中拖动、缩放和旋转</span>
              </div>
            </div>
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

              <div className="control-grid">
                <label>
                  <span>X</span>
                  <input
                    type="number"
                    value={Math.round(selectedElement.x)}
                    onChange={(event) => updateElement(selectedElement.id, { x: Number(event.target.value) } as Partial<CanvasElement>)}
                  />
                </label>
                <label>
                  <span>Y</span>
                  <input
                    type="number"
                    value={Math.round(selectedElement.y)}
                    onChange={(event) => updateElement(selectedElement.id, { y: Number(event.target.value) } as Partial<CanvasElement>)}
                  />
                </label>
                <label>
                  <span>宽</span>
                  <input
                    type="number"
                    min={30}
                    value={Math.round(selectedElement.width)}
                    onChange={(event) =>
                      updateElement(selectedElement.id, { width: Math.max(30, Number(event.target.value)) } as Partial<CanvasElement>)
                    }
                  />
                </label>
                <label>
                  <span>高</span>
                  <input
                    type="number"
                    min={30}
                    value={Math.round(selectedElement.height)}
                    onChange={(event) =>
                      updateElement(selectedElement.id, { height: Math.max(30, Number(event.target.value)) } as Partial<CanvasElement>)
                    }
                  />
                </label>
              </div>

              <div className="panel-actions">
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
        </aside>
      </main>

      <input ref={fileInputRef} type="file" accept="image/*" multiple hidden onChange={handleFilesPicked} />

      {editingTextId && (
        <div className="text-edit-modal" role="dialog" aria-modal="true">
          <div className="text-edit-card">
            <h2>编辑文案</h2>
            <textarea ref={textareaRef} value={textDraft} rows={7} onChange={(event) => setTextDraft(event.target.value)} />
            <div className="modal-actions">
              <button className="text-button quiet" type="button" onClick={() => setEditingTextId(null)}>
                取消
              </button>
              <button className="text-button primary" type="button" onClick={commitTextDraft}>
                完成
              </button>
            </div>
          </div>
        </div>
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
