import { childNameMap, isData, walkSpec } from './spec-walk.mjs';

/**
 * The generator emits an unknown `type` as a type name, into type positions and imports.
 */
const SCHEMA_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object', 'null']);

const isSchemaType = (type) => typeof type === 'string' && SCHEMA_TYPES.has(type);

/**
 * @param {string} path
 * @param {unknown} type
 * @returns {string[]}
 */
function checkType(path, type) {
    const valid = Array.isArray(type) ? type.length > 0 && type.every(isSchemaType) : isSchemaType(type);
    return valid ? [] : [`${path}: ${JSON.stringify(type)?.slice(0, 80)} is not a schema type`];
}

/**
 * CHECK: every schema `type` is one of the JSON Schema types, or a list of them. A security scheme has a `type` of
 * its own, guarded by security.mjs.
 * @param {object} spec the parsed spec
 * @returns {string[]}
 */
export function checkSchemaTypes(spec) {
    return walkSpec(
        spec,
        (node, context) =>
            node !== null &&
            typeof node === 'object' &&
            !Array.isArray(node) &&
            childNameMap(context) === undefined &&
            context.nameMap !== 'securitySchemes' &&
            Object.hasOwn(node, 'type')
                ? checkType(`${context.path}.type`, node.type)
                : [],
        isData
    );
}
