// `String.fromCharCode` takes one argument per byte, engines limit how many a call can have
const CHUNK_SIZE = 32768;

const MAX_CACHED_KEYS = 64;


let decoder = new TextDecoder(),
    encoder = new TextEncoder();


function deriveKey(iterations: number, material: CryptoKey, salt: Uint8Array<ArrayBuffer>, usages: KeyUsage[]) {
    return crypto.subtle.deriveKey(
        { hash: 'SHA-256', iterations, name: 'PBKDF2', salt },
        material,
        { length: 256, name: 'AES-GCM' },
        false,
        usages
    );
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
    let native = Uint8Array as typeof Uint8Array & { fromBase64?: (b64: string) => Uint8Array<ArrayBuffer> };

    if (native.fromBase64) {
        return native.fromBase64(b64);
    }

    let binary = atob(b64),
        bytes = new Uint8Array(binary.length);

    for (let i = 0, n = binary.length; i < n; i++) {
        bytes[i] = binary.charCodeAt(i);
    }

    return bytes;
}

function toBase64(bytes: Uint8Array & { toBase64?: () => string }) {
    if (bytes.toBase64) {
        return bytes.toBase64();
    }

    let binary = '';

    for (let i = 0, n = bytes.length; i < n; i += CHUNK_SIZE) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK_SIZE) as unknown as number[]);
    }

    return btoa(binary);
}


class Cipher {
    private decryptKeys = new Map<string, Promise<CryptoKey>>();
    private encryptKey: CryptoKey;
    private iterations: number;
    private material: CryptoKey;
    private salt: string;


    constructor(encryptKey: CryptoKey, iterations: number, material: CryptoKey, salt: Uint8Array) {
        this.encryptKey = encryptKey;
        this.iterations = iterations;
        this.material = material;
        this.salt = toBase64(salt);
    }


    async decrypt<T>(content: string): Promise<T> {
        let parts = content.split('.');

        if (parts.length !== 3) {
            throw new Error('@esportsplus/crypto: decrypt received invalid ciphertext format');
        }

        try {
            let [saltB64, ivB64, ciphertextB64] = parts,
                key = saltB64 === this.salt ? this.encryptKey : await this.getDecryptKey(saltB64),
                decrypted = await crypto.subtle.decrypt(
                    {
                        iv: fromBase64(ivB64),
                        name: 'AES-GCM'
                    },
                    key,
                    fromBase64(ciphertextB64)
                );

            return JSON.parse(decoder.decode(decrypted)) as T;
        }
        catch {
            throw new Error('@esportsplus/crypto: decryption failed - invalid password or corrupted data');
        }
    }

    async encrypt<T>(content: T) {
        let iv = crypto.getRandomValues(new Uint8Array(12)),
            ciphertext = await crypto.subtle.encrypt(
                {
                    iv,
                    name: 'AES-GCM'
                },
                this.encryptKey,
                encoder.encode(JSON.stringify(content))
            );

        return [
            this.salt,
            toBase64(iv),
            toBase64(new Uint8Array(ciphertext))
        ].join('.');
    }

    // Caching the promise lets concurrent decrypts with the same salt share one derivation
    private getDecryptKey(salt: string) {
        let key = this.decryptKeys.get(salt);

        if (!key) {
            key = deriveKey(this.iterations, this.material, fromBase64(salt), ['decrypt']);

            if (this.decryptKeys.size >= MAX_CACHED_KEYS) {
                this.decryptKeys.delete(this.decryptKeys.keys().next().value!);
            }

            this.decryptKeys.set(salt, key);

            key.catch(() => {
                this.decryptKeys.delete(salt);
            });
        }

        return key;
    }
}


export default async (password: string, iterations = 100000) => {
    let material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']),
        salt = crypto.getRandomValues(new Uint8Array(16)),
        encryptKey = await deriveKey(iterations, material, salt, ['decrypt', 'encrypt']);

    return new Cipher(encryptKey, iterations, material, salt);
};
export type { Cipher };