import { describe, expect, it } from 'vitest';

import omit from '~/omit';


type Row = Record<PropertyKey, unknown>;


// Enough unrelated keys to pass both lookup thresholds
const PADDING = Array.from({ length: 40 }, (_, i) => `padding${i}`);


describe('omit with many keys', () => {

    it.each([
        ['few keys', []],
        ['many keys', PADDING]
    ])('%s: same result for objects and rows', (_, padding) => {
        let data: Row = { a: 1, b: undefined, c: null, d: { e: 1 } },
            keys = ['b', ...padding, 'd'];

        expect(omit(data, keys)).toStrictEqual({ a: 1, c: null });
        expect(omit([data, { b: 1 }, data], keys)).toStrictEqual([{ a: 1, c: null }, { a: 1, c: null }]);
    });

    it('keeps insertion order', () => {
        let data = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`key${59 - i}`, i])),
            keys = Object.keys(data).filter((_, i) => i % 3 === 0);

        expect(Object.keys(omit(data, keys))).toStrictEqual(Object.keys(data).filter((_, i) => i % 3 !== 0));
    });

    it('never matches numeric keys against property names', () => {
        let data: Row = { 0: 'a', 1: 'b' };

        expect(omit(data, [0, ...PADDING])).toStrictEqual({ 0: 'a', 1: 'b' });
        expect(omit([data], [0, ...PADDING])).toStrictEqual([{ 0: 'a', 1: 'b' }]);
        expect(omit([data], ['0', ...PADDING])).toStrictEqual([{ 1: 'b' }]);
    });

    it('ignores symbol, inherited and non-enumerable properties', () => {
        let data: Row = Object.create({ inherited: 1 });

        data.a = 1;
        data[Symbol('b')] = 2;
        Object.defineProperty(data, 'hidden', { value: 3 });

        expect(Reflect.ownKeys(omit([data], [...PADDING])[0])).toStrictEqual(['a']);
    });

    it('does not run getters of omitted keys', () => {
        let calls = 0,
            data = {
                get a() {
                    return ++calls;
                },
                get b() {
                    return ++calls;
                }
            } as Row;

        expect(omit([data], ['a', ...PADDING])).toStrictEqual([{ b: 1 }]);
        expect(calls).toBe(1);
    });

    it('filters nested arrays and drops empty ones', () => {
        let data = [[{ a: 1, b: 2 }, { a: 1 }], [{ a: 1 }]] as unknown as Row[];

        expect(omit(data, ['a', ...PADDING])).toStrictEqual([[{ b: 2 }]]);
    });

    it('omits a "__proto__" key', () => {
        let data = JSON.parse('{ "__proto__": { "x": 1 }, "a": 1 }') as Row;

        expect(Object.getPrototypeOf(omit(data, ['__proto__', ...PADDING]))).toBe(Object.prototype);
        expect(omit([data], ['__proto__', ...PADDING])).toStrictEqual([{ a: 1 }]);
    });

    it('does not mutate its input', () => {
        let data = Object.freeze([Object.freeze({ a: 1, b: 2 })]),
            keys = Object.freeze(['a', ...PADDING]) as readonly 'a'[];

        expect(omit(data, keys)).toStrictEqual([{ b: 2 }]);
    });

});
