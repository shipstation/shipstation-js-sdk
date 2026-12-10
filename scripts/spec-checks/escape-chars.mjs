import { NAME_MAPS } from './name-maps.mjs';

/**
 * Most spec strings reach the generated code inside a quoted literal written with `{{value}}`, which HTML-escapes
 * quotes: there a backslash is the only way to end the string early, and a line break the only way out of a `//`
 * comment. Values the templates render unquoted (enum values, enum varnames) are guarded by their own checks.
 */
const ESCAPE_CHARS = /[\\\p{Cc}\p{Zl}\p{Zp}]/u;

/**
 * String fields that the templates only render inside block comments (guarded by comment-end.mjs) or not at all.
 */
const FREE_TEXT_KEYS = new Set(['description', 'summary', 'title', 'pattern']);

/**
 * Example values, which only end up in the generated docs: their whole subtree is free text.
 */
const EXAMPLE_KEYS = new Set(['example', 'examples']);

/**
 * Maps whose keys are checked names but whose values are free text: an OAuth2 scope maps to its description.
 */
const FREE_TEXT_MAPS = new Set(['scopes']);

/**
 * CHECK: backslashes, control characters and line separators in any key, and in any string outside free text.
 * @param {unknown} node any value of the parsed spec
 * @param {string} path where `node` sits in the spec, used in the messages
 * @param {string} [key] key `node` is stored under
 * @param {string} [parentKey] key of the map holding `node`, set when `key` is a name rather than a keyword
 * @returns {string[]} one message per offending string or key
 */
export function checkEscapeChars(node, path = '$', key = undefined, parentKey = undefined) {
    const isKeyword = parentKey === undefined && key !== undefined;

    if (isKeyword && EXAMPLE_KEYS.has(key)) {
        return [];
    }

    if (typeof node === 'string') {
        const isFreeText = isKeyword ? FREE_TEXT_KEYS.has(key) : FREE_TEXT_MAPS.has(parentKey);
        return !isFreeText && ESCAPE_CHARS.test(node)
            ? [`${path}: backslash or control character in ${JSON.stringify(node.slice(0, 80))}`]
            : [];
    }

    if (node === null || typeof node !== 'object') {
        return [];
    }

    const nameMap = isKeyword && NAME_MAPS.has(key) ? key : undefined;
    return Object.entries(node).flatMap(([childKey, value]) => [
        ...(ESCAPE_CHARS.test(childKey) ? [`${path}.${childKey}: key contains a backslash or control character`] : []),
        ...checkEscapeChars(value, `${path}.${childKey}`, childKey, nameMap),
    ]);
}
