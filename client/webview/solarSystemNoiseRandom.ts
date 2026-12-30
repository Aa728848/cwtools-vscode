/**
 * Stellaris `CNoiseRandom` (fixed-point mode), used by
 * `CAmbientObjectGraphicsManager` for the default ambient-object yaw.
 *
 * The manager seeds one generator with 1234 and consumes one
 * `GetFixedPoint()` for each ambient instance that has no facing target.
 */
const HASH_SEED = 0x5ea6ba9f;
const MULTIPLIER = 0xb5297a4d;
const ADDEND = 0xb5297a4d;
const MASK = 0x7ffffffe;
const RANGE = 100000;
const TWO_PI = Math.PI * 2;

function scramble(value: number): number {
    let u = value >>> 0;
    u = (((u >>> 8) ^ u) + 0x68e31da4) >>> 0;
    u = Math.imul((Math.imul(u, 0x100) ^ u) >>> 0, 0x1b56c4e9) >>> 0;
    u = Math.imul(((u >>> 8) ^ u) >>> 0, -0x6d29735e) >>> 0;
    return u;
}

function nextWord(state: number, sequence: number): number {
    const mixed = scramble((Math.imul(state, MULTIPLIER) + sequence) >>> 0);
    return ((mixed >>> 8) ^ mixed) >>> 0;
}

export class SolarSystemNoiseRandom {
    private state: number;

    constructor(seed = 1234) {
        // CCrudeRandom::Seed(1234) stores only the scrambled first word;
        // the generator's sequence slot remains zero.
        this.state = nextWord(seed, HASH_SEED);
    }

    /** CNoiseRandom::GetFixedPoint(): consumes two words and returns [0, 100000). */
    nextFixedPoint(): number {
        const base = Math.imul(this.state, MULTIPLIER) >>> 0;
        const first = scramble(base);
        const second = scramble((base + ADDEND) >>> 0);
        this.state = (this.state + 2) >>> 0;
        const high = ((first & MASK) ^ (first >>> 8)) >>> 0;
        const low = ((second >>> 8) ^ second) >>> 0;
        return Number(((BigInt(high) << 32n) | BigInt(low)) % BigInt(RANGE));
    }

    /** Manager transform angle: `fixedPoint * pi * 1e-5`, applied as twice the half-angle. */
    nextYawRadians(): number {
        return this.nextFixedPoint() * TWO_PI / RANGE;
    }
}
