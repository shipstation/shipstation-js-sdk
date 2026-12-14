import { childNameMap, isData, walkSpec } from './spec-walk.mjs';

/**
 * The generator renders enum and const values of a non-string schema unquoted and unescaped, so a string there
 * is emitted as code. It tells a non-string schema by its `type` and also by its `format` (`double`, `int`,
 * `boolean`...). A string value is only allowed where the schema has no format or a string format, and declares
 * a string-only type, or no type and holds nothing but strings (the generator then treats it as a string enum).
 */
const NON_STRING_TYPES = ['number', 'integer', 'boolean'];

/**
 * An allow-list: the generator maps any other format to whatever type it chooses.
 */
const STRING_FORMATS = new Set([
    'date',
    'date-time',
    'time',
    'duration',
    'email',
    'uri',
    'url',
    'uuid',
    'hostname',
    'ipv4',
    'ipv6',
    'password',
    'byte',
    'binary',
]);

const isPrimitive = (value) =>
    value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value);

/**
 * @param {object} schema
 * @param {unknown[]} values the schema's enum and const values
 * @returns {boolean}
 */
function allowsStrings(schema, values) {
    if (Object.hasOwn(schema, 'format') && !STRING_FORMATS.has(schema.format)) {
        return false;
    }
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
            ? [
                  `${valuePath}: string value ${JSON.stringify(value.slice(0, 80))} does not match the schema type or format`,
              ]
            : [];
    });
}

/**
 * CHECK: enum and const values match the type of their schema.
 * @param {object} spec the parsed spec
 * @returns {string[]}
 */
export function checkEnumValues(spec) {
    return walkSpec(
        spec,
        (node, context) =>
            node !== null &&
            typeof node === 'object' &&
            !Array.isArray(node) &&
            childNameMap(context) === undefined &&
            (Array.isArray(node.enum) || Object.hasOwn(node, 'const'))
                ? checkSchema(context.path, node)
                : [],
        isData
    );
}
