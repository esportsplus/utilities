import { defineProperty, isArray } from '.';


type Response<T, K extends keyof T> =
    // oxlint-disable-next-line typescript/no-explicit-any -- lets `K` index the rows of an array
    T extends any[] | ReadonlyArray<unknown>
        ? Pick<T[number], K>[]
        : Pick<T, K>;


export default function pick<T extends Record<PropertyKey, unknown>, K extends keyof T>(
    data: T | Readonly<T> | T[] | ReadonlyArray<T>,
    keys: readonly K[]
): Response<T, K> {
    if (isArray(data)) {
        let rows = [];

        for (let i = 0, n = data.length; i < n; i++) {
            let row = pick(data[i], keys);

            if (Object.keys(row).length) {
                rows.push(row);
            }
        }

        return rows as unknown as Response<T, K>;
    }

    let row: Record<PropertyKey, unknown> = {};

    for (let i = 0, n = keys.length; i < n; i++) {
        let key = keys[i];

        // Members every object inherits are not data, others can be getters of a class
        if (!Object.hasOwn(data, key) && (!(key in data) || key in Object.prototype)) {
            continue;
        }

        let value = data[key as keyof typeof data];

        // Assigning would replace the prototype of the row
        if (key === '__proto__') {
            defineProperty(row, key, { configurable: true, enumerable: true, value, writable: true });
        }
        else {
            row[key] = value;
        }
    }

    return row as Response<T, K>;
};
