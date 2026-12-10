/**
 * The generator resolves references itself, so a reference may only lead to a place the other checks read:
 * one entry of `components`, by name. Anything else (a URL, a file, `#/x-anything`) reaches the generator unchecked.
 */
export const ALLOWED_REFERENCE =
    /^#\/components\/(?:schemas|parameters|responses|requestBodies|headers|examples)\/[A-Za-z0-9._-]+$/;

const REFERENCE_KEYS = new Set(['$ref', '$dynamicRef', '$recursiveRef']);

/**
 * Keywords that change how the generator resolves references or which schema dialect it applies.
 */
const RESOLUTION_KEYS = new Set(['$id', '$schema', '$anchor', '$dynamicAnchor', 'jsonSchemaDialect']);

/**
 * A `discriminator.mapping` value is a reference or a bare schema name.
 */
const SCHEMA_NAME = /^[A-Za-z0-9._-]+$/;

/**
 * @param {string} path
 * @param {unknown} value
 * @returns {string[]}
 */
const checkReference = (path, value) =>
    typeof value === 'string' && ALLOWED_REFERENCE.test(value)
        ? []
        : [`${path}: reference ${JSON.stringify(value)} must match ${ALLOWED_REFERENCE}`];

/**
 * @param {string} path
 * @param {object | undefined} mapping
 * @returns {string[]}
 */
const checkMapping = (path, mapping) =>
    Object.entries(mapping ?? {}).flatMap(([name, target]) =>
        typeof target === 'string' && SCHEMA_NAME.test(target) ? [] : checkReference(`${path}.${name}`, target)
    );

/**
 * @param {unknown} node any value of the parsed spec
 * @param {string} path where `node` sits in the spec, used in the messages
 * @returns {string[]}
 */
function walk(node, path) {
    if (node === null || typeof node !== 'object') {
        return [];
    }

    return Object.entries(node).flatMap(([key, value]) => {
        const childPath = `${path}.${key}`;
        return [
            ...(REFERENCE_KEYS.has(key) && typeof value !== 'object' ? checkReference(childPath, value) : []),
            ...(RESOLUTION_KEYS.has(key) && typeof value !== 'object' ? [`${childPath}: keyword is not allowed`] : []),
            ...(key === 'discriminator' ? checkMapping(`${childPath}.mapping`, value?.mapping) : []),
            ...walk(value, childPath),
        ];
    });
}

/**
 * Path items and security schemes must be written in place: checkSecurity and checkMediaTypes only read them there.
 * @param {object} spec
 * @returns {string[]}
 */
const checkInlineOnly = (spec) => [
    ...Object.entries(spec.paths ?? {})
        .filter(([, pathItem]) => pathItem && Object.hasOwn(pathItem, '$ref'))
        .map(([route]) => `paths.${route}: path item must not be a reference`),
    ...Object.entries(spec.components?.securitySchemes ?? {})
        .filter(([, scheme]) => scheme && Object.hasOwn(scheme, '$ref'))
        .map(([name]) => `components.securitySchemes.${name}: security scheme must not be a reference`),
];

/**
 * CHECK: references and resolution keywords.
 * @param {object} spec the parsed spec
 * @returns {string[]}
 */
export function checkReferences(spec) {
    return [...walk(spec, '$'), ...checkInlineOnly(spec)];
}
