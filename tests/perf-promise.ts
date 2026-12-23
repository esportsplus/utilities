import { describe, expect, it, vi } from 'vitest';

import promise from '~/promise';


type Listener = Parameters<AbortSignal['addEventListener']>[1];


// Counts reactions registered on a promise. A vitest spy can't be used, it calls `then` itself.
async function countThens(target: Promise<unknown>, run: () => Promise<unknown>) {
    let count = 0,
        original = Promise.prototype.then;

    Promise.prototype.then = function (this: Promise<unknown>, ...args: unknown[]) {
        if (this === target) {
            count++;
        }

        return original.apply(this, args as Parameters<typeof original>);
    } as typeof original;

    try {
        await run();
    }
    finally {
        Promise.prototype.then = original;
    }

    return count;
}

function trackListeners(signal: AbortSignal) {
    let add = signal.addEventListener.bind(signal),
        listeners = new Set<Listener>(),
        remove = signal.removeEventListener.bind(signal);

    signal.addEventListener = (type: string, listener: Listener, options?: AddEventListenerOptions) => {
        listeners.add(listener);
        add(type, listener, options);
    };
    signal.removeEventListener = (type: string, listener: Listener) => {
        listeners.delete(listener);
        remove(type, listener);
    };

    return listeners;
}


describe('promise performance paths', () => {

    describe('race() with long-lived promises', () => {

        it('adds one reaction to a promise that outlives many races', async () => {
            let never = new Promise(() => {}),
                count = await countThens(never, async () => {
                    for (let i = 0; i < 50; i++) {
                        expect(await promise.race([never, Promise.resolve(i)])).toBe(i);
                    }
                });

            expect(count).toBe(1);
        });

        it('settles every pending race when the shared promise fulfills', async () => {
            let resolve!: (value: string) => void,
                shared = new Promise<string>((r) => { resolve = r; });

            await promise.race([shared, 1]);

            let races = Array.from({ length: 5 }, () => promise.race([shared, new Promise(() => {})]));

            await Promise.resolve();
            resolve('done');

            expect(await Promise.all(races)).toEqual(Array(5).fill('done'));
            expect(await promise.race([shared, new Promise(() => {})])).toBe('done');
        });

        it('settles every pending race when the shared promise rejects', async () => {
            let error = new Error('shared'),
                reject!: (reason: unknown) => void,
                shared = new Promise<string>((_, r) => { reject = r; });

            await promise.race([shared, 1]);

            let races = Array.from({ length: 5 }, () => promise.race([shared, new Promise(() => {})]));

            reject(error);

            expect((await Promise.allSettled(races)).map((r) => (r as PromiseRejectedResult).reason)).toEqual(Array(5).fill(error));
            await expect(promise.race([shared, new Promise(() => {})])).rejects.toBe(error);
        });

        it('keeps contender order when a shared promise settled just before the race', async () => {
            let resolve!: (value: string) => void,
                shared = new Promise<string>((r) => { resolve = r; });

            await promise.race([shared, 1]);
            resolve('shared');

            // The reaction on `shared` is queued, but has not run
            let first = promise.race([Promise.resolve('other'), shared]),
                second = promise.race([shared, Promise.resolve('other')]);

            expect(await first).toBe('other');
            expect(await second).toBe('shared');
        });

        it('accepts the same promise more than once', async () => {
            let resolve!: (value: string) => void,
                shared = new Promise<string>((r) => { resolve = r; }),
                raced = promise.race([shared, shared]);

            resolve('once');

            expect(await raced).toBe('once');
        });

        it('calls `then` of a class based thenable once per race', async () => {
            let calls = 0;

            class Thenable {
                then(resolve: (value: string) => void) {
                    calls++;
                    resolve('thenable');
                }
            }

            let thenable = new Thenable();

            expect(await promise.race([thenable])).toBe('thenable');
            expect(await promise.race([thenable])).toBe('thenable');
            expect(calls).toBe(2);
        });

        it('calls an overridden `then` once per race', async () => {
            let calls = 0,
                lazy = Promise.resolve('lazy'),
                then = lazy.then.bind(lazy);

            lazy.then = ((...args: Parameters<typeof then>) => {
                calls++;

                return then(...args);
            }) as typeof lazy.then;

            await promise.race([lazy]);
            await promise.race([lazy]);

            expect(calls).toBe(2);
        });

        it('supports promise subclasses', async () => {
            class Sub<T> extends Promise<T> {}

            expect(await promise.race([Sub.resolve('sub'), new Promise(() => {})])).toBe('sub');
            await expect(promise.race([Sub.reject('sub'), new Promise(() => {})])).rejects.toBe('sub');
        });

        it('adds one reaction to a subclass promise that outlives many races', async () => {
            class Sub<T> extends Promise<T> {}

            let resolve!: (value: string) => void,
                shared = new Sub<string>((r) => { resolve = r; }),
                count = await countThens(shared, async () => {
                    for (let i = 0; i < 50; i++) {
                        expect(await promise.race([shared, Promise.resolve(i)])).toBe(i);
                    }
                }),
                raced = promise.race([shared, new Promise(() => {})]);

            expect(count).toBe(1);

            resolve('done');

            expect(await raced).toBe('done');
        });

        it('picks the same winner as Promise.race when an object is shared', async () => {
            let object = { a: 1 },
                value = Promise.resolve('value');

            void promise.race([object]);

            expect(await promise.race([value, object])).toBe('value');
        });

        it('does not keep races that finished before they joined a shared promise', async () => {
            class Sub<T> extends Promise<T> {}

            for (let shared of [new Promise(() => {}), new Sub(() => {})]) {
                let added = 0,
                    original = Set.prototype.add;

                await promise.race([1, shared]);

                // Restored before asserting, the test reporter uses sets itself
                Set.prototype.add = function (value) {
                    added += typeof value?.resolve === 'function' ? 1 : 0;

                    return original.call(this, value);
                };

                try {
                    // The plain value settles the race first
                    await promise.race([1, shared]);
                    await new Promise((resolve) => setTimeout(resolve));
                }
                finally {
                    Set.prototype.add = original;
                }

                expect(added).toBe(0);
            }
        });

        it('ignores changes to the contenders while it runs', async () => {
            let contenders: unknown[] = [Promise.resolve('value'), { a: 1 }],
                raced = promise.race(contenders);

            contenders.push({ b: 2 });
            contenders.shift();

            expect(await raced).toBe('value');
        });

        it('settles in the same tick as Promise.race', async () => {
            async function ticks(race: (contenders: unknown[]) => Promise<unknown>, contenders: () => unknown[]) {
                let count = 0,
                    done = false;

                void race(contenders()).then(() => { done = true; }, () => { done = true; });

                while (!done) {
                    count++;
                    await null;
                }

                return count;
            }

            let never = new Promise(() => {});

            await promise.race([never, 1]);

            for (let contenders of [() => [1], () => [Promise.resolve(1), never], () => [Promise.reject(1)], () => [never, {}, 1]]) {
                expect(await ticks((values) => promise.race(values), contenders)).toBe(await ticks((values) => Promise.race(values), contenders));
            }
        });

    });


    describe('abort listeners', () => {

        it('are removed once the promise wins', async () => {
            let controller = new AbortController(),
                listeners = trackListeners(controller.signal);

            for (let i = 0; i < 10; i++) {
                expect(await promise(Promise.resolve(i), controller.signal)).toBe(i);
                expect(await promise.race([i], controller.signal)).toBe(i);
            }

            await expect(promise(Promise.reject('failed'), controller.signal)).rejects.toBe('failed');

            expect(listeners.size).toBe(0);
        });

        it('stay in place while the race is pending', async () => {
            let controller = new AbortController(),
                listeners = trackListeners(controller.signal),
                raced = promise.race([new Promise(() => {})], controller.signal);

            await new Promise((resolve) => setTimeout(resolve, 5));

            expect(listeners.size).toBe(1);

            controller.abort('stop');

            await expect(raced).rejects.toBe('stop');
        });

        it('an aborted signal wins over a settled promise', async () => {
            await expect(promise(Promise.resolve(1), AbortSignal.abort('first'))).rejects.toBe('first');
            await expect(promise.race([1, Promise.resolve(2)], AbortSignal.abort('first'))).rejects.toBe('first');
        });

        it('a settled promise wins over a later abort', async () => {
            let controller = new AbortController(),
                raced = promise(Promise.resolve('value'), controller.signal);

            controller.abort('late');

            expect(await raced).toBe('value');
        });

    });


    describe('retry()', () => {

        it('does not sleep after the final attempt', async () => {
            vi.useFakeTimers();

            let calls = 0,
                pending = promise.retry(() => {
                    calls++;

                    return Promise.reject(new Error('fail'));
                }, { delay: 100, retries: 2 });

            await vi.advanceTimersByTimeAsync(200);

            expect(vi.getTimerCount()).toBe(0);
            expect(await pending).toBeNull();
            expect(calls).toBe(3);

            vi.useRealTimers();
        });

        it('returns null without calling the function when there are no attempts', async () => {
            let fn = vi.fn(() => Promise.resolve(1));

            expect(await promise.retry(fn, { delay: 0, retries: -1 })).toBeNull();
            expect(fn).not.toHaveBeenCalled();
        });

    });

});
