import type { GuiElement } from '../shared/guiPreview';

function isRenderableUri(uri?: string): uri is string {
    return typeof uri === 'string' && (uri.startsWith('data:') || uri.includes('://'));
}

/** 对元素或图层应用引擎 `masking_texture` 的 alpha 遮罩（与着色器 `OutColor.a *= MaskColor.a` 对齐） */
export function applyGuiMaskStyles(target: HTMLElement, maskingTexture?: string): void {
    if (!isRenderableUri(maskingTexture)) return;
    const escaped = maskingTexture.replace(/["\\]/g, '\\$&');
    const urlValue = `url("${escaped}")`;
    const style = target.style as CSSStyleDeclaration & {
        webkitMaskImage?: string;
        webkitMaskSize?: string;
        webkitMaskRepeat?: string;
        webkitMaskPosition?: string;
        maskMode?: string;
    };
    style.maskImage = urlValue;
    style.maskSize = '100% 100%';
    style.maskRepeat = 'no-repeat';
    style.maskPosition = '0 0';
    style.maskMode = 'alpha';
    style.webkitMaskImage = urlValue;
    style.webkitMaskSize = '100% 100%';
    style.webkitMaskRepeat = 'no-repeat';
    style.webkitMaskPosition = '0 0';
}

/** 为无主贴图的 `portraitType`（房间/星球立绘）渲染可辨识的模拟场景底板并叠加 `masking_texture` 裁切轮廓 */
export function applyGuiPortraitPlaceholder(div: HTMLElement, el: GuiElement): void {
    const surface = document.createElement('div');
    surface.className = 'el-portrait-surface';
    Object.assign(surface.style, {
        position: 'absolute',
        inset: '0',
        pointerEvents: 'none',
        background:
            'radial-gradient(circle at 84% 18%, rgba(255, 224, 150, 0.55) 0%, rgba(255, 170, 90, 0.22) 18%, transparent 45%),'
            + 'linear-gradient(180deg, #1d2a44 0%, #2a3e5c 52%, #151c2c 100%)',
        opacity: '0.92',
    });
    const grid = document.createElement('div');
    Object.assign(grid.style, {
        position: 'absolute',
        inset: '0',
        pointerEvents: 'none',
        backgroundImage:
            'linear-gradient(rgba(160, 205, 255, 0.08) 1px, transparent 1px),'
            + 'linear-gradient(90deg, rgba(160, 205, 255, 0.08) 1px, transparent 1px)',
        backgroundSize: '24px 24px',
    });
    surface.appendChild(grid);
    if (isRenderableUri(el.maskingTexture)) {
        applyGuiMaskStyles(surface, el.maskingTexture);
    }
    div.appendChild(surface);
}

/** Shared multi-frame, nine-slice, and masking_texture behavior for both GUI surfaces. */
export function applyGuiImageStyles(img: HTMLImageElement, div: HTMLElement, el: GuiElement): void {
    img.style.maxWidth = 'none';
    img.style.maxHeight = 'none';
    const maskUri = isRenderableUri(el.maskingTexture) ? el.maskingTexture : undefined;
    if (el.spriteDefType === 'corneredTileSpriteType') {
        const bx = el.borderSize?.x ?? 0;
        const by = el.borderSize?.y ?? 0;
        if (bx > 0 || by > 0) {
            img.style.display = 'none';
            const drawNineSlice = () => {
                const canvas = document.createElement('canvas');
                Object.assign(canvas.style, {
                    position: 'absolute', top: '0', left: '0', width: '100%', height: '100%',
                    pointerEvents: 'none', opacity: '0.90',
                });
                const dw = div.offsetWidth || Number.parseInt(div.style.width, 10) || 200;
                const dh = div.offsetHeight || Number.parseInt(div.style.height, 10) || 200;
                canvas.width = dw;
                canvas.height = dh;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                const sw = img.naturalWidth;
                const sh = img.naturalHeight;
                if (!sw || !sh) return;
                const sl = Math.min(bx, sw / 2);
                const sr = Math.min(bx, sw / 2);
                const st = Math.min(by, sh / 2);
                const sb = Math.min(by, sh / 2);
                const scw = sw - sl - sr;
                const sch = sh - st - sb;
                const dl = Math.min(bx, dw / 2);
                const dr = Math.min(bx, dw / 2);
                const dt = Math.min(by, dh / 2);
                const db = Math.min(by, dh / 2);
                const dcw = dw - dl - dr;
                const dch = dh - dt - db;
                if (sl > 0 && st > 0) ctx.drawImage(img, 0, 0, sl, st, 0, 0, dl, dt);
                if (scw > 0 && st > 0) ctx.drawImage(img, sl, 0, scw, st, dl, 0, dcw, dt);
                if (sr > 0 && st > 0) ctx.drawImage(img, sw - sr, 0, sr, st, dw - dr, 0, dr, dt);
                if (sl > 0 && sch > 0) ctx.drawImage(img, 0, st, sl, sch, 0, dt, dl, dch);
                if (scw > 0 && sch > 0) ctx.drawImage(img, sl, st, scw, sch, dl, dt, dcw, dch);
                // 修复右中切片误画至右下角 (dw-dr, dh-db, dr, db) 的坐标错误
                if (sr > 0 && sch > 0) ctx.drawImage(img, sw - sr, st, sr, sch, dw - dr, dt, dr, dch);
                if (sl > 0 && sb > 0) ctx.drawImage(img, 0, sh - sb, sl, sb, 0, dh - db, dl, db);
                if (scw > 0 && sb > 0) ctx.drawImage(img, sl, sh - sb, scw, sb, dl, dh - db, dcw, db);
                if (sr > 0 && sb > 0) ctx.drawImage(img, sw - sr, sh - sb, sr, sb, dw - dr, dh - db, dr, db);
                if (maskUri) applyGuiMaskStyles(canvas, maskUri);
                div.querySelectorAll('canvas').forEach(item => item.remove());
                div.appendChild(canvas);
            };
            if (img.complete && img.naturalWidth > 0) requestAnimationFrame(drawNineSlice);
            else img.onload = () => requestAnimationFrame(drawNineSlice);
        } else {
            img.style.width = '100%';
            img.style.height = '100%';
            img.style.objectFit = 'fill';
            if (maskUri) applyGuiMaskStyles(img, maskUri);
        }
    } else if (el.noOfFrames && el.noOfFrames > 1) {
        const frame = Math.max(0, Math.min((el.frame ?? 1) - 1, el.noOfFrames - 1));
        const isVertical = el.properties['horizontal'] === false;
        if (isVertical) {
            img.style.width = '100%';
            img.style.height = `${el.noOfFrames * 100}%`;
            img.style.top = `-${frame * 100}%`;
            img.dataset.animVertical = '1';
        } else {
            img.style.width = `${el.noOfFrames * 100}%`;
            img.style.height = '100%';
            img.style.left = `-${frame * 100}%`;
        }
        img.style.objectFit = 'fill';
        div.style.overflow = 'hidden';
        img.dataset.animFrames = String(el.noOfFrames);
        img.dataset.animCurrent = String(frame);
        if (maskUri) {
            // 多帧精灵由父元素裁切至单帧区域，遮罩应覆盖单帧 [0,1]x[0,1] 而非整张精灵图
            applyGuiMaskStyles(div, maskUri);
        }
    } else {
        // 普通单帧 spriteType 使用 fill 贴合单帧尺寸，并按需应用 masking_texture 遮罩
        img.style.objectFit = 'fill';
        if (maskUri) applyGuiMaskStyles(img, maskUri);
    }
}
