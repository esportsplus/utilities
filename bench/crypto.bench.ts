import encryption from '../src/encryption';
import hash from '../src/hash';
import { test } from 'vitest';
import ulid from '../src/ulid';


let cipher = await encryption('password'),
    id = ulid.generate(),
    large = { text: 'x'.repeat(1000000) },
    small = { email: 'jane@example.com', id: 12345, name: 'Jane Doe', tags: ['a', 'b'] },
    largeEncrypted = await cipher.encrypt(large),
    smallEncrypted = await cipher.encrypt(small);


test('encryption', async ({ bench }) => {
    await bench.compare(
        bench('encrypt 100 B', async () => {
            await cipher.encrypt(small);
        }),
        bench('decrypt 100 B', async () => {
            await cipher.decrypt(smallEncrypted);
        }),
        bench('encrypt 1 MB', async () => {
            await cipher.encrypt(large);
        }),
        bench('decrypt 1 MB', async () => {
            await cipher.decrypt(largeEncrypted);
        })
    );
});

test('hash', async ({ bench }) => {
    await bench.compare(
        bench('string', async () => {
            await hash('hello world');
        }),
        bench('object', async () => {
            await hash(small);
        }),
        bench('object with secret', async () => {
            await hash(small, 'secret');
        }),
        bench('1 MB', async () => {
            await hash(large.text);
        })
    );
});

test('ulid', async ({ bench }) => {
    await bench.compare(
        bench('generate', () => {
            ulid.generate();
        }),
        bench('isValid', () => {
            ulid.isValid(id);
        })
    );
});
