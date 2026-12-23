import { test } from 'vitest';

import { stringify } from '../src/json';
import { abbreviate, ordinal } from '../src/number';
import bps from '../src/bps';
import omit from '../src/omit';
import pick from '../src/pick';
import request from '../src/request';
import slugify from '../src/slugify';


function rows(n: number, columns: number) {
    return Array.from({ length: n }, (_, i) => {
        return Object.fromEntries(Array.from({ length: columns }, (_, j) => [`field${j}`, i * j]));
    });
}


let narrow = rows(100, 8),
    wide = rows(100, 60),
    wideKeys = Object.keys(wide[0]).slice(0, 32);


test('bps', async ({ bench }) => {
    await bench.compare(
        bench('number', () => {
            bps(100.25, 500);
        }),
        bench('string', () => {
            bps('100.25', 500);
        }),
        bench('above the safe integer range', () => {
            bps(1e12, 500);
        })
    );
});

test('number', async ({ bench }) => {
    await bench.compare(
        bench('abbreviate: below 1000', () => {
            abbreviate(512);
        }),
        bench('abbreviate: thousands', () => {
            abbreviate(1_500);
        }),
        bench('abbreviate: fraction', () => {
            abbreviate(1_500.5);
        }),
        bench('ordinal', () => {
            ordinal(12);
        })
    );
});

test('omit and pick', async ({ bench }) => {
    await bench.compare(
        bench('omit: object, 2 of 8 keys', () => {
            omit(narrow[0], ['field2', 'field5']);
        }),
        bench('omit: 100 rows, 2 of 8 keys', () => {
            omit(narrow, ['field2', 'field5']);
        }),
        bench('omit: 100 rows, 32 of 60 keys', () => {
            omit(wide, wideKeys);
        }),
        bench('pick: 100 rows, 2 of 8 keys', () => {
            pick(narrow, ['field2', 'field5']);
        })
    );
});

test('strings', async ({ bench }) => {
    await bench.compare(
        bench('request.url: no search', () => {
            request.url('https://example.com/path');
        }),
        bench('request.url: 2 params', () => {
            request.url('https://example.com/path', { a: '1', b: 'hello world' });
        }),
        bench('slugify', () => {
            slugify('Hello World, This Is a Title!');
        }),
        bench('stringify', () => {
            stringify(narrow[0]);
        })
    );
});
