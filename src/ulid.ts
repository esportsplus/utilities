import { ULID } from './types';


// Crockford's Base32 (excludes I, L, O, U)
const ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const RANDOM_BYTES = 10; // 80 bits, 16 base32 chars

const RANDOM_POOL_SIZE = RANDOM_BYTES * 128;

const TIME_LEN = 10;

const TIME_MAX = 0xFFFFFFFFFFFF; // 2^48 - 1


// Char codes of the encoding, by 5 bit value
const CODES = new Uint8Array(32);

// Pre-built lookup for validation (valid char code -> 1)
const VALID_CODES = new Uint8Array(128);

for (let i = 0, n = ENCODING.length; i < n; i++) {
    let char = ENCODING[i];

    CODES[i] = char.charCodeAt(0);
    VALID_CODES[char.charCodeAt(0)] = 1;
    VALID_CODES[char.toLowerCase().charCodeAt(0)] = 1;
}


let offset = RANDOM_POOL_SIZE,
    pool: Uint8Array<ArrayBuffer> | undefined,
    time = '',
    timeSeed = -1;


function encodeRandom(): string {
    pool ??= new Uint8Array(RANDOM_POOL_SIZE);

    // Offset only moves after a successful fill, a failed one can't issue ids from an empty pool
    if (offset === RANDOM_POOL_SIZE) {
        crypto.getRandomValues(pool);
        offset = 0;
    }

    let i = offset,
        a = pool[i],
        b = pool[i + 1],
        c = pool[i + 2],
        d = pool[i + 3],
        e = pool[i + 4],
        f = pool[i + 5],
        g = pool[i + 6],
        h = pool[i + 7],
        j = pool[i + 8],
        k = pool[i + 9];

    offset += RANDOM_BYTES;

    // Issued ids can't be recovered from the pool
    pool.fill(0, i, offset);

    return String.fromCharCode(
        CODES[a >> 3],
        CODES[(a << 2 | b >> 6) & 0x1F],
        CODES[(b >> 1) & 0x1F],
        CODES[(b << 4 | c >> 4) & 0x1F],
        CODES[(c << 1 | d >> 7) & 0x1F],
        CODES[(d >> 2) & 0x1F],
        CODES[(d << 3 | e >> 5) & 0x1F],
        CODES[e & 0x1F],
        CODES[f >> 3],
        CODES[(f << 2 | g >> 6) & 0x1F],
        CODES[(g >> 1) & 0x1F],
        CODES[(g << 4 | h >> 4) & 0x1F],
        CODES[(h << 1 | j >> 7) & 0x1F],
        CODES[(j >> 2) & 0x1F],
        CODES[(j << 3 | k >> 5) & 0x1F],
        CODES[k & 0x1F]
    );
}

function encodeTime(timestamp: number): string {
    if (timestamp === timeSeed) {
        return time;
    }

    let output = '',
        remaining = timestamp;

    for (let i = TIME_LEN; i > 0; i--) {
        output = ENCODING[remaining % 32] + output;
        remaining = Math.floor(remaining / 32);
    }

    time = output;
    timeSeed = timestamp;

    return output;
}


const generate = (seedTime?: number): ULID => {
    let timestamp = seedTime ?? Date.now();

    if (timestamp < 0 || timestamp > TIME_MAX || !Number.isInteger(timestamp)) {
        throw new Error(`Invalid timestamp: ${timestamp}`);
    }

    return (encodeTime(timestamp) + encodeRandom()) as ULID;
};

const isValid = (id: unknown): id is string => {
    if (typeof id !== 'string' || id.length !== 26) {
        return false;
    }

    // First char must be 0-7 (timestamp can't exceed 2^48-1)
    let first = id.charCodeAt(0);

    if (first < 48 || first > 55) { // '0' = 48, '7' = 55
        return false;
    }

    for (let i = 1; i < 26; i++) {
        if (VALID_CODES[id.charCodeAt(i)] !== 1) {
            return false;
        }
    }

    return true;
};


export default { generate, isValid };