import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import encryption from '~/encryption';


const FAILED = '@esportsplus/crypto: decryption failed - invalid password or corrupted data';

const ITERATIONS = 10;


// Produced by version 0.28.8 with password 'golden' and 10 iterations
const GOLDEN = 'zyUYhDdpH7aNwiweorVEiw==.an0nloU6NTr79XDG.zXkPd+Z39aOz2lewBSSxUqyMIt1i8JIalK7C/ld7I/KwqqEZS4N+28p+dRk=';


describe.each([
    { name: 'native base64', native: true },
    { name: 'fallback base64', native: false }
])('encryption performance paths: $name', ({ native }) => {
    let from = Object.getOwnPropertyDescriptor(Uint8Array, 'fromBase64'),
        to = Object.getOwnPropertyDescriptor(Uint8Array.prototype, 'toBase64');

    beforeEach(() => {
        if (!native) {
            delete (Uint8Array as { fromBase64?: unknown }).fromBase64;
            delete (Uint8Array.prototype as { toBase64?: unknown }).toBase64;
        }
    });

    afterEach(() => {
        vi.restoreAllMocks();

        if (from && to) {
            Object.defineProperty(Uint8Array, 'fromBase64', from);
            Object.defineProperty(Uint8Array.prototype, 'toBase64', to);
        }
    });


    it('decrypts ciphertext of the previous version', async () => {
        let cipher = await encryption('golden', ITERATIONS);

        expect(await cipher.decrypt(GOLDEN)).toEqual({ a: 1, text: 'héllo 😀' });
    });

    it('produces canonical padded base64', async () => {
        let cipher = await encryption('pw', ITERATIONS);

        for (let i = 0; i < 6; i++) {
            let parts = (await cipher.encrypt('x'.repeat(i))).split('.');

            for (let part of parts) {
                expect(btoa(atob(part))).toBe(part);
            }

            expect(atob(parts[0])).toHaveLength(16);
            expect(atob(parts[1])).toHaveLength(12);
            expect(atob(parts[2])).toHaveLength(i + 18);
        }
    });

    it('round-trips payloads around the chunk size', async () => {
        let cipher = await encryption('pw', ITERATIONS);

        // 18 bytes are added by the quotes and the auth tag
        for (let size of [32749, 32750, 32751, 65518, 200000]) {
            let value = 'x'.repeat(size);

            expect(await cipher.decrypt(await cipher.encrypt(value))).toBe(value);
        }
    });

    it('accepts and rejects the same base64 as atob', async () => {
        let cipher = await encryption('golden', ITERATIONS),
            [salt, iv, content] = GOLDEN.split('.');

        for (let valid of [content.replace(/=+$/, ''), content.replace(/(.{8})/g, '$1\r\n'), ` ${content}\t`]) {
            expect(await cipher.decrypt(`${salt}.${iv}.${valid}`)).toEqual({ a: 1, text: 'héllo 😀' });
        }

        for (let invalid of [content + '=', '-' + content.slice(1), '_' + content.slice(1), content + 'A', '\u00a0' + content]) {
            await expect(cipher.decrypt(`${salt}.${iv}.${invalid}`)).rejects.toThrow(FAILED);
        }
    });

    it('derives once for concurrent decrypts with the same salt', async () => {
        let cipher = await encryption('pw', ITERATIONS),
            other = await encryption('pw', ITERATIONS),
            content = await other.encrypt('shared'),
            spy = vi.spyOn(crypto.subtle, 'deriveKey');

        expect(await Promise.all(Array.from({ length: 10 }, () => cipher.decrypt(content)))).toEqual(Array(10).fill('shared'));
        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy.mock.calls[0][3]).toBe(false);
    });

    it('does not derive for ciphertext of the same instance', async () => {
        let cipher = await encryption('pw', ITERATIONS),
            spy = vi.spyOn(crypto.subtle, 'deriveKey');

        expect(await cipher.decrypt(await cipher.encrypt('own'))).toBe('own');
        expect(spy).not.toHaveBeenCalled();
    });

    it('does not cache a failed derivation', async () => {
        let cipher = await encryption('pw', ITERATIONS),
            other = await encryption('pw', ITERATIONS),
            content = await other.encrypt('retry');

        vi.spyOn(crypto.subtle, 'deriveKey').mockRejectedValueOnce(new Error('transient'));

        await expect(Promise.all([cipher.decrypt(content), cipher.decrypt(content)])).rejects.toThrow(FAILED);
        expect(await cipher.decrypt(content)).toBe('retry');
    });

    it('keeps decrypting when more salts are used than are cached', async () => {
        let cipher = await encryption('pw', ITERATIONS),
            contents = await Promise.all(
                Array.from({ length: 70 }, async (_, i) => (await encryption('pw', ITERATIONS)).encrypt(i))
            );

        for (let round = 0; round < 2; round++) {
            expect(await Promise.all(contents.map((content) => cipher.decrypt(content)))).toEqual(contents.map((_, i) => i));
        }
    });

});
