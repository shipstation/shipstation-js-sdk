import { walkSpec } from './spec-walk.mjs';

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
 * @param {unknown} node
 * @param {import('./spec-walk.mjs').SpecContext} context
 * @returns {string[]}
 */
function visit(node, { path, key, isKeyword }) {
    if (!isKeyword) {
        return [];
    }
    if (REFERENCE_KEYS.has(key)) {
        return checkReference(path, node);
    }
    if (RESOLUTION_KEYS.has(key)) {
        return [`${path}: keyword is not allowed`];
    }
    return key === 'discriminator' ? checkMapping(`${path}.mapping`, node?.mapping) : [];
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
    return [...walkSpec(spec, visit), ...checkInlineOnly(spec)];
}
