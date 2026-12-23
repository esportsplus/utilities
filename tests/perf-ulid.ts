import { afterEach, describe, expect, it, vi } from 'vitest';


const ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';


// Reference implementation, one bit at a time
function encode(bytes: number[]) {
    let bits = bytes.map((byte) => byte.toString(2).padStart(8, '0')).join('');

    return bits.replace(/.{5}/g, (group) => ENCODING[parseInt(group, 2)]);
}

async function load() {
    vi.resetModules();

    return (await import('~/ulid')).default;
}


describe('ulid performance paths', () => {

    afterEach(() => {
        vi.restoreAllMocks();
    });


    it('gives every id its own 80 random bits, across pool refills', async () => {
        let filled: number[] = [],
            random = crypto.getRandomValues.bind(crypto),
            ulid = await load();

        vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
            random(array);
            filled.push(...(array as Uint8Array));

            return array;
        });

        for (let i = 0; i < 1000; i++) {
            let id = ulid.generate(0);

            expect(id).toBe('0000000000' + encode(filled.slice(i * 10, i * 10 + 10)));
        }
    });

    it('wipes consumed bytes from the pool', async () => {
        let pool!: Uint8Array,
            random = crypto.getRandomValues.bind(crypto),
            ulid = await load();

        vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
            pool = array as Uint8Array;

            return random(array);
        });

        for (let i = 0; i < 5; i++) {
            ulid.generate();
        }

        expect(pool.subarray(0, 50).every((byte) => byte === 0)).toBe(true);
        expect(pool.subarray(50).some((byte) => byte !== 0)).toBe(true);
    });

    it('does not read random values on import', async () => {
        let spy = vi.spyOn(crypto, 'getRandomValues'),
            ulid = await load();

        expect(spy).not.toHaveBeenCalled();

        ulid.generate();

        expect(spy).toHaveBeenCalledTimes(1);
    });

    it('recovers when a refill throws', async () => {
        let ulid = await load();

        vi.spyOn(crypto, 'getRandomValues').mockImplementationOnce(() => { throw new Error('quota'); });

        expect(() => ulid.generate()).toThrow('quota');

        let a = ulid.generate(0),
            b = ulid.generate(0);

        expect(ulid.isValid(a)).toBe(true);
        expect(a).not.toBe(b);
        expect(a.slice(10)).not.toBe('0'.repeat(16));
    });

    it('never issues an id from an unfilled pool when the first fill throws', async () => {
        let ulid = await load();

        vi.spyOn(crypto, 'getRandomValues').mockImplementationOnce(() => {
            throw new Error('entropy');
        });

        expect(() => ulid.generate()).toThrow('entropy');
        expect(ulid.generate().slice(10)).not.toBe('0'.repeat(16));
    });

    it('ignores what getRandomValues returns', async () => {
        let ulid = await load();

        vi.spyOn(crypto, 'getRandomValues').mockImplementation(((array: Uint8Array) => {
            array.fill(255);
        }) as unknown as typeof crypto.getRandomValues);

        expect(ulid.generate().slice(10)).toBe('Z'.repeat(16));
    });

    it('encodes alternating and repeated timestamps', async () => {
        let ulid = await load();

        for (let [time, prefix] of [
            [0, '0000000000'],
            [0, '0000000000'],
            [1469918176385, '01ARYZ6S41'],
            [31, '000000000Z'],
            [1469918176385, '01ARYZ6S41'],
            [0xFFFFFFFFFFFF, '7ZZZZZZZZZ'],
            [-0, '0000000000']
        ] as const) {
            expect(ulid.generate(time).slice(0, 10)).toBe(prefix);
        }
    });

    it('validates every character code like the encoding', async () => {
        let ulid = await load(),
            valid = new Set(ENCODING + ENCODING.toLowerCase());

        for (let code = 0; code < 1024; code++) {
            let char = String.fromCharCode(code);

            expect(ulid.isValid('0' + char + '0'.repeat(24))).toBe(valid.has(char));
            expect(ulid.isValid('0'.repeat(25) + char)).toBe(valid.has(char));
        }

        expect(ulid.isValid('0'.repeat(25) + '\ud83d')).toBe(false);
        expect(ulid.isValid('0'.repeat(25) + '\uff10')).toBe(false);
    });

});
