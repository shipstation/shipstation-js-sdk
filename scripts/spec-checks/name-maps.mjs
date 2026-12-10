/**
 * Maps whose keys are names chosen by the spec author, not keywords: a property named `enum` or `$ref` is a schema.
 * Shared by the checks that tell keywords from names while walking the whole document.
 */
export const NAME_MAPS = new Set([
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
