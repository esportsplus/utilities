import { describe, expect, it } from 'vitest';

import bps from '~/bps';


// Reference: BigInt arithmetic for every input
function reference(amount: number | string, value: bigint | number | string) {
    value = BigInt(value);

    if (value === 0n) {
        return 0;
    }

    amount = Number(amount);

    if (amount === 0) {
        return 0;
    }

    return Number(BigInt(Math.round(amount * 1_000_000_000)) * value / 10_000n) / 1_000_000_000;
}

function result(fn: () => unknown) {
    try {
        return { value: fn() };
    }
    catch (e) {
        return { message: (e as Error).message, name: (e as Error).name };
    }
}


describe('bps number path', () => {

    it('matches BigInt arithmetic for boundary inputs', () => {
        let amounts = [
                0, -0, 1e-10, -1e-10, 1e-9, -1e-9, 1.5e-9, 0.1, -0.1, 1 / 3, 100, -100, 99.99, 12_345.678_9,
                9_007_199.254740991, 9_007_199.254740992, -9_007_199.254740991, 9_007_200, 1e12, -1e12, 1e300, 5e-324,
                NaN, Infinity, -Infinity, '100', '-0.5', '', 'abc'
            ],
            values = [
                0, -0, 1, -1, 3, 500, -500, 9_999, 10_000, 10_001, 900_719_925_474, 900_719_925_475,
                Number.MAX_SAFE_INTEGER, 2 ** 53, 1e300, 1.5, NaN, Infinity, '500', '1.5', 500n
            ];

        for (let amount of amounts) {
            for (let value of values) {
                expect(result(() => bps(amount, value)), `${amount} at ${value}`).toStrictEqual(result(() => reference(amount, value)));
            }
        }
    });

    it('matches BigInt arithmetic across a spread of amounts', () => {
        let mismatches = 0;

        for (let i = 1; i < 50_000; i++) {
            let amount = (i * 7_919.371) % 9_100_000 * (i % 2 ? 1 : -1),
                value = (i * 31) % 20_001 - 10_000;

            if (!Object.is(bps(amount, value), reference(amount, value))) {
                mismatches++;
            }
        }

        expect(mismatches).toBe(0);
    });

    it('truncates toward zero', () => {
        expect(bps(0.000000003, 5_000)).toBe(0.000000001);
        expect(bps(-0.000000003, 5_000)).toBe(-0.000000001);
    });

    it('never returns -0', () => {
        expect(Object.is(bps(-0.000000001, 1), 0)).toBe(true);
        expect(Object.is(bps(-0, 500), 0)).toBe(true);
        expect(Object.is(bps(5, -0), 0)).toBe(true);
    });

    it('returns 0 at 0 bps for amounts BigInt rejects', () => {
        expect(bps(NaN, 0)).toBe(0);
        expect(bps('abc', 0)).toBe(0);
    });

    it('throws for fractional bps and non-finite amounts', () => {
        expect(() => bps(100, 1.5)).toThrow(RangeError);
        expect(() => bps(NaN, 500)).toThrow(RangeError);
        expect(() => bps(Infinity, 500)).toThrow(RangeError);
    });

});
