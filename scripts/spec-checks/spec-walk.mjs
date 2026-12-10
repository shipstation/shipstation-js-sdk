/**
 * Maps whose keys are names chosen by the spec author, not keywords: a property named `enum` or `$ref` is a schema.
 */
const NAME_MAPS = new Set([
    'properties',
    'patternProperties',
    '$defs',
    'dependentSchemas',
    'schemas',
    'responses',
    'parameters',
    'requestBodies',
    'headers',
    'securitySchemes',
    'links',
    'callbacks',
    'pathItems',
    'content',
    'encoding',
    'mapping',
    'webhooks',
    'paths',
    'variables',
    'scopes',
]);

/**
 * Each callback is itself a map, from runtime expressions to path items.
 */
const CALLBACK = 'callback';

/**
 * Keywords whose value holds no schemas (data, security requirements, vendor extensions): a `type` or `enum` key
 * inside them is not a schema keyword.
 */
const DATA_KEYS = new Set(['example', 'examples', 'default', 'enum', 'const', 'security']);

/**
 * @typedef {object} SpecContext where a value sits in the spec
 * @property {string} path used in the messages
 * @property {string} [key] key the value is stored under; undefined for the root
 * @property {boolean} isKeyword whether `key` is a keyword, not a name inside a name map nor an array index
 * @property {string} [nameMap] the name map `key` is a name of, when it is a name
 * @property {SpecContext} [parent]
 */

/**
 * @param {SpecContext} context
 * @returns {boolean} whether the value holds no schemas, see DATA_KEYS
 */
export const isData = (context) => context.isKeyword && (DATA_KEYS.has(context.key) || context.key.startsWith('x-'));

/**
 * @param {SpecContext} context
 * @returns {string | undefined} the name map the keys of the value are names of, if any
 */
export function childNameMap(context) {
    if (context.isKeyword && NAME_MAPS.has(context.key)) {
        return context.key;
    }
    return context.nameMap === 'callbacks' ? CALLBACK : undefined;
}

/**
 * Visits every value of the spec, keys included, and tells keywords from names. Any key outside a name map is taken
 * as a keyword, so the checks are stricter than OpenAPI where an object holds neither schemas nor names: a `type`
 * inside `xml`, `externalDocs` or a link is checked as a schema type.
 * @param {unknown} spec the parsed spec
 * @param {(node: unknown, context: SpecContext) => string[]} visit messages for one value
 * @param {(context: SpecContext) => boolean} [skip] whether to leave a value and everything under it out
 * @returns {string[]}
 */
export function walkSpec(spec, visit, skip = () => false) {
    const walk = (node, context) => {
        if (skip(context)) {
            return [];
        }
        const own = visit(node, context);
        if (node === null || typeof node !== 'object') {
            return own;
        }

        const nameMap = childNameMap(context);
        return [
            ...own,
            ...Object.entries(node).flatMap(([key, value]) =>
                walk(value, {
                    path: `${context.path}.${key}`,
                    key,
                    isKeyword: nameMap === undefined && !Array.isArray(node),
                    nameMap,
                    parent: context,
                })
            ),
        ];
    };

    return walk(spec, { path: '$', isKeyword: false });
}
