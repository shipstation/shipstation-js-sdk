/**
 * `{{value}}` in the templates HTML-escapes quotes, so inside a quoted literal a backslash is the only character
 * that can end the string early, and a line break is the only way out of a `//` comment.
 */
const ESCAPE_CHARS = /[\\\p{Cc}\p{Zl}\p{Zp}]/u;

/**
 * String fields that the templates only render inside comments (guarded by comment-end.mjs) or not at all.
 */
const FREE_TEXT_KEYS = new Set(['description', 'summary', 'pattern']);

/**
 * Example values, which only end up in the generated docs: their whole subtree is free text.
 */
const EXAMPLE_KEYS = new Set(['example', 'examples']);

/**
 * Maps whose keys are names chosen by the spec author, not keywords: a property named `description` or `example`
 * is a schema, not free text.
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
 * CHECK: backslashes, control characters and line separators in any key, and in any string outside the free-text fields.
 * @param {unknown} node any value of the parsed spec
 * @param {string} path where `node` sits in the spec, used in the messages
 * @param {string} [key] key `node` is stored under
 * @param {boolean} [isName] whether `key` is a name inside a name map rather than a keyword
 * @returns {string[]} one message per offending string or key
 */
export function checkEscapeChars(node, path = '$', key, isName = false) {
    const isKeyword = !isName && key !== undefined;

    if (isKeyword && EXAMPLE_KEYS.has(key)) {
        return [];
    }

    if (typeof node === 'string') {
        return !(isKeyword && FREE_TEXT_KEYS.has(key)) && ESCAPE_CHARS.test(node)
            ? [`${path}: backslash or control character in ${JSON.stringify(node.slice(0, 80))}`]
            : [];
    }

    if (node === null || typeof node !== 'object') {
        return [];
    }

    const childrenAreNames = isKeyword && NAME_MAPS.has(key);
    return Object.entries(node).flatMap(([childKey, value]) => [
        ...(ESCAPE_CHARS.test(childKey) ? [`${path}.${childKey}: key contains a backslash or control character`] : []),
        ...checkEscapeChars(value, `${path}.${childKey}`, childKey, childrenAreNames),
    ]);
}
