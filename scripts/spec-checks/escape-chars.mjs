/**
 * `{{value}}` in the templates HTML-escapes quotes, so inside a quoted literal a backslash is the only character
 * that can end the string early, and a line break is the only way out of a `//` comment.
 */
const ESCAPE_CHARS = /[\\\p{Cc}]/u;

/**
 * String fields that the templates only render inside comments (guarded by comment-end.mjs) or not at all.
 */
const FREE_TEXT_KEYS = new Set(['description', 'summary', 'pattern', 'example']);

/**
 * CHECK: backslashes and control characters in any key, and in any string outside the free-text fields.
 * @param {unknown} node any value of the parsed spec
 * @param {string} path where `node` sits in the spec, used in the messages
 * @param {string} [key] key `node` is stored under
 * @returns {string[]} one message per offending string or key
 */
export function checkEscapeChars(node, path = '$', key = undefined) {
    if (typeof node === 'string') {
        return !FREE_TEXT_KEYS.has(key) && ESCAPE_CHARS.test(node)
            ? [`${path}: backslash or control character in ${JSON.stringify(node.slice(0, 80))}`]
            : [];
    }

    if (node === null || typeof node !== 'object') {
        return [];
    }

    return Object.entries(node).flatMap(([childKey, value]) => [
        ...(ESCAPE_CHARS.test(childKey)
            ? [`${path}: key ${JSON.stringify(childKey.slice(0, 80))} contains a backslash or control character`]
            : []),
        ...checkEscapeChars(value, `${path}.${childKey}`, childKey),
    ]);
}
