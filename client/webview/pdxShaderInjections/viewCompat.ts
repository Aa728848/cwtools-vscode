/**
 * The view-space varyings the procedural family needs, and three.js does not declare.
 *
 * These shaders were written against the engine's `VS_OUTPUT_PDXMESHSTANDARD`, which carries
 * `vPos`, `vNormal`, `vTangent` and `vBitangent`. A `MeshBasicMaterial` fragment has none of
 * them (its vertex stage only declares `normal` when an environment map or skinning is in play),
 * so an injection that names them has to add the varyings itself. Doing that here keeps the
 * declaration and the assignment in one place -- a mismatch between them links to a black or
 * missing surface, not to a check failure.
 *
 * `PDX_BASIC_VIEW_*` is for `MeshBasicMaterial`: it declares the `normal` attribute itself when
 * three would not. `PDX_VIEW_FRAGMENT_PARS` is the matching fragment side.
 */
export const PDX_BASIC_VIEW_VERTEX_PARS = /* glsl */ `
varying vec3 vPdxViewPosition;
varying vec3 vPdxViewNormal;
varying vec3 vPdxViewTangent;
// normal is always declared by three's vertex prefix. tangent is only declared when
// USE_TANGENT is on, so a basic material needs its own.
#if !defined(USE_TANGENT)
attribute vec4 tangent;
#endif
`;

export const PDX_BASIC_VIEW_VERTEX_BODY = /* glsl */ `
vPdxViewPosition = (modelViewMatrix * vec4(position, 1.0)).xyz;
vec3 pdxNormalView = normalMatrix * normal;
vPdxViewNormal = length(pdxNormalView) > 1e-6 ? normalize(pdxNormalView) : vec3(0.0, 0.0, 1.0);
vec3 pdxTangentView = mat3(modelViewMatrix) * tangent.xyz;
vPdxViewTangent = length(pdxTangentView) > 1e-6 ? normalize(pdxTangentView) : vPdxViewNormal;
`;

export const PDX_VIEW_FRAGMENT_PARS = /* glsl */ `
varying vec3 vPdxViewPosition;
varying vec3 vPdxViewNormal;
varying vec3 vPdxViewTangent;
`;
