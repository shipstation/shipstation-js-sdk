/**
 * The generator renders each `x-enum-varnames` entry unquoted, as an object key of the generated enum.
 */
export const SAFE_IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

const VARNAMES_KEY = 'x-enum-varnames';

/**
 * Valid identifiers that an object literal does not keep as an own key.
 */
const RESERVED_KEYS = new Set(['__proto__']);

/**
 * CHECK: every `x-enum-varnames` entry is a plain identifier.
 * @param {unknown} node any value of the parsed spec
 * @param {string} path where `node` sits in the spec, used in the messages
 * @returns {string[]} one message per offending entry
 */
export function checkEnumVarnames(node, path = '$') {
    if (node === null || typeof node !== 'object') {
        return [];
    }

    return Object.entries(node).flatMap(([key, value]) => {
        const childPath = `${path}.${key}`;
        if (key !== VARNAMES_KEY) {
            return checkEnumVarnames(value, childPath);
        }

        if (!Array.isArray(value)) {
            return [`${childPath}: must be a list of identifiers`];
        }

        return value.flatMap((name, index) =>
            typeof name === 'string' && SAFE_IDENTIFIER.test(name) && !RESERVED_KEYS.has(name)
                ? []
                : [`${childPath}[${index}]: enum varname ${JSON.stringify(name)} must match ${SAFE_IDENTIFIER}`]
        );
    });
}
