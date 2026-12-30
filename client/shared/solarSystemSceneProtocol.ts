/**
 * 星系 3D 预览场景的共享通信协议类型（Extension Host 与 Webview 共用，零 Node/DOM 依赖）。
 */
import type { ParticleEffect, ParticleTexturePayload } from '../webview/particleTypes';

export interface SolarEntityAnimationPayload {
    stateName?: string;
    animName: string;
    animBase64?: string;
    playbackRate?: number;
}

export interface SolarEntityParticleEvent {
    locator?: string;
    particle: string;
    keepParticle?: boolean;
}

export interface SolarResolvedMeshSetting {
    name: string;
    index?: number;
    diffuse?: string;
    normal?: string;
    specular?: string;
    shader?: string;
}

export interface SolarEntityGameData {
    shaderType?: string;
    bloomFactor?: number;
    uvAnimationSpeed?: number;
    uvAnimationDirection?: [number, number];
    dissolveOnDeath?: number;
    wpoAnimationSpeed?: number;
    wpoAnimationDirection?: [number, number];
    wpoAnimationScale?: number;
    wpoAnimationBigScale?: number;
    wpoAnimationOffsetStrength?: number;
}

export interface SolarEntityAttachData {
    locatorName: string;
    entityName: string;
    meshBase64?: string;
    resolvedMeshSettings: SolarResolvedMeshSetting[];
    textureMap: Record<string, string>;
    scale?: number;
    meshScale?: number;
    erosionIn?: number;
    erosionOut?: number;
    locators: Array<{
        name: string;
        position?: [number, number, number];
        rotation?: [number, number, number];
        parentJoint?: string;
        scale?: number;
    }>;
    attachData?: SolarEntityAttachData[];
    gameData?: SolarEntityGameData | null;
    defaultState?: string;
    animations?: SolarEntityAnimationPayload[];
    particleEvents?: SolarEntityParticleEvent[];
}

export interface SolarEntityAssetPayload {
    name: string;
    pdxmesh?: string;
    meshBase64?: string;
    scale?: number;
    meshScale?: number;
    erosionIn?: number;
    erosionOut?: number;
    resolvedMeshSettings: SolarResolvedMeshSetting[];
    textureMap: Record<string, string>;
    locators: Array<{
        name: string;
        position?: [number, number, number];
        rotation?: [number, number, number];
        parentJoint?: string;
        scale?: number;
    }>;
    attachData?: SolarEntityAttachData[];
    gameData?: SolarEntityGameData | null;
    defaultState?: string;
    animations?: SolarEntityAnimationPayload[];
    particleEvents?: SolarEntityParticleEvent[];
    planetClass?: {
        key: string;
        entityScale: number;
        fixedEntityScale?: boolean;
        isAsteroid?: boolean;
        isStar?: boolean;
        isRingWorld?: boolean;
        atmosphereColor?: [number, number, number];
        atmosphereIntensity?: number;
        atmosphereWidth?: number;
    };
}

export type SolarMegastructureBuildType = 'around_planet' | 'inside_gravity_well' | 'outside_gravity_well';

export interface SolarMegastructureMeta {
    key: string;
    entity?: string;
    constructionEntity?: string;
    placeOnPlanetPlane: boolean;
    entityOffset: [number, number];
    planeOffset: number;
    scaleOffset: boolean;
    scalesWithPlanet: boolean;
    rotateToCenter: boolean;
    constructionScale: number;
    buildType: SolarMegastructureBuildType;
}

export interface SolarAmbientObjectMeta {
    key: string;
    entity?: string;
    selectable: boolean;
    showName: boolean;
}

export interface SolarSystemObjectDefsPayload {
    megastructures: Record<string, SolarMegastructureMeta>;
    ambientObjects: Record<string, SolarAmbientObjectMeta>;
    /** 星类 key -> worldgfx id */
    starClassWorlds: Record<string, string>;
    /** 行星类 key -> 默认实体名与大气/缩放信息 */
    planetClassEntities: Record<string, {
        entity?: string;
        entityScale: number;
        fixedEntityScale?: boolean;
        isAsteroid?: boolean;
        isStar?: boolean;
        isRingWorld?: boolean;
        atmosphereColor?: [number, number, number];
        atmosphereIntensity?: number;
        atmosphereWidth?: number;
        planetSizeMin?: number;
        planetSizeMax?: number;
    }>;
}

export interface SolarSystemAssetsMessage {
    command: 'systemAssets';
    requestId: number;
    systemIndex: number;
    assets: Record<string, SolarEntityAssetPayload>;
    missingEntities: string[];
    budgetTruncated: boolean;
    particleEffects?: Record<string, ParticleEffect>;
    particleTextures?: Record<string, ParticleTexturePayload>;
}
