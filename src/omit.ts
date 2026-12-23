import { defineProperty, isArray } from '.';


// Key counts above which building a Set costs less than repeated 'indexOf' scans
const LOOKUP_THRESHOLD_OBJECT = 32;

const LOOKUP_THRESHOLD_ROWS = 8;


type Response<T, K extends keyof T> =
    T extends unknown[] | ReadonlyArray<unknown>
        ? Without<T[number], K>[]
        : Without<T, K>;

// Key remapping instead of Omit: Omit collapses types with index signatures to the index signature alone
type Without<T, K extends PropertyKey> = {
    [P in keyof T as P extends K ? never : P]: T[P];
};


function exclude(data: unknown, keys: readonly PropertyKey[], lookup: null | Set<PropertyKey>) {
    if (isArray(data)) {
        let rows: unknown[] = [];

        for (let i = 0, n = data.length; i < n; i++) {
            let row = exclude(data[i], keys, lookup);

            if (Object.keys(row).length) {
                rows.push(row);
            }
        }

        return rows;
    }

    let allkeys = Object.keys(data as object),
        row: Record<PropertyKey, unknown> = {};

    for (let i = 0, n = allkeys.length; i < n; i++) {
        let key = allkeys[i];

        if (lookup === null ? keys.indexOf(key) === -1 : !lookup.has(key)) {
            let value = (data as typeof row)[key];

            // Assigning would replace the prototype of the row
            if (key === '__proto__') {
                defineProperty(row, key, { configurable: true, enumerable: true, value, writable: true });
            }
            else {
                row[key] = value;
            }
        }
    }

    return row;
}


export default function omit<T extends Record<PropertyKey, unknown>, K extends keyof T>(
    data: T | Readonly<T> | T[] | ReadonlyArray<T>,
    keys: readonly K[]
): Response<T, K> {
    let lookup = isArray(keys) && keys.length > (isArray(data) ? LOOKUP_THRESHOLD_ROWS : LOOKUP_THRESHOLD_OBJECT)
        ? new Set<PropertyKey>(keys)
        : null;

    return exclude(data, keys, lookup) as Response<T, K>;
};