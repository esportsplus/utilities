import { afterEach, describe, expect, it, vi } from 'vitest';


const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;


describe('uuid', () => {
    afterEach(() => {
        vi.resetModules();
        vi.unstubAllGlobals();
    });

    it('returns unique v4 ids', async () => {
        let { uuid } = await import('~/index'),
            ids = Array.from({ length: 1000 }, () => uuid());

        expect(ids.every((id) => V4.test(id))).toBe(true);
        expect(new Set(ids).size).toBe(1000);
    });

    // Plain http pages have no `crypto.randomUUID`
    it('works without crypto.randomUUID', async () => {
        vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
        vi.resetModules();

        let { uuid } = await import('~/index'),
            ids = Array.from({ length: 1000 }, () => uuid());

        expect(ids.every((id) => V4.test(id))).toBe(true);
        expect(new Set(ids).size).toBe(1000);
        expect(new Set(ids.map((id) => id[19]))).toEqual(new Set(['8', '9', 'a', 'b']));
    });

    it('only replaces the version and variant bits of the random bytes', async () => {
        vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(255) });

        let { default: uuid } = await import('~/uuid');

        expect(uuid()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');

        vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.map((_, i) => bytes[i] = i) });

        expect(uuid()).toBe('00010203-0405-4607-8809-0a0b0c0d0e0f');
    });
});
