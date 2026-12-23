import { afterEach, describe, expect, it, vi } from 'vitest';

import { chunk, omit, pick, request } from '~/index';


describe('chunk', () => {
    it('keeps every item when the size is not a number', () => {
        expect(chunk([1, 2, 3], NaN)).toEqual([[1, 2, 3]]);
        expect(chunk([1, 2, 3], undefined as unknown as number)).toEqual([[1, 2, 3]]);
    });
});


describe('omit and pick', () => {
    let data = JSON.parse('{ "__proto__": { "admin": true }, "a": 1, "b": 2 }') as Record<string, unknown>;

    it('keep a "__proto__" key as data', () => {
        for (let row of [omit(data, ['b']), omit([data], ['b'])[0], pick(data, ['__proto__', 'a']), pick([data], ['__proto__', 'a'])[0]]) {
            expect(Object.getPrototypeOf(row)).toBe(Object.prototype);
            expect((row as Record<string, unknown>).admin).toBeUndefined();
            expect(JSON.stringify(row)).toBe('{"__proto__":{"admin":true},"a":1}');
        }
    });

    it('pick ignores members every object inherits', () => {
        let row: Record<string, unknown> = { a: 1 };

        expect(Object.keys(pick(row, ['__proto__', 'a', 'constructor', 'toString']))).toEqual(['a']);
        expect(pick({ ...row, toString: 'own' }, ['toString'])).toEqual({ toString: 'own' });
        expect(pick(Object.assign(Object.create(null), row) as typeof row, ['a', 'b'])).toEqual({ a: 1 });
    });

    it('pick reads getters of a class', () => {
        class User {
            get name() {
                return 'name';
            }
        }

        expect(pick(new User() as unknown as Record<string, unknown>, ['name'])).toEqual({ name: 'name' });
    });
});


describe('request', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('does not change the options it receives', async () => {
        let body = { a: 1 },
            fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}')),
            headers = { 'X-Test': '1' },
            options = Object.freeze({ body, headers: Object.freeze(headers), method: 'POST' as const });

        vi.stubGlobal('fetch', fetch);

        await request('https://example.com', options);
        await request('https://example.com', options);

        expect(options).toStrictEqual({ body: { a: 1 }, headers: { 'X-Test': '1' }, method: 'POST' });

        for (let [, init] of fetch.mock.calls) {
            expect(init.body).toBe('{"a":1}');
            expect(init.headers).toEqual({ 'Content-Type': 'application/json', 'X-Test': '1' });
        }
    });
});
