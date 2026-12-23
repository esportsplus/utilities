import { UUID } from './types';


// Browsers only have `crypto.randomUUID` on https pages
function fallback(): string {
    let bytes = crypto.getRandomValues(new Uint8Array(16)),
        hex = '';

    // Version 4 and RFC 9562 variant bits
    bytes[6] = bytes[6] & 0x0F | 0x40;
    bytes[8] = bytes[8] & 0x3F | 0x80;

    for (let i = 0; i < 16; i++) {
        if (i === 4 || i === 6 || i === 8 || i === 10) {
            hex += '-';
        }

        hex += bytes[i].toString(16).padStart(2, '0');
    }

    return hex;
}


export default (crypto.randomUUID ? crypto.randomUUID.bind(crypto) : fallback) as () => UUID;
