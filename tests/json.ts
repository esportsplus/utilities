import { beforeEach, describe, expect, it, vi } from 'vitest';


type Library = typeof import('~/json');


describe('json', () => {
    let json: Library;

    // Finding a bigint is remembered by the module
    beforeEach(async () => {
        vi.resetModules();
        json = await import('~/json');
    });

    it('matches JSON.stringify without bigints', () => {
        for (let value of [undefined, null, 1, NaN, 'a', () => {}, [1, , 2], { a: undefined, b: new Date(0) }, new Map(), { toJSON: () => 'x' }]) {
            expect(json.stringify(value)).toBe(JSON.stringify(value));
            expect(json.stringify(value, 2)).toBe(JSON.stringify(value, null, 2));
        }
    });

    it('writes bigints as strings', () => {
        for (let i = 0; i < 2; i++) {
            expect(json.stringify(1n)).toBe('"1"');
            expect(json.stringify({ a: 1n, b: [2n, { c: 3n }], d: 4 })).toBe('{"a":"1","b":["2",{"c":"3"}],"d":4}');
            expect(json.stringify({ a: 1n }, '\t')).toBe('{\n\t"a": "1"\n}');
            expect(json.stringify({ toJSON: () => 5n })).toBe('"5"');
            expect(json.stringify({ a: 1 })).toBe('{"a":1}');
        }
    });

    it('throws errors that are not about bigints', () => {
        let cyclic: Record<string, unknown> = { a: 1n };

        cyclic.self = cyclic;

        for (let i = 0; i < 2; i++) {
            expect(() => json.stringify(cyclic)).toThrow('circular');
            expect(() => json.stringify({ toJSON() { throw new Error('custom'); } })).toThrow('custom');
        }
    });

    it('serializes once per call after the first bigint', () => {
        let calls = 0,
            value = { a: 1n, get b() { return ++calls; } };

        json.stringify(value);
        calls = 0;

        expect(json.stringify(value)).toBe('{"a":"1","b":1}');
        expect(calls).toBe(1);
    });
});
