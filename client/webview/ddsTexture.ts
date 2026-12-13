/**
 * Raw DDS decoding, shared by the material pipeline and the star surface.
 *
 * Two callers need the same thing and neither owns it: the pipeline decodes a submesh's own `.dds`
 * (a host URI that is not the PNG texture endpoint), and a worldgfx preset's `tex_lava_diffuse` /
 * `tex_stone_diffuse` arrive in the same format with no submesh behind them. This is a move, not a
 * rewrite: the decode paths, the DDS header handling and the upload settings are exactly what
 * `modelBuilder.ts` had, so a texture that loaded before loads the same way.
 *
 * BC1/BC3 software decompression lives in `bcDecode.ts` (shared with the skybox worker); this module
 * is the DDS container around it, including the uncompressed and BC2 forms.
 */
import * as THREE from 'three';
import { decompressBC1, decompressBC3, rgb565 } from './bcDecode';

export function loadDDSTexture(buffer: ArrayBuffer): THREE.DataTexture | THREE.CompressedTexture | null {
    const view = new DataView(buffer);
    const magic = view.getUint32(0, true);
    if (magic !== 0x20534444) return null; // 'DDS '

    const height = view.getUint32(12, true);
    const width = view.getUint32(16, true);
    const pfFlags = view.getUint32(80, true);
    const fourCC = view.getUint32(84, true);

    // Check for FourCC formats
    if (pfFlags & 0x4) { // DDPF_FOURCC
        const dataOffset = 128;

        switch (fourCC) {
            case 0x31545844: { // 'DXT1' = BC1
                const blockSize = 8;
                const dataLength = Math.max(1, Math.floor((width + 3) / 4)) *
                    Math.max(1, Math.floor((height + 3) / 4)) * blockSize;
                const compData = new Uint8Array(buffer, dataOffset, dataLength);
                const rgba = decompressBC1(compData, width, height);
                return configureDataTexture(new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat));
            }
            case 0x35545844: { // 'DXT5' = BC3
                const blockSize = 16;
                const dataLength = Math.max(1, Math.floor((width + 3) / 4)) *
                    Math.max(1, Math.floor((height + 3) / 4)) * blockSize;
                const compData = new Uint8Array(buffer, dataOffset, dataLength);
                const rgba = decompressBC3(compData, width, height);
                return configureDataTexture(new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat));
            }
            case 0x33545844: { // 'DXT3' = BC2 —rare, keep as CompressedTexture
                const blockSize = 16;
                const dataLength = Math.max(1, Math.floor((width + 3) / 4)) *
                    Math.max(1, Math.floor((height + 3) / 4)) * blockSize;
                const data = new Uint8Array(buffer, dataOffset, dataLength);
                const tex = new THREE.CompressedTexture(
                    [{ data, width, height }] as unknown as ImageData[],
                    width, height,
                    THREE.RGBA_S3TC_DXT3_Format,
                );
                tex.needsUpdate = true;
                return tex;
            }
            default:
                return decodeDDSToRGBA(buffer, width, height);
        }
    }

    // Uncompressed RGBA
    return decodeDDSToRGBA(buffer, width, height);
}

/** Configure a DataTexture with proper filtering/wrapping for 3D rendering */
export function configureDataTexture(tex: THREE.DataTexture): THREE.DataTexture {
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    // DataTexture already defaults to false; set explicitly so this path can never drift from the
    // image path if the default ever changes.
    tex.flipY = false;
    tex.needsUpdate = true;
    return tex;
}

export function decodeDDSToRGBA(buffer: ArrayBuffer, width: number, height: number): THREE.DataTexture {
    const view = new DataView(buffer);
    const pfFlags = view.getUint32(80, true);
    const fourCC = view.getUint32(84, true);
    const rgbBitCount = view.getUint32(88, true);
    const rMask = view.getUint32(92, true);
    const aMask = view.getUint32(104, true);

    // DX10 extended header adds 20 bytes
    const dataOffset = (pfFlags & 0x4) && fourCC === 0x30315844 ? 148 : 128;
    const pixelCount = width * height;
    const bpp = rgbBitCount || 32;
    const bytesPerPixel = bpp / 8;
    const srcData = new Uint8Array(buffer, dataOffset, pixelCount * bytesPerPixel);
    const rgbaData = new Uint8Array(pixelCount * 4);

    if (bpp === 32) {
        // 32-bit: determine channel order from masks
        const isBGRA = (rMask === 0x00FF0000 || rMask === 0);
        for (let i = 0; i < pixelCount; i++) {
            const si = i * 4;
            if (isBGRA) {
                rgbaData[si] = srcData[si + 2]!;       // R --
                rgbaData[si + 1] = srcData[si + 1]!;   // G
                rgbaData[si + 2] = srcData[si]!;        // B --
            } else {
                rgbaData[si] = srcData[si]!;            // R
                rgbaData[si + 1] = srcData[si + 1]!;    // G
                rgbaData[si + 2] = srcData[si + 2]!;    // B
            }
            rgbaData[si + 3] = aMask ? srcData[si + 3]! : 255;
        }
    } else if (bpp === 24) {
        // 24-bit BGR (no alpha)
        for (let i = 0; i < pixelCount; i++) {
            const si = i * 3;
            rgbaData[i * 4] = srcData[si + 2]!;       // R --
            rgbaData[i * 4 + 1] = srcData[si + 1]!;   // G
            rgbaData[i * 4 + 2] = srcData[si]!;        // B --
            rgbaData[i * 4 + 3] = 255;                 // A = opaque
        }
    } else if (bpp === 16) {
        // 16-bit: likely RGB565
        for (let i = 0; i < pixelCount; i++) {
            const val = srcData[i * 2]! | (srcData[i * 2 + 1]! << 8);
            const c = rgb565(val);
            rgbaData[i * 4] = c[0];
            rgbaData[i * 4 + 1] = c[1];
            rgbaData[i * 4 + 2] = c[2];
            rgbaData[i * 4 + 3] = 255;
        }
    } else {
        // Fallback: fill grey
        console.warn(`[DDS] Unsupported uncompressed bpp: ${bpp}`);
        rgbaData.fill(128);
    }

    return configureDataTexture(new THREE.DataTexture(rgbaData, width, height, THREE.RGBAFormat));
}
