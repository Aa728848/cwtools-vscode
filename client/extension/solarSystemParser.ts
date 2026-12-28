/**
 * Compatibility shim: the solar system parser implementation moved to
 * cwtools-shared/src/editors (single source). Re-exported here so existing
 * Host/webview import sites keep working unchanged.
 */
export {
    ValueOrRange,
    AsteroidBelt,
    BodyInstanceCoord,
    MegastructureBuildType,
    SystemMegastructure,
    AmbientInstanceTransform,
    SystemAmbientObject,
    RingSegment,
    RingGroup,
    CelestialBody,
    SolarSystem,
    SYSTEM_MIN_INNER_RADIUS,
    SYSTEM_INNER_RADIUS_OFFSET,
    SYSTEM_OUTER_RADIUS_OFFSET,
    CELESTIAL_WARNING_COORDINATE_VALUE,
    orbitalOffsetToWorld,
    parseSolarSystemFile,
    resolveValue,
    resolveCount,
    toRelativeOrbitAngle,
} from 'cwtools-shared';
