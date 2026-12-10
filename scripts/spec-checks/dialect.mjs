/**
 * The other checks only read OpenAPI 3 locations, so a document in any other dialect would skip them.
 */
export const SUPPORTED_VERSION = /^3\.[01]\.\d+$/;

/**
 * Root keys that only exist in Swagger 2.0. In 3.x these live under `components` or inside each operation.
 */
const SWAGGER_ROOT_KEYS = [
    'swagger',
    'host',
    'basePath',
    'schemes',
    'consumes',
    'produces',
    'definitions',
    'parameters',
    'responses',
    'securityDefinitions',
];

/**
 * CHECK: the document is OpenAPI 3.0 or 3.1, with no Swagger 2.0 root keys.
 * @param {object} spec the parsed spec
 * @returns {string[]}
 */
export function checkDialect(spec) {
    const version =
        typeof spec.openapi === 'string' && SUPPORTED_VERSION.test(spec.openapi)
            ? []
            : [`openapi: version ${JSON.stringify(spec.openapi)} must match ${SUPPORTED_VERSION}`];

    const swaggerKeys = SWAGGER_ROOT_KEYS.filter((key) => Object.hasOwn(spec, key)).map(
        (key) => `${key}: Swagger 2.0 root key is not allowed`
    );

    return [...version, ...swaggerKeys];
}
