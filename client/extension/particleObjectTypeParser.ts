/**
 * Compatibility shim: particle alias parsing moved to cwtools-shared so MCP
 * tools and the extension resolve pdxparticle chains with one implementation.
 */
export { parsePdxParticleAliases, resolvePdxParticleEffect, resolvePdxParticleEffectName } from 'cwtools-shared';
export type { PdxParticleAlias } from 'cwtools-shared';
