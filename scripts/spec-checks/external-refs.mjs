/**
 * The generator resolves references itself: anything outside this document (a URL or a file) would reach it
 * without passing through the gate.
 */
const REFERENCE_KEYS = new Set(['$ref', '$dynamicRef', '$recursiveRef']);

const LOCAL_REFERENCE = /^#(?:\/|$)/;

/**
 * CHECK: references that point outside the document.
 * @param {unknown} node any value of the parsed spec
 * @param {string} path where `node` sits in the spec, used in the messages
 * @returns {string[]} one message per external reference
 */
export function checkExternalRefs(node, path = '$') {
    if (node === null || typeof node !== 'object') {
        return [];
    }

    return Object.entries(node).flatMap(([key, value]) => [
        ...(REFERENCE_KEYS.has(key) && typeof value === 'string' && !LOCAL_REFERENCE.test(value)
            ? [`${path}.${key}: external reference ${JSON.stringify(value.slice(0, 80))} is not allowed`]
            : []),
        ...checkExternalRefs(value, `${path}.${key}`),
    ]);
}
