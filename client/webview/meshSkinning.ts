/**
 * Whether a submesh is drawn through the model's skeleton or as a plain mesh.
 *
 * A `.mesh` is a list of **objects** (`[object` -> `[[<name>Shape`), and every object carries its
 * **own** `skeleton` block next to its own per-vertex `skin` data. Most vanilla files repeat one
 * identical skeleton on every object, but some put geometry with no skeleton beside geometry that
 * has one.
 *
 * Workshop `2660548454`'s
 * `gfx/models/ships/megastructures/dark_matter_curvature_trap/dmct_2.mesh` is the worked example:
 *
 *   * `Rings1_Holo_WIRE_WireFrame_Sector1_MAT_0Shape` — 2220 vertices, a `skeleton` holding one bone
 *     (`root`, bind = identity) and `skin` binding every vertex to it — the **inner pair of rings**,
 *     the part `dmct_2_idle.anim` rotates (`sa = "q"`, 63 samples, the only bone that file declares).
 *   * `box1_Holo_WIRE_WireFrame_Sector1_MAT_0Shape` — 12644 vertices, **no `skeleton` and no `skin`**
 *     — the outer wire frame, which the game leaves **still** while that animation plays.
 *
 * The previous builder made one skeleton for the whole file and every submesh a `SkinnedMesh` of it,
 * binding the second object's vertices to that skeleton's deepest bone at weight 1. The whole model
 * then turned with the ring animation.
 *
 * The per-vertex `skin` block is what the engine's skinned vertex path consumes, and the object's
 * `skeleton` supplies the joint matrices it indexes into — an object with no `skeleton` has no joints
 * for anything to move, which is why the engine draws it in place. A submesh that has **no** `skin`
 * but whose own object **does** carry a skeleton keeps the previous behaviour (bound rigidly to the
 * deepest bone): that geometry is authored in its skeleton's space and is expected to follow it.
 */

/**
 * True when a submesh belonging to an object that declared a skeleton has to be drawn as a
 * `SkinnedMesh` of the model's skeleton.
 *
 * @param modelHasSkeleton whether any object in the file declared a skeleton — without one there is
 *   no skeleton to bind to, and every submesh is a plain mesh.
 * @param shapeHasSkeleton whether the object **owning** this submesh declared a skeleton. The
 *   skinned/static decision follows the object, so geometry from an object with no skeleton stays
 *   still even when the rest of the file is animated.
 */
export function submeshIsSkinned(modelHasSkeleton: boolean, shapeHasSkeleton: boolean): boolean {
    return modelHasSkeleton && shapeHasSkeleton;
}
