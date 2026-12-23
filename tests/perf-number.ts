import { afterEach, describe, expect, it, vi } from 'vitest';

import number from '~/number';


let formatter = new Intl.NumberFormat('en-GB', {
        notation: 'compact',
        compactDisplay: 'short'
    }),
    suffixes = ['th', 'st', 'nd', 'rd'];


// Reference: uppercase only the compact part of the Intl output, 'bn' and 'tn' are 'B' and 'T'
function abbreviate(value: number) {
    return formatter.formatToParts(value)
        .map(part => part.type === 'compact' ? part.value.toUpperCase().replace(/^([BT])N$/, '$1') : part.value)
        .join('');
}

function ordinal(value: number) {
    let remainder = value % 100;

    return suffixes[(remainder - 20) % 10] || suffixes[remainder] || suffixes[0];
}


describe('abbreviate', () => {

    afterEach(() => {
        vi.restoreAllMocks();
        vi.resetModules();
    });

    it('matches Intl around every rounding and unit boundary', () => {
        for (let unit of [1, 1e3, 1e6, 1e9, 1e12, 1e15]) {
            for (let multiple of [1, 1.05, 1.15, 1.95, 9.5, 9.949, 9.95, 10, 10.5, 99.5, 999, 999.5, 1000]) {
                for (let offset = -2; offset <= 2; offset++) {
                    let value = Math.round(unit * multiple) + offset;

                    expect(number.abbreviate(value)).toBe(abbreviate(value));
                    expect(number.abbreviate(-value)).toBe(abbreviate(-value));
                }
            }
        }
    });

    it('matches Intl for special, fractional and huge values', () => {
        let values = [
            0, -0, NaN, Infinity, -Infinity, 0.5, -0.5, 9.95, 99.95, 999.5, 1_249.99, 1_250.5, 999_499.9,
            5e-324, 1e15, 1e16, 1e21, Number.MAX_SAFE_INTEGER, Number.MAX_VALUE, -Number.MAX_VALUE
        ];

        for (let value of values) {
            expect(number.abbreviate(value)).toBe(abbreviate(value));
        }

        expect(number.abbreviate(-0)).toBe('-0');
        expect(number.abbreviate(NaN)).toBe('NaN');
    });

    it('matches Intl for bigint and string values passed at runtime', () => {
        for (let value of [5n, -1_500n, 10n ** 30n, '1500', 'abc', null, undefined] as unknown as number[]) {
            expect(number.abbreviate(value)).toBe(abbreviate(value));
        }
    });

    it('uses the same unit suffixes on every engine', async () => {
        expect([1e3, 1e6, 1e9, 1e12, 1e15].map(number.abbreviate)).toEqual(['1K', '1M', '1B', '1T', '1000T']);
        expect([1.5e3, 1.5e6, 1.5e9, 1.5e12].map((value) => number.abbreviate(value + 0.5))).toEqual(['1.5K', '1.5M', '1.5B', '1.5T']);

        // Locale data names the units 'B' and 'T' or 'bn' and 'tn'
        for (let suffix of ['B', 'bn', 'T', 'tn']) {
            vi.spyOn(Intl, 'NumberFormat').mockImplementation(function () {
                return { format: () => '1.5' + suffix } as Intl.NumberFormat;
            } as unknown as typeof Intl.NumberFormat);
            vi.resetModules();

            let { abbreviate } = await import('~/number');

            expect(abbreviate(0.5)).toBe('1.5' + suffix[0].toUpperCase());
        }
    });

    it('does not create a formatter for integers below 1000', async () => {
        let spy = vi.spyOn(Intl, 'NumberFormat');

        vi.resetModules();

        let { abbreviate } = await import('~/number');

        expect(abbreviate(999)).toBe('999');
        expect(abbreviate(-5)).toBe('-5');
        expect(spy).not.toHaveBeenCalled();
    });

});


describe('ordinal', () => {

    it('matches the reference for integers, negatives and fractions', () => {
        for (let i = -1_000; i <= 1_000; i++) {
            expect(number.ordinal(i)).toBe(ordinal(i));
            expect(number.ordinal(i + 0.5)).toBe(ordinal(i + 0.5));
        }
    });

    it('returns "th" for non-finite values', () => {
        expect(number.ordinal(NaN)).toBe('th');
        expect(number.ordinal(Infinity)).toBe('th');
    });

});
