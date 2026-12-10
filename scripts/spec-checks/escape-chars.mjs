import { walkSpec } from './spec-walk.mjs';

/**
 * Most spec strings reach the generated code inside a quoted literal written with `{{value}}`, which HTML-escapes
 * quotes: there a backslash is the only way to end the string early, and a line break the only way out of a `//`
 * comment. Values the templates render unquoted (enum values and varnames, response codes, schema types) are
 * guarded by their own checks.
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
 * @param {unknown} node
 * @param {import('./spec-walk.mjs').SpecContext} context
 * @returns {string[]}
 */
function visit(node, context) {
    const errors =
        context.key !== undefined && ESCAPE_CHARS.test(context.key)
            ? [`${context.path}: key contains a backslash or control character`]
            : [];
    if (typeof node !== 'string') {
        return errors;
    }

    const isFreeText = context.isKeyword ? FREE_TEXT_KEYS.has(context.key) : FREE_TEXT_MAPS.has(context.nameMap);
    return !isFreeText && ESCAPE_CHARS.test(node)
        ? [...errors, `${context.path}: backslash or control character in ${JSON.stringify(node.slice(0, 80))}`]
        : errors;
}

/**
 * CHECK: backslashes, control characters and line separators in any key, and in any string outside free text.
 * @param {object} spec the parsed spec
 * @returns {string[]} one message per offending string or key
 */
export function checkEscapeChars(spec) {
    return walkSpec(spec, visit, (context) => context.isKeyword && EXAMPLE_KEYS.has(context.key));
}
