import { NAME_MAPS } from './name-maps.mjs';

/**
 * The generator renders enum and const values of a non-string schema unquoted and unescaped, so a string there
 * is emitted as code. A string value is only allowed where the schema declares a string-only type, or declares
 * no type and holds nothing but strings (the generator then treats it as a string enum).
 */
const NON_STRING_TYPES = ['number', 'integer', 'boolean'];

const isPrimitive = (value) =>
    value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value);

/**
 * @param {object} schema
 * @param {unknown[]} values the schema's enum and const values
 * @returns {boolean}
 */
function allowsStrings(schema, values) {
    if (schema.type === undefined) {
        return values.every((value) => value === null || typeof value === 'string');
    }
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    return types.includes('string') && !types.some((type) => NON_STRING_TYPES.includes(type));
}

/**
 * @param {string} path
 * @param {object} schema an object holding an `enum` list or a `const`
 * @returns {string[]}
 */
function checkSchema(path, schema) {
    const entries = [
        ...(Array.isArray(schema.enum) ? schema.enum.map((value, index) => [`${path}.enum[${index}]`, value]) : []),
        ...(Object.hasOwn(schema, 'const') ? [[`${path}.const`, schema.const]] : []),
    ];
    const stringsAllowed = allowsStrings(
        schema,
        entries.map(([, value]) => value)
    );

    return entries.flatMap(([valuePath, value]) => {
        if (!isPrimitive(value)) {
            return [
                `${valuePath}: enum or const value ${JSON.stringify(value)} must be a string, number, boolean or null`,
            ];
        }
        return typeof value === 'string' && !stringsAllowed
            ? [`${valuePath}: string value ${JSON.stringify(value.slice(0, 80))} does not match the schema type`]
            : [];
    });
}

/**
 * CHECK: enum and const values match the type of their schema.
 * @param {unknown} node any value of the parsed spec
 * @param {string} path where `node` sits in the spec, used in the messages
 * @param {string} [key] key `node` is stored under
 * @param {boolean} [isName] whether `key` is a name inside a name map rather than a keyword
 * @returns {string[]}
 */
export function checkEnumValues(node, path = '$', key = undefined, isName = false) {
    if (node === null || typeof node !== 'object') {
        return [];
    }

    const isKeyword = !isName && key !== undefined;
    if (isKeyword && (key === 'example' || key === 'examples')) {
        return [];
    }

    const childrenAreNames = isKeyword && NAME_MAPS.has(key);
    const isSchemaLike = !childrenAreNames && !Array.isArray(node);
    const own =
        isSchemaLike && (Array.isArray(node.enum) || Object.hasOwn(node, 'const')) ? checkSchema(path, node) : [];

    return [
        ...own,
        ...Object.entries(node).flatMap(([childKey, value]) =>
            checkEnumValues(value, `${path}.${childKey}`, childKey, childrenAreNames)
        ),
    ];
}
