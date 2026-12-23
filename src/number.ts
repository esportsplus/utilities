// Largest unit rolls over into 4 digits here, grouping rules are left to Intl
const ABBREVIATE_LIMIT = 999.5e12;

// Fixed, locale data differs between engine versions ( 'B' or 'BN' )
const ABBREVIATE_SUFFIXES = ['K', 'M', 'B', 'T'];

const ABBREVIATE_UNITS = [1e3, 1e6, 1e9, 1e12];

const LONG_SUFFIX = /(?<=[BT])N$/;


let formatter: null | Intl.NumberFormat = null,
    suffixes = ['th', 'st', 'nd', 'rd'];


const format = (number: number) => {
    if (formatter === null) {
        formatter = new Intl.NumberFormat('en-GB', {
            notation: 'compact',
            compactDisplay: 'short'
        });
    }

    let value = formatter.format(number);

    return value === 'NaN' ? value : value.toUpperCase().replace(LONG_SUFFIX, '');
};


const abbreviate = (number: number) => {
    // Intl formats -0 as '-0'
    if (!Number.isInteger(number) || Object.is(number, -0)) {
        return format(number);
    }

    let value = Math.abs(number);

    if (value < 1000) {
        return number.toString();
    }

    if (value >= ABBREVIATE_LIMIT) {
        return format(number);
    }

    let i = value < 1e6 ? 0 : value < 1e9 ? 1 : value < 1e12 ? 2 : 3,
        unit = ABBREVIATE_UNITS[i];

    // Compact notation keeps 2 significant digits below 10, otherwise rounds to an integer
    value = value < unit * 10 ? Math.round(value / (unit / 10)) / 10 : Math.round(value / unit);

    if (value === 1000) {
        i++;
        value = 1;
    }

    return (number < 0 ? '-' : '') + value + ABBREVIATE_SUFFIXES[i];
};

const ordinal = (number: number) => {
    let value = number % 100;

    if (value > 20) {
        value %= 10;
    }

    return (value > 0 && value < 4 && suffixes[value]) || suffixes[0];
};


export default { abbreviate, ordinal };
export { abbreviate, ordinal };
