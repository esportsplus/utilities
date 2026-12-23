// @see @solana/promises
import { isObject, noop } from '.';
import sleep from './sleep';


type Deferred = {
    reject: (reason?: unknown) => void;
    resolve: (value: unknown) => void;
};

type Tracked = {
    pending?: Set<Deferred>;
    promise?: Promise<unknown>;
    settle?: (deferred: Deferred) => void;
};


// Keys are the values passed to race, values are a record of data containing a
// set of deferreds and whether the value has settled.
let wm = new WeakMap<object, { deferreds: Set<Deferred>; settled: boolean }>();

// Native promises that outlived a race. Later races share the reaction which is already on
// the promise, adding one per race would grow a long-lived promise forever.
let tracked = new WeakMap<Promise<unknown>, Tracked>();


// oxlint-disable-next-line standards/no-object-parameters -- any object with a `then` can race
function addRaceContender(contender: object) {
    let deferreds = new Set<Deferred>(),
        record = { deferreds, settled: false };

    // This call to `then` happens once for the lifetime of the value.
    Promise.resolve(contender).then(
        (value) => {
            for (const { resolve } of deferreds) {
                resolve(value);
            }

            deferreds.clear();
            record.settled = true;
        },
        (err) => {
            for (const { reject } of deferreds) {
                reject(err);
            }

            deferreds.clear();
            record.settled = true;
        },
    );

    return record;
}

// Promises with their own `then` are excluded, sharing a reaction would change how often it
// is called.
function isNativePromise(value: unknown): value is Promise<unknown> {
    return value instanceof Promise && value.then === Promise.prototype.then;
}

function raceContenders(contenders: readonly unknown[], abortSignal?: AbortSignal): Promise<unknown> {
    return new Promise((resolve, reject) => {
        let deferred: Deferred = {
                reject: (reason) => {
                    release();
                    reject(reason);
                },
                resolve: (value) => {
                    release();
                    resolve(value);
                }
            },
            joined: Set<Deferred>[] = [],
            onabort: VoidFunction | undefined,
            records: Tracked[] = [];

        // Executes when any value settles, preventing any of the unresolved values from
        // retaining a reference to the resolved value.
        function release() {
            if (onabort) {
                abortSignal!.removeEventListener('abort', onabort);
                onabort = undefined;
            }

            // The first race of a promise can't be removed from its reaction, only emptied
            deferred.reject = deferred.resolve = noop;

            for (let i = 0, n = joined.length; i < n; i++) {
                joined[i].delete(deferred);
            }

            for (let i = 0, n = records.length; i < n; i++) {
                let record = records[i];

                if (record.settle) {
                    continue;
                }

                record.pending?.delete(deferred);

                // A record pointing back at its own key is slow to garbage collect
                if (record.promise) {
                    if (!tracked.has(record.promise)) {
                        tracked.set(record.promise, record);
                    }

                    record.promise = undefined;
                }
            }

            joined.length = records.length = 0;
        }

        // It's important that the signal comes before the contenders; in the event of an
        // abort, we want to throw even if the result of a contender is ready
        if (abortSignal) {
            onabort = () => {
                Promise.reject(abortSignal.reason).then(deferred.resolve, deferred.reject);
            };

            if (abortSignal.aborted) {
                onabort();
            }
            else {
                abortSignal.addEventListener('abort', onabort, { once: true });
            }
        }

        for (let i = 0, n = contenders.length; i < n; i++) {
            let contender = contenders[i];

            if (isNativePromise(contender)) {
                track(contender, deferred, records);
                continue;
            }

            // Only objects with a `then` can stay pending. It is safe to call
            // `Promise.resolve(contender).then` on other values multiple times because
            // the promise fulfills immediately.
            if (!isObject(contender) || typeof contender.then !== 'function') {
                Promise.resolve(contender).then(deferred.resolve, deferred.reject);
                continue;
            }

            let record = wm.get(contender);

            if (record === undefined) {
                record = addRaceContender(contender);
                wm.set(contender, record);
            }
            // If the value has settled, it is safe to call
            // `Promise.resolve(contender).then` on it.
            else if (record.settled) {
                Promise.resolve(contender).then(deferred.resolve, deferred.reject);
                continue;
            }

            record.deferreds.add(deferred);
            joined.push(record.deferreds);
        }
    });
}

async function raceWithSignal(contenders: readonly unknown[], abortSignal: AbortSignal) {
    return raceContenders([...contenders], abortSignal);
}

function settleTracked(record: Tracked, first: Deferred, settle: (deferred: Deferred) => void) {
    record.settle = settle;
    settle(first);

    if (record.pending) {
        for (let deferred of record.pending) {
            settle(deferred);
        }

        record.pending = undefined;
    }
}

function track(promise: Promise<unknown>, deferred: Deferred, records: Tracked[]) {
    let record = tracked.get(promise);

    if (record === undefined) {
        let created: Tracked = { pending: undefined, promise, settle: undefined };

        // `Promise.resolve` returns native promises as is and wraps subclasses, as `Promise.race` does
        Promise.resolve(promise).then(
            (value) => settleTracked(created, deferred, ({ resolve }) => resolve(value)),
            (err) => settleTracked(created, deferred, ({ reject }) => reject(err))
        );
        records.push(created);
    }
    else if (record.settle) {
        Promise.resolve(promise).then(deferred.resolve, deferred.reject);
    }
    else {
        // The promise may already be settled with its reaction still queued. Joining a tick later
        // keeps ties between settled contenders in contender order, as `Promise.race` does.
        let turn: Promise<unknown> = Promise.resolve();

        // Wrapping a subclass takes two more ticks
        if (promise.constructor !== Promise) {
            turn = turn.then(noop).then(noop);
        }

        void turn.then(() => {
            if (record.settle) {
                record.settle(deferred);
            }
            // Joining after another contender won would never be undone
            else if (deferred.resolve !== noop) {
                (record.pending ??= new Set()).add(deferred);
            }
        });
        records.push(record);
    }
}


/**
 * Returns a new promise that will reject if the abort signal fires before the original promise
 * settles. Resolves or rejects with the value of the original promise otherwise.
 *
 * @example
 * ```ts
 * const result = await getAbortablePromise(
 *     // Resolves or rejects when `fetch` settles.
 *     fetch('https://example.com/json').then(r => r.json()),
 *     // ...unless it takes longer than 5 seconds, after which the `AbortSignal` is triggered.
 *     AbortSignal.timeout(5000),
 * );
 * ```
 */
const host = <T>(promise: Promise<T>, abortSignal?: AbortSignal): Promise<T> => {
    if (!abortSignal) {
        return promise;
    }

    return raceContenders([promise], abortSignal) as Promise<T>;
};

/**
 * An implementation of [`Promise.race`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/race)
 * that causes all of the losing promises to settle. This allows them to be released and garbage
 * collected, preventing memory leaks.
 *
 * Read more here: https://github.com/nodejs/node/issues/17469
 */
host.race = <T extends readonly unknown[] | []>(contenders: T, abortSignal?: AbortSignal): Promise<Awaited<T[number]>> => {
    return (abortSignal ? raceWithSignal(contenders, abortSignal) : raceContenders(contenders)) as Promise<Awaited<T[number]>>;
};

host.retry = async <T>(fn: () => Promise<T>, config: { delay: number, retries: number } | number): Promise<T | null> => {
    let attempts = 1,
        delay = 0;

    if (typeof config === 'number') {
        delay = config;
    }
    else {
        attempts = config.retries + 1;
        delay = config.delay;
    }

    while (attempts) {
        try {
            return await fn();
        }
        catch {
            attempts--;

            if (attempts) {
                await sleep(delay);
            }
        }
    }

    return null;
};


export default host;