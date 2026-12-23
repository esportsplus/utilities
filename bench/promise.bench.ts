import promise from '../src/promise';
import { test } from 'vitest';


let never = new Promise(() => {}),
    { signal } = new AbortController();


test('promise', async ({ bench }) => {
    await bench.compare(
        bench('race, long-lived promise', async () => {
            await promise.race([never, Promise.resolve(1)]);
        }),
        bench('race, new promises', async () => {
            await promise.race([new Promise(() => {}), Promise.resolve(1)]);
        }),
        bench('abortable, long-lived signal', async () => {
            await promise(Promise.resolve(1), signal);
        })
    );
});
