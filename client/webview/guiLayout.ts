import type { GuiElement } from '../shared/guiPreview';

export const ORIENTATION_FRACS: Record<string, [number, number]> = {
    'UPPER_LEFT': [0, 0], 'TOP_LEFT': [0, 0], 'LEFT_UP': [0, 0],
    'UPPER_CENTER': [0.5, 0], 'TOP': [0.5, 0], 'CENTER_UP': [0.5, 0],
    'CENTERUP': [0.5, 0], 'CENTERED_UP': [0.5, 0], 'CENTERED_UP_BY_LINE': [0.5, 0],
    'UPPER_RIGHT': [1, 0], 'TOP_RIGHT': [1, 0], 'RIGHT_UP': [1, 0],
    'CENTER_LEFT': [0, 0.5], 'CENTERED_LEFT': [0, 0.5], 'LEFT': [0, 0.5],
    'CENTER': [0.5, 0.5], 'CENTRE': [0.5, 0.5], 'CENTER_CENTER': [0.5, 0.5],
    'CENTER_RIGHT': [1, 0.5], 'CENTERED_RIGHT': [1, 0.5], 'RIGHT': [1, 0.5],
    'LOWER_LEFT': [0, 1], 'BOTTOM_LEFT': [0, 1], 'LEFT_DOWN': [0, 1],
    'LOWER_CENTER': [0.5, 1], 'BOTTOM': [0.5, 1], 'CENTER_DOWN': [0.5, 1],
    'CENTERED_DOWN': [0.5, 1],
    'LOWER_RIGHT': [1, 1], 'BOTTOM_RIGHT': [1, 1], 'RIGHT_DOWN': [1, 1],
};

const DEFAULT_SIZE: Record<string, [number, number]> = {
    containerWindowType: [200, 150], windowType: [200, 150], iconType: [32, 32],
    buttonType: [142, 34], effectButtonType: [142, 34], guiButtonType: [30, 30],
    instantTextBoxType: [200, 20], textboxType: [200, 80], editBoxType: [200, 30],
    checkboxType: [24, 24], checkBoxType: [24, 24], listBoxType: [200, 150],
    listboxType: [200, 150], smoothListboxType: [200, 150], scrollbarType: [20, 200],
    extendedScrollbarType: [20, 200], OverlappingElementsBoxType: [200, 30],
    gridBoxType: [200, 200], dropDownBoxType: [200, 30], spinnerType: [120, 30],
    positionType: [0, 0], scrollAreaType: [200, 150], expandButton: [142, 30],
    expandedWindow: [200, 150], browserType: [200, 150],
};

const BUTTON_TYPES = new Set(['buttonType', 'effectButtonType', 'guiButtonType']);
const CONTAINER_TYPES = new Set(['containerWindowType', 'windowType', 'scrollAreaType', 'dropDownBoxType', 'expandedWindow']);
const TEXT_TYPES = new Set(['instantTextBoxType', 'textboxType', 'editBoxType']);
/**
 * 4.6 源码中真正重写了 `SetSize` 的精灵类型（`CCorneredTileSprite` / `CTextSprite` / `C2dPieChart` / `CResizeableSprite`）。
 * 普通 `spriteType`（`CSprite`）、`frameAnimatedSpriteType` 与 `portraitType` 继承 `CGraphicalObject::SetSize` 空操作，
 * 即使 `buttonType` 显式声明了 `size` 也不会拉伸贴图。
 */
const RESIZABLE_SPRITE_DEF_TYPES = new Set(['corneredTileSpriteType', 'textSpriteType', 'pieChartType', 'progressbartype']);

export const GUI_OFF_CANVAS_THRESHOLD = 5_000;

export function normalizeOrientation(raw: string): string {
    return (raw || '').trim().replace(/['"]/g, '').toUpperCase().replace(/[-\s]+/g, '_');
}

export function isOffCanvasElement(el: GuiElement): boolean {
    return Math.abs(el.position.x) >= GUI_OFF_CANVAS_THRESHOLD || Math.abs(el.position.y) >= GUI_OFF_CANVAS_THRESHOLD;
}

/** 对齐引擎 CGuiPosition/margin 百分比取整：floor(v + 0.5) / ceil(v - 0.5)（半值远离零取整） */
export function roundHalfAwayFromZero(value: number): number {
    return value >= 0 ? Math.floor(value + 0.5) : Math.ceil(value - 0.5);
}

/** 解析控件位置（支持 position.x / position.y 百分比，对齐 CGuiPosition::GetVector2） */
export function resolvePosition(el: GuiElement, parentW = 0, parentH = 0): { x: number; y: number } {
    const x = el.positionPercentX
        ? (parentW > 0 ? roundHalfAwayFromZero((el.position.x * parentW) / 100) : 0)
        : el.position.x;
    const y = el.positionPercentY
        ? (parentH > 0 ? roundHalfAwayFromZero((el.position.y * parentH) / 100) : 0)
        : el.position.y;
    return { x, y };
}

/**
 * 计算容器内框（对应 4.6 源码 `CContainerWindow` 的 `b58` 子节点）。
 * 外框 `b50` 与 `background` 始终使用完整 `selfSize`；只有子控件相对于 `b58` 内框定位。
 */
export function computeInnerBounds(
    outerW: number,
    outerH: number,
    margin?: { top: number; bottom: number; left: number; right: number },
    marginPercent?: { top?: boolean; bottom?: boolean; left?: boolean; right?: boolean },
): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
    if (!margin) {
        return { left: 0, top: 0, right: 0, bottom: 0, width: outerW, height: outerH };
    }
    const left = marginPercent?.left ? roundHalfAwayFromZero((margin.left * outerW) / 100) : margin.left;
    const top = marginPercent?.top ? roundHalfAwayFromZero((margin.top * outerH) / 100) : margin.top;
    const right = marginPercent?.right ? roundHalfAwayFromZero((margin.right * outerW) / 100) : margin.right;
    const bottom = marginPercent?.bottom ? roundHalfAwayFromZero((margin.bottom * outerH) / 100) : margin.bottom;
    return {
        left,
        top,
        right,
        bottom,
        width: Math.max(0, outerW - left - right),
        height: Math.max(0, outerH - top - bottom),
    };
}

/**
 * 按当前屏幕分辨率应用 `if_resolution` / `if_scaled_resolution` 条件覆写规则
 * （对齐 4.6 源码 `CGuiType::ReadMember` + `CResolutionCondition::ReadMember`）。
 */
export function resolveElementForResolution(
    el: GuiElement,
    screenW: number,
    screenH: number,
    uiScale = 1,
): GuiElement {
    const rules = el.resolutionRules;
    if (!rules || rules.length === 0 || screenW <= 0 || screenH <= 0) return el;
    const safeScale = uiScale > 0 ? uiScale : 1;
    let resolved: GuiElement = el;
    let cloned = false;
    const ensureClone = (): GuiElement => {
        if (!cloned) {
            resolved = {
                ...el,
                position: { ...el.position },
                size: { ...el.size },
                properties: { ...el.properties },
            };
            cloned = true;
        }
        return resolved;
    };

    for (const rule of rules) {
        const w = rule.kind === 'scaled' ? Math.trunc(screenW / safeScale) : screenW;
        const h = rule.kind === 'scaled' ? Math.trunc(screenH / safeScale) : screenH;
        if (rule.minWidth !== undefined && w < rule.minWidth) continue;
        if (rule.maxWidth !== undefined && w > rule.maxWidth) continue;
        if (rule.minHeight !== undefined && h < rule.minHeight) continue;
        if (rule.maxHeight !== undefined && h > rule.maxHeight) continue;

        const target = ensureClone();
        const ov = rule.overrides;
        if (ov.position) {
            target.position = { x: ov.position.x, y: ov.position.y };
            target.positionPercentX = ov.position.percentX;
            target.positionPercentY = ov.position.percentY;
        }
        if (ov.size) {
            target.size = { width: ov.size.width, height: ov.size.height };
            if (ov.size.explicit !== undefined) target.sizeExplicit = ov.size.explicit;
            if (ov.size.usesWidthHeight !== undefined) target.sizeUsesXY = !ov.size.usesWidthHeight;
            target.percentWidth = ov.size.percentW;
            target.percentHeight = ov.size.percentH;
        }
        if (ov.orientation !== undefined) target.orientation = ov.orientation;
        if (ov.origo !== undefined) target.origo = ov.origo;
        if (ov.scale !== undefined) target.scale = ov.scale;
        if (ov.rotation !== undefined) target.rotation = ov.rotation;
        if (ov.alpha !== undefined) target.alpha = ov.alpha;
        if (ov.centerPosition !== undefined) target.centerPosition = ov.centerPosition;
        if (ov.margin !== undefined) target.margin = { ...ov.margin };
        if (ov.marginPercent !== undefined) target.marginPercent = { ...ov.marginPercent };
        if (ov.spacing !== undefined) target.spacing = ov.spacing;
        if (ov.slotSize !== undefined) target.slotSize = { ...ov.slotSize };
        if (ov.textBorderSize !== undefined) target.textBorderSize = { ...ov.textBorderSize };
        if (ov.maxWidth !== undefined) target.maxWidth = ov.maxWidth;
        if (ov.maxHeight !== undefined) target.maxHeight = ov.maxHeight;
        if (ov.format !== undefined) target.format = ov.format;
        if (ov.font !== undefined) target.font = ov.font;
        if (ov.text !== undefined) target.text = ov.text;
        if (ov.frame !== undefined) target.frame = ov.frame;
        if (ov.clipping !== undefined) target.clipping = ov.clipping;
        if (ov.alwaysTransparent !== undefined) target.alwaysTransparent = ov.alwaysTransparent;
        if (ov.spriteKey !== undefined) {
            target.spriteKey = ov.spriteKey;
            target.spriteAttr = ov.spriteAttr;
            target.spriteTexture = ov.spriteTexture;
            target.captureTexture = ov.captureTexture;
            target.maskingTexture = ov.maskingTexture;
            target.captureMaskingTexture = ov.captureMaskingTexture;
            target.portraitKind = ov.portraitKind;
            target.spriteDefType = ov.spriteDefType;
            target.noOfFrames = ov.noOfFrames;
            target.textureWidth = ov.textureWidth;
            target.textureHeight = ov.textureHeight;
            target.borderSize = ov.borderSize;
            if (ov.horizontal !== undefined) target.properties['horizontal'] = ov.horizontal;
        }
    }
    return resolved;
}

/**
 * 计算控件左上角坐标（严格对齐 4.6 源码 `NPrivateHelper::CalculateOriginatedOrientedPosition`）。
 * 1. 每层控件均以直接父容器内框尺寸 `(parentW, parentH)` 计算锚点，不存在“屏幕中心投射”；
 * 2. 中心锚点与 `origo` 半宽/半高采用向零取整 `Math.trunc`（对齐 C++ `(int)(size * 0.5)`）。
 * （保留尾部可选参数仅为签名向后兼容，实际不再使用。）
 */
export function computeTopLeft(
    parentW: number, parentH: number, widgetW: number, widgetH: number,
    orientation: string, origo: string, posX: number, posY: number,
    centerPosition: boolean, _legacyUnusedAnchorOverride?: { x: number; y: number },
): { x: number; y: number } {
    const fraction = (value: string): [number, number] => ORIENTATION_FRACS[normalizeOrientation(value)] ?? [0, 0];
    const [fx, fy] = fraction(orientation);
    const [ox, oy] = fraction(centerPosition ? 'CENTER' : origo);
    const anchorX = fx === 0.5 ? Math.trunc(parentW * 0.5) : parentW * fx;
    const anchorY = fy === 0.5 ? Math.trunc(parentH * 0.5) : parentH * fy;
    const origoOffsetX = ox === 0.5 ? Math.trunc(widgetW * 0.5) : widgetW * ox;
    const origoOffsetY = oy === 0.5 ? Math.trunc(widgetH * 0.5) : widgetH * oy;
    return {
        x: anchorX + posX - origoOffsetX,
        y: anchorY + posY - origoOffsetY,
    };
}

function getSingleFrameTextureSize(el: GuiElement): { w?: number; h?: number } {
    const frames = el.noOfFrames && el.noOfFrames > 1 ? el.noOfFrames : 1;
    const isVertical = el.properties['horizontal'] === false;
    const w = el.textureWidth
        ? (frames > 1 && !isVertical ? Math.trunc(el.textureWidth / frames) : el.textureWidth)
        : undefined;
    const h = el.textureHeight
        ? (frames > 1 && isVertical ? Math.trunc(el.textureHeight / frames) : el.textureHeight)
        : undefined;
    return { w, h };
}

export function effectiveSize(el: GuiElement, parentW = 0, parentH = 0): { w: number; h: number } {
    let w = el.size.width;
    let h = el.size.height;
    if (el.percentWidth && parentW > 0) w = roundHalfAwayFromZero((parentW * w) / 100);
    if (el.percentHeight && parentH > 0) h = roundHalfAwayFromZero((parentH * h) / 100);
    if (w < 0 && parentW > 0) w = parentW + w;
    if (h < 0 && parentH > 0) h = parentH + h;

    // 4.6 源码：容器 `margin` 仅缩小子控件内框 `b58`，绝不缩小容器自身尺寸 `b50`
    const isResizableSprite = el.spriteDefType !== undefined && RESIZABLE_SPRITE_DEF_TYPES.has(el.spriteDefType);
    const isButton = BUTTON_TYPES.has(el.type);
    const tex = getSingleFrameTextureSize(el);

    // 4.6 源码（CIconType + CButtonStandard + CGraphicalObject::SetSize）：
    // - `iconType` 不读取 size，始终使用贴图单帧尺寸；
    // - 按钮类虽然在正 size 时调用 sprite->SetSize(w, h)，但普通 `spriteType` / `frameAnimatedSpriteType` /
    //   `portraitType` 的 SetSize 为空实现，视觉与点击区仍以 `sprite->GetSize()`（单帧贴图尺寸）为准；
    // - 仅当按钮绑定可缩放精灵（corneredTileSpriteType / textSpriteType 等）或为无贴图纯文本按钮时，显式正 size 才生效。
    const isFixedSprite = !isResizableSprite && (
        el.type === 'iconType'
        || (isButton && el.spriteDefType !== undefined)
        || (!isButton && el.spriteAttr === 'spriteType')
        || (!isButton && el.spriteAttr === 'quadTextureSprite' && el.spriteDefType === 'spriteType' && (w <= 0 || h <= 0))
    );
    if (isFixedSprite && tex.w && tex.h) {
        return { w: tex.w, h: tex.h };
    }

    if (TEXT_TYPES.has(el.type)) {
        // 4.6 源码 CInstantTextBoxType::ReadMember 明确忽略 size，仅使用 maxWidth / maxHeight
        w = el.maxWidth && el.maxWidth > 0 ? el.maxWidth : 0;
        h = el.maxHeight && el.maxHeight > 0 ? el.maxHeight : 0;
        if (el.type !== 'instantTextBoxType') {
            if (w <= 0) w = el.size.width;
            if (h <= 0) h = el.size.height;
        }
    } else {
        if (w <= 0 && el.maxWidth) w = el.maxWidth;
        if (h <= 0 && el.maxHeight) h = el.maxHeight;
    }

    if (w <= 0 && tex.w) w = tex.w;
    if (h <= 0 && tex.h) h = tex.h;

    if (CONTAINER_TYPES.has(el.type) && (w <= 0 || h <= 0)) {
        if (w <= 0 && parentW > 0) w = parentW;
        if (h <= 0 && parentH > 0) h = parentH;
        if ((w <= 0 || h <= 0) && el.children.length > 0) {
            let maxR = 0;
            let maxB = 0;
            for (const child of el.children) {
                if (child.type === 'background' || isOffCanvasElement(child)) continue;
                const size = effectiveSize(child);
                maxR = Math.max(maxR, Math.max(0, child.position.x) + size.w);
                maxB = Math.max(maxB, Math.max(0, child.position.y) + size.h);
            }
            if (w <= 0) w = maxR + 10;
            if (h <= 0) h = maxB + 10;
        }
    }
    if (w <= 0 || h <= 0) {
        const fallback = DEFAULT_SIZE[el.type] ?? [60, 24];
        if (w <= 0) w = fallback[0];
        if (h <= 0) h = fallback[1];
    }
    return { w, h };
}

export function computeGuiCanvasSize(elements: GuiElement[]): { width: number; height: number } {
    let maxR = 0;
    let maxB = 0;
    let anchored = false;
    for (const element of elements) {
        if (isOffCanvasElement(element)) continue;
        const orientation = normalizeOrientation(element.orientation ?? '');
        if (orientation && !['UPPER_LEFT', 'TOP_LEFT', 'LEFT_UP'].includes(orientation)) {
            anchored = true;
            continue;
        }
        const pos = resolvePosition(element);
        const size = effectiveSize(element);
        maxR = Math.max(maxR, Math.max(0, pos.x) + size.w);
        maxB = Math.max(maxB, Math.max(0, pos.y) + size.h);
    }
    return anchored
        ? { width: Math.max(1920, maxR + 50), height: Math.max(1080, maxB + 50) }
        : { width: Math.max(800, maxR + 50), height: Math.max(600, maxB + 50) };
}

/** 计算 `gridBoxType` 子元素在网格中的槽位偏移（对齐 max_slots_horizontal / add_horizontal） */
export function computeGridSlotOffset(
    index: number,
    slotW: number,
    slotH: number,
    maxHorizontal = 0,
    maxVertical = 0,
    addHorizontal = true,
): { x: number; y: number } {
    const safeW = slotW > 0 ? slotW : 40;
    const safeH = slotH > 0 ? slotH : 40;
    if (addHorizontal) {
        const cols = maxHorizontal > 0 ? maxHorizontal : Number.MAX_SAFE_INTEGER;
        const col = index % cols;
        const row = Math.floor(index / cols);
        return { x: col * safeW, y: row * safeH };
    }
    const rows = maxVertical > 0 ? maxVertical : Number.MAX_SAFE_INTEGER;
    const row = index % rows;
    const col = Math.floor(index / rows);
    return { x: col * safeW, y: row * safeH };
}

/**
 * 计算 `OverlappingElementsBoxType` 子元素槽位偏移
 * （对齐 4.6 源码 `COverlappingElementsBox` `FUN_03709440`：默认 `spacing = 1`、默认 `format = left`，
 * 超出容器尺寸时压缩步距为 `(container - elemSize) / (count - 1)`，支持 `left` / `center` / `right`）。
 */
export function computeOverlapSlotOffsets(
    containerW: number,
    containerH: number,
    elemSizes: Array<{ w: number; h: number }>,
    direction: 'horizontal' | 'vertical' = 'horizontal',
    format = 'LEFT',
    spacing = 1,
): Array<{ x: number; y: number }> {
    const count = elemSizes.length;
    if (count === 0) return [];
    const isVert = direction === 'vertical';
    const boxSpan = isVert ? containerH : containerW;
    const elemSpan = isVert ? elemSizes[0]!.h : elemSizes[0]!.w;
    let step = elemSpan + spacing;
    if (count > 1 && boxSpan < count * step - spacing) {
        step = (boxSpan - elemSpan) / (count - 1);
    }
    const normFmt = normalizeOrientation(format || 'LEFT');
    const isRight = normFmt === 'RIGHT';
    const isCenter = normFmt === 'CENTER' || normFmt === 'CENTRE';

    if (isRight) {
        // 严格对齐 4.6 源码：right 模式下从 `boxSpan - elemSpan + spacing` 起反向递减步距
        const start = roundHalfAwayFromZero(boxSpan - elemSpan + spacing);
        return elemSizes.map((_, i) => {
            const offset = start - roundHalfAwayFromZero(i * step);
            return isVert ? { x: 0, y: offset } : { x: offset, y: 0 };
        });
    }
    const totalSpan = (count - 1) * step + elemSpan;
    const start = isCenter ? roundHalfAwayFromZero((boxSpan - totalSpan) * 0.5) : 0;
    return elemSizes.map((_, i) => {
        const offset = start + roundHalfAwayFromZero(i * step);
        return isVert ? { x: 0, y: offset } : { x: offset, y: 0 };
    });
}

/** 解析 GUI 文本颜色代码（`text_color_code`）对应的默认原版色值（源自 interface/fonts.gfx） */
export const DEFAULT_GUI_TEXT_COLORS: Record<string, string> = {
    M: '#23ceff',
    L: '#c3b091',
    G: '#29e126',
    R: '#f25646',
    Y: '#f7fc34',
    H: '#fbaa29',
    T: '#ffffff',
    E: '#87ffcf',
    S: '#e49c2a',
    W: '#ffffff',
    g: '#808080',
    B: '#3399ff',
    P: '#df7aff',
    I: '#80e6ff',
};
