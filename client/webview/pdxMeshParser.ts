/**
 * Compatibility shim: Mesh/Anim binary parsing moved to cwtools-shared.
 */
export { parsePdxMesh, parsePdxAnim } from 'cwtools-shared/editors';
export type {
    ParsedMeshMaterial, ParsedSubMesh, ParsedBone, ParsedLocator, ParsedShape, ParsedMeshFile,
    ParsedAnimBone, ParsedAnimation,
} from 'cwtools-shared/editors';
