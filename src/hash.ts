import { isDate, isMap, isRegExp, isSet } from '.';


type NodeCrypto = Pick<typeof import('node:crypto'), 'createHmac' | 'hash'>;


// Above this many characters hashing off the main thread is worth the cost of the round trip
const SYNC_MAX_LENGTH = 16384;


let encoder = new TextEncoder(),
    hmacKey: CryptoKey | undefined,
    hmacSecret = '',
    nodeCrypto: NodeCrypto | null | undefined;


function bufferToHex(buffer: ArrayBuffer): string {
    let bytes = new Uint8Array(buffer),
        hex = '';

    for (let i = 0, n = bytes.length; i < n; i++) {
        hex += bytes[i].toString(16).padStart(2, '0');
    }

    return hex;
}

function canonicalize(value: unknown): string {
    if (value === null || value === undefined) {
        return String(value);
    }

    if (typeof value === 'symbol') {
        return value.toString();
    }

    if (typeof value !== 'object') {
        return JSON.stringify(value);
    }

    if (Array.isArray(value)) {
        let items = '';

        for (let i = 0, n = value.length; i < n; i++) {
            items += (i > 0 ? ',' : '') + canonicalize(value[i]);
        }

        return '[' + items + ']';
    }

    let prototype: unknown = Object.getPrototypeOf(value);

    if (prototype !== Object.prototype && prototype !== null) {
        let builtin = canonicalizeBuiltin(value);

        if (builtin) {
            return builtin;
        }
    }

    let keys = Object.keys(value).sort(),
        items = '';

    for (let i = 0, n = keys.length; i < n; i++) {
        let k = keys[i];

        items += (i > 0 ? ',' : '') + JSON.stringify(k) + ':' + canonicalize((value as Record<string, unknown>)[k]);
    }

    return '{' + items + '}';
}

// These have no enumerable keys, without a tag every one of them would hash as '{}'
// oxlint-disable-next-line standards/no-object-parameters -- narrows any object to the built-in it is
function canonicalizeBuiltin(value: object): string {
    if (isDate(value)) {
        return `Date(${value.getTime()})`;
    }

    if (isRegExp(value)) {
        return `RegExp(${value})`;
    }

    if (isMap(value)) {
        // Entries are ordered by content, like the keys of an object
        return `Map(${Array.from(value, (entry) => canonicalize(entry)).sort().join(',')})`;
    }

    if (isSet(value)) {
        return `Set(${Array.from(value, (item) => canonicalize(item)).sort().join(',')})`;
    }

    if (value instanceof Error) {
        // Own keys can hold details like `code`
        // oxlint-disable-next-line typescript/no-misused-spread -- only the own keys are wanted
        return `Error(${canonicalize([value.name, value.message, { ...value }])})`;
    }

    if (value instanceof URL || value instanceof URLSearchParams) {
        return `${value instanceof URL ? 'URL' : 'URLSearchParams'}(${value})`;
    }

    if (value instanceof ArrayBuffer) {
        return `ArrayBuffer(${new Uint8Array(value).join(',')})`;
    }

    if (value instanceof DataView) {
        return `DataView(${new Uint8Array(value.buffer, value.byteOffset, value.byteLength).join(',')})`;
    }

    return '';
}

// Only the last secret is kept, it covers the repeated case without collecting secrets in memory
async function getHmacKey(secret: string): Promise<CryptoKey> {
    if (hmacKey && secret === hmacSecret) {
        return hmacKey;
    }

    let key = await crypto.subtle.importKey(
            'raw',
            encoder.encode(secret),
            { hash: 'SHA-256', name: 'HMAC' },
            false,
            ['sign']
        );

    hmacKey = key;
    hmacSecret = secret;

    return key;
}

// `getBuiltinModule` keeps bundlers from resolving 'node:crypto' in browser builds. Some runtimes
// expose stubs that throw when called, so the functions are tried once before they are trusted.
function getNodeCrypto(): NodeCrypto | null {
    if (nodeCrypto === undefined) {
        try {
            let module = globalThis.process.getBuiltinModule('node:crypto');

            module.createHmac('sha256', 'key').update('').digest('hex');
            module.hash('sha256', '', 'hex');

            nodeCrypto = module;
        }
        catch {
            nodeCrypto = null;
        }
    }

    return nodeCrypto;
}

async function hash<T>(value: T): Promise<string>;
async function hash<T>(value: T, secret: string): Promise<string>;
async function hash<T>(value: T, secret?: string): Promise<string> {
    // `canonicalize` returns undefined for a function, which hashes as an empty string
    let content = (typeof value === 'string' ? value : canonicalize(value)) ?? '',
        node = content.length > SYNC_MAX_LENGTH ? null : getNodeCrypto();

    if (secret) {
        let key = `${secret}`;

        if (key && node) {
            return node.createHmac('sha256', key).update(content).digest('hex');
        }

        return bufferToHex( await crypto.subtle.sign('HMAC', await getHmacKey(key), encoder.encode(content)) );
    }

    if (node) {
        return node.hash('sha256', content, 'hex');
    }

    return bufferToHex( await crypto.subtle.digest('SHA-256', encoder.encode(content)) );
}

hash.verify = (a: string, b: string): boolean => {
    let maxLen = Math.max(a.length, b.length),
        result = a.length ^ b.length;

    for (let i = 0; i < maxLen; i++) {
        result |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    }

    return result === 0;
};


export default hash;