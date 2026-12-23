// Set once a bigint is found. The replacer disables the fast path of engines, so it is only used after that
let bigints = false;

let replacer = (_: string, value: unknown) => {
    if (typeof value === 'bigint') {
        return value.toString();
    }

    return value;
};


const { parse } = JSON;

const stringify = (value: unknown, space?: number | string) => {
    if (bigints) {
        return JSON.stringify(value, replacer, space);
    }

    try {
        return JSON.stringify(value, null, space);
    }
    catch {
        // Throws again unless a bigint was the cause
        let result = JSON.stringify(value, replacer, space);

        bigints = true;

        return result;
    }
};


export { parse, stringify };