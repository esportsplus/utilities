import { createHash, createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';


type Hash = typeof import('~/hash').default;


// Above the size limit of the synchronous path
let long = 'x'.repeat(20000);

let sha256 = (value: string) => createHash('sha256').update(value).digest('hex');


describe.each([
    { getBuiltinModule: true, name: 'node:crypto' },
    { getBuiltinModule: false, name: 'web crypto' }
])('hash performance paths: $name', ({ getBuiltinModule }) => {
    let hash: Hash;

    beforeEach(async () => {
        vi.resetModules();

        if (!getBuiltinModule) {
            vi.spyOn(process, 'getBuiltinModule').mockImplementation(() => undefined as never);
        }

        hash = (await import('~/hash')).default;
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });


    it('matches SHA-256 known answers', async () => {
        expect(await hash('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
        expect(await hash('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
        expect(await hash('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))
            .toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
        expect(await hash('a'.repeat(1000000))).toBe('cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
    });

    it('matches RFC 4231 HMAC known answers', async () => {
        // Cases 1 and 2, the others use keys or data which are not valid UTF-8
        expect(await hash('Hi There', '\x0b'.repeat(20))).toBe('b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7');
        expect(await hash('what do ya want for nothing?', 'Jefe')).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
    });

    it('hashes the same around the size limit', async () => {
        for (let size of [16383, 16384, 16385]) {
            let value = 'é'.repeat(size);

            expect(await hash(value)).toBe(sha256(value));
            expect(await hash(value, 'key')).toBe(createHmac('sha256', 'key').update(value).digest('hex'));
        }
    });

    it('replaces lone surrogates like TextEncoder', async () => {
        expect(await hash('a\ud800b')).toBe(sha256('a\ufffdb'));
        expect(await hash('a', '\udc00')).toBe(createHmac('sha256', '\ufffd').update('a').digest('hex'));
    });

    it('keeps the canonical form of values JSON has no representation for', async () => {
        let sparse = [1, , 3];

        expect(await hash(() => {})).toBe(sha256(''));
        expect(await hash(undefined)).toBe(sha256('undefined'));
        expect(await hash(NaN)).toBe(sha256('null'));
        expect(await hash(-0)).toBe(sha256('0'));
        expect(await hash(sparse)).toBe(sha256('[1,undefined,3]'));
        expect(await hash({ b: () => {}, a: undefined })).toBe(sha256('{"a":undefined,"b":undefined}'));
        expect(await hash({ toJSON: () => 1 })).toBe(sha256('{"toJSON":undefined}'));
    });

    it('tells builtin objects apart', async () => {
        let values = [
                {}, 's', Symbol('s'), Symbol('t'), new Date(0), new Date(1), new Date(NaN), /a/, /a/i,
                new Map(), new Map([['a', 1]]), new Map([['a', 2]]), new Map([[1, 'a']]),
                new Set(), new Set([1]), new Set([2]), new Set(['1']), new Set([[1, 2]]), new Set([1, 2]),
                new Error('a'), new Error('b'), new TypeError('a'), Object.assign(new Error('a'), { code: 1 }),
                new URL('https://a.b'), new URL('https://a.b/c'), new URLSearchParams('a=1'), new URLSearchParams('a=2'),
                new ArrayBuffer(1), new ArrayBuffer(2), new Uint8Array([1]).buffer, new DataView(new ArrayBuffer(1)), new DataView(new ArrayBuffer(2)),
                new DataView(new Uint8Array([1, 2, 3]).buffer, 1, 1)
            ],
            hashes = await Promise.all([...values, ...values.map((value) => ({ value }))].map((value) => hash(value)));

        expect(new Set(hashes).size).toBe(values.length * 2);
        expect(await hash(new Date(5))).toBe(await hash(new Date(5)));
        expect(await hash(/a/g)).toBe(await hash(/a/g));
        expect(await hash(new Error('a'))).toBe(await hash(new Error('a')));
        expect(await hash(new URL('https://a.b'))).toBe(await hash(new URL('https://a.b')));
    });

    it('ignores the order of map entries and set items', async () => {
        expect(await hash(new Map<unknown, unknown>([['a', 1], ['b', { d: 1, c: 2 }]]))).toBe(await hash(new Map<unknown, unknown>([['b', { c: 2, d: 1 }], ['a', 1]])));
        expect(await hash(new Set([1, 2, 'x']))).toBe(await hash(new Set(['x', 2, 1])));
    });

    it('hashes class instances and objects without a prototype by their keys', async () => {
        class Point {
            x = 1;
        }

        expect(await hash(new Point())).toBe(sha256('{"x":1}'));
        expect(await hash(Object.assign(Object.create(null), { x: 1 }))).toBe(sha256('{"x":1}'));
    });

    it('rejects values that can not be serialized', async () => {
        let cyclic: Record<string, unknown> = {};

        cyclic.self = cyclic;

        await expect(hash(1n)).rejects.toThrow(TypeError);
        await expect(hash(cyclic)).rejects.toThrow(RangeError);
    });

    it('never mixes up secrets across concurrent calls', async () => {
        let results = await Promise.all(
                Array.from({ length: 60 }, (_, i) => hash(i % 2 ? long : 'short', `secret-${i % 3}`))
            );

        for (let i = 0, n = results.length; i < n; i++) {
            expect(results[i]).toBe(
                createHmac('sha256', `secret-${i % 3}`).update(i % 2 ? long : 'short').digest('hex')
            );
        }
    });

    it('imports a repeated secret once', async () => {
        let spy = vi.spyOn(crypto.subtle, 'importKey');

        await hash(long, 'a');
        await hash(long, 'a');

        expect(spy).toHaveBeenCalledTimes(1);

        await hash(long, 'b');

        expect(spy).toHaveBeenCalledTimes(2);
        expect(spy.mock.calls[0][3]).toBe(false);
    });

});


describe('hash performance paths: stubbed node:crypto', () => {

    it('falls back to web crypto when the builtin functions throw', async () => {
        vi.resetModules();

        let spy = vi.spyOn(process, 'getBuiltinModule').mockImplementation(() => ({
                createHmac: () => { throw new Error('not implemented'); },
                hash: () => { throw new Error('not implemented'); }
            }) as never),
            { default: hash } = await import('~/hash');

        expect(await hash('abc')).toBe(sha256('abc'));
        expect(await hash('abc')).toBe(sha256('abc'));
        expect(spy).toHaveBeenCalledTimes(1);

        spy.mockRestore();
    });

});
