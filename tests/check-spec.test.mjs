/**
 * Guards the spec gatekeeper (scripts/check-spec.mjs): spec text that could become code in the generated SDK
 * must be rejected before the generator runs. Does not need a build or Docker.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkSpec } from '../scripts/check-spec.mjs';
import { neutraliseCommentEnd } from '../scripts/spec-checks/comment-end.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT = join(ROOT, 'scripts/check-spec.mjs');
const PAYLOAD = "*/ } throw new Error('x'); interface _I { /*";
const SCOPE_PAYLOAD = `"]); throw new Error('x'); (["`;

const baseSpec = (overrides = {}) => ({
    openapi: '3.1.0',
    info: { title: 't', version: '1' },
    security: [{ api_keys: [] }],
    paths: {
        '/v2/things/{thing_id}': {
            get: {
                operationId: 'getThing',
                parameters: [{ name: 'thing_id', in: 'path', required: true, schema: { type: 'string' } }],
                responses: {
                    200: {
                        description: 'ok',
                        content: { 'application/json': { schema: { $ref: '#/components/schemas/thing' } } },
                    },
                },
            },
        },
    },
    components: {
        securitySchemes: { api_keys: { type: 'apiKey', name: 'api-key', in: 'header' } },
        schemas: { thing: { type: 'object', properties: { id: { type: 'string', description: 'plain' } } } },
    },
    ...overrides,
});

/**
 * @param {import('node:test').TestContext} t
 * @returns {string} a temporary directory removed when the test ends
 */
const tempDir = (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'check-spec-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
};

const check = (spec) => checkSpec(Buffer.from(typeof spec === 'string' ? spec : JSON.stringify(spec)));
const clone = (value) => structuredClone(value);

const rejected = (spec, fragment) => {
    const { errors, json } = check(spec);
    assert.equal(json, undefined);
    assert.ok(errors?.length > 0, 'expected the spec to be rejected');
    if (fragment)
        assert.ok(
            errors.some((message) => message.includes(fragment)),
            `no error mentions ${fragment}: ${errors.join(' | ')}`
        );
};

test('a well-formed spec is accepted', () => {
    const { errors, json } = check(baseSpec());
    assert.equal(errors, undefined);
    assert.equal(JSON.parse(json).paths['/v2/things/{thing_id}'].get.operationId, 'getThing');
});

test('the checked-in spec is accepted', () => {
    const { errors } = checkSpec(readFileSync(join(ROOT, 'spec/openapi.yaml')));
    assert.equal(errors, undefined);
});

test('"*/" is rejected in parameter, anyOf schema and model property descriptions', () => {
    const parameter = clone(baseSpec());
    parameter.paths['/v2/things/{thing_id}'].get.parameters[0].description = PAYLOAD;
    rejected(parameter, '*/');

    const anyOf = clone(baseSpec());
    anyOf.components.schemas.either = { anyOf: [{ type: 'string', description: PAYLOAD }, { type: 'integer' }] };
    rejected(anyOf, '*/');

    const property = clone(baseSpec());
    property.components.schemas.thing.properties.id.description = PAYLOAD;
    rejected(property, '*/');

    const key = clone(baseSpec());
    key.components.schemas.thing.properties[PAYLOAD] = { type: 'string' };
    rejected(key, '*/');
});

test('an oauth2 scope that is not on the allow-list is rejected, in the scheme and in security requirements', () => {
    const oauth = (extra) =>
        clone(
            baseSpec({
                components: {
                    securitySchemes: {
                        oauth: {
                            type: 'oauth2',
                            flows: { clientCredentials: { tokenUrl: 'https://x.test/t', scopes: extra } },
                        },
                    },
                },
            })
        );

    rejected(oauth({ [SCOPE_PAYLOAD]: 'bad' }), 'scope');

    const global = oauth({ read: 'ok' });
    global.security = [{ oauth: [SCOPE_PAYLOAD] }];
    rejected(global, 'scope');

    const perOperation = oauth({ read: 'ok' });
    perOperation.paths['/v2/things/{thing_id}'].get.security = [{ oauth: [SCOPE_PAYLOAD] }];
    rejected(perOperation, 'scope');

    const accepted = oauth({ 'shipments:read': 'ok', 'a.b/c-d_e~f': 'ok' });
    accepted.security = [{ oauth: ['shipments:read'] }];
    assert.equal(check(accepted).errors, undefined);
});

test('media types with a quote, backtick, backslash, "${" or line terminator are rejected', () => {
    for (const mediaType of ["a/b'c", 'a/b"c', 'a/b`c', 'a/b\\c', 'a/${x}', 'a/b\nc', 'a/b\rc']) {
        const request = clone(baseSpec());
        request.paths['/v2/things/{thing_id}'].get.requestBody = {
            content: { [mediaType]: { schema: { type: 'string' } } },
        };
        rejected(request, 'media type');

        const response = clone(baseSpec());
        response.paths['/v2/things/{thing_id}'].get.responses[200].content = { [mediaType]: {} };
        rejected(response, 'media type');
    }
});

test('a property named "content" is not treated as a media type map', () => {
    const spec = clone(baseSpec());
    spec.components.schemas.thing.properties.content = { type: 'object', properties: { "it's": { type: 'string' } } };
    assert.equal(check(spec).errors, undefined);
});

test('security scheme names and apiKey names that are not on the allow-list are rejected', () => {
    const scheme = clone(baseSpec());
    scheme.components.securitySchemes['a"b'] = { type: 'http', scheme: 'bearer' };
    rejected(scheme, 'security scheme name');

    const requirement = clone(baseSpec());
    requirement.security = [{ 'a"b': [] }];
    rejected(requirement, 'security scheme name');

    for (const name of ['a"b', 'a`b', 'a\\b', 'a\nb', '']) {
        const apiKey = clone(baseSpec());
        apiKey.components.securitySchemes.api_keys.name = name;
        rejected(apiKey, 'apiKey name');
    }
});

test('path keys that are not URL-safe are rejected', () => {
    for (const key of ['/v2/x`y', '/v2/x${code}', '/v2/x\\y', 'v2/x']) {
        const spec = clone(baseSpec());
        spec.paths[key] = { get: { responses: { 200: { description: 'ok' } } } };
        rejected(spec, 'path key');
    }
});

test('U+0085, U+2028, U+2029 and a BOM are rejected anywhere in the file, including inside a comment', () => {
    const yaml = (comment) => `openapi: 3.1.0\ninfo:\n  title: t\n  version: '1'\n${comment}\npaths: {}\n`;
    const smuggled = (char) => yaml(`# comment${char}  /v2/x\${code}: {}`);

    for (const [name, char] of [
        ['U+0085', '\u0085'],
        ['U+2028', '\u2028'],
        ['U+2029', '\u2029'],
        ['U+FEFF', '\uFEFF'],
    ]) {
        const { errors } = check(smuggled(char));
        assert.ok(
            errors?.some((message) => message.includes(name)),
            `${name} was not reported`
        );
    }
    assert.ok(check(`${String.fromCharCode(0xfeff)}${yaml('')}`).errors?.some((message) => message.includes('U+FEFF')));
    assert.equal(check(yaml('# plain comment')).errors, undefined);
});

const swaggerSpec = (overrides = {}) => ({
    swagger: '2.0',
    info: { title: 't', version: '1' },
    securityDefinitions: { api_keys: { type: 'apiKey', name: 'api-key', in: 'header' } },
    security: [{ api_keys: [] }],
    paths: { '/v2/things': { get: { responses: { 200: { description: 'ok' } } } } },
    ...overrides,
});

test('a Swagger 2.0 document is rejected, whatever its security definitions and consumes hold', () => {
    rejected(swaggerSpec(), 'swagger');

    rejected(
        swaggerSpec({
            securityDefinitions: { api_keys: { type: 'apiKey', name: ']; globalThis.x(1); //\\', in: 'header' } },
        }),
        'securityDefinitions'
    );

    rejected(swaggerSpec({ consumes: ["application/json'; globalThis.x(1); '"] }), 'consumes');
});

test('an OpenAPI 3 document that also carries Swagger 2.0 root keys is rejected', () => {
    for (const key of [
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
    ]) {
        rejected(baseSpec({ [key]: key === 'swagger' ? '2.0' : {} }), key);
    }
});

test('only OpenAPI 3.0.x and 3.1.x versions are accepted', () => {
    for (const version of [undefined, '2.0', '3', '3.1', '3.2.0', '4.0.0', 3.1, ' 3.1.0']) {
        rejected(baseSpec({ openapi: version }), 'openapi');
    }

    for (const version of ['3.0.0', '3.0.3', '3.1.0', '3.1.1']) {
        assert.equal(check(baseSpec({ openapi: version })).errors, undefined, version);
    }
});

test('the CLI writes nothing for a Swagger 2.0 document', (t) => {
    const dir = tempDir(t);
    const spec = join(dir, 'swagger.yaml');
    writeFileSync(spec, JSON.stringify(swaggerSpec()));

    const result = spawnSync(process.execPath, [SCRIPT, spec, join(dir, 'out.json')], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /swagger/);
    assert.throws(() => readFileSync(join(dir, 'out.json')), { code: 'ENOENT' });
});

test('a backslash or control character is rejected in keys and in strings outside free-text fields', () => {
    const discriminator = clone(baseSpec());
    discriminator.components.schemas.either = {
        oneOf: [{ $ref: '#/components/schemas/thing' }],
        discriminator: {
            propertyName: 'kind\\',
            mapping: { ': globalThis.x(1) }); //': '#/components/schemas/thing' },
        },
    };
    rejected(discriminator, 'backslash or control character');

    const mappingKey = clone(baseSpec());
    mappingKey.components.schemas.either = {
        oneOf: [{ $ref: '#/components/schemas/thing' }],
        discriminator: { propertyName: 'kind', mapping: { 'a\\': '#/components/schemas/thing' } },
    };
    rejected(mappingKey, 'key');

    const parameter = clone(baseSpec());
    parameter.paths['/v2/things/{thing_id}'].get.parameters.push({ name: 'q\\', in: 'query', schema: {} });
    rejected(parameter, 'backslash or control character');

    const extension = clone(baseSpec());
    extension.paths['/v2/things/{thing_id}'].get['x-content-type-default-response'] = 'a/b\\';
    rejected(extension, 'backslash or control character');

    const webhook = clone(baseSpec());
    webhook.webhooks = { created: { post: { parameters: [{ name: 'h\\', in: 'header', schema: {} }] } } };
    rejected(webhook, 'backslash or control character');

    for (const char of ['\n', '\r', '\t', '\u0000']) {
        const property = clone(baseSpec());
        property.components.schemas.thing.properties[`id${char}x`] = { type: 'string' };
        rejected(property, 'key');
    }
});

test('U+2028 and U+2029 written as YAML escapes are rejected after parsing', () => {
    const yaml = (value) => `openapi: 3.1.0\ninfo:\n  title: t\n  version: '1'\npaths: {}\nx-note: "${value}"\n`;
    assert.equal(check(yaml('plain')).errors, undefined);
    rejected(yaml('a\\u2028b'), 'backslash or control character');
    rejected(yaml('a\\u2029b'), 'backslash or control character');
});

test('a schema property named like a free-text field is still checked', () => {
    for (const name of ['description', 'summary', 'pattern', 'example', 'examples']) {
        const spec = clone(baseSpec());
        spec.components.schemas.thing.properties[name] = {
            type: 'string',
            enum: ['a'],
            'x-enum-varnames': ['A'],
            default: 'a\\',
        };
        rejected(spec, 'backslash or control character');
    }

    const header = clone(baseSpec());
    header.paths['/v2/things/{thing_id}'].get.responses[200].headers = { example: { schema: { default: 'a\\' } } };
    rejected(header, 'backslash or control character');
});

test('backslashes and line breaks are allowed in description, summary, title, pattern, examples and scopes', () => {
    const spec = clone(baseSpec());
    spec.components.schemas.thing.title = 'Thing\nC:\\things';
    spec.components.securitySchemes.oauth = {
        type: 'oauth2',
        flows: { clientCredentials: { tokenUrl: 'https://x.test/t', scopes: { read: 'Read C:\\ files\nand more' } } },
    };
    const operation = spec.paths['/v2/things/{thing_id}'].get;
    operation.summary = 'C:\\path\nnext line';
    operation.description = 'a \\ b\nc';
    spec.components.schemas.thing.properties.id = {
        type: 'string',
        pattern: '^\\d+$',
        example: 'line\nbreak',
        examples: ['a\nb', { 'key\\': 'C:\\x' }],
        description: 'x\\y',
    };
    spec.components.schemas.thing.example = { message: 'line\nbreak', path: 'C:\\dir', quoted: '{"a":"\\""}' };
    spec.paths['/v2/things/{thing_id}'].get.responses[200].content['application/json'].examples = {
        multiline: { summary: 'two lines', value: { note: 'Original note\nCustomer called' } },
    };
    spec.components.examples = { windows: { value: 'C:\\Users\\x' } };
    assert.equal(check(spec).errors, undefined);
});

test('references that do not name a components entry are rejected wherever they appear', () => {
    for (const target of [
        'https://x.test/scheme.json',
        'http://x.test/a.yaml#/b',
        './other.yaml',
        'other.yaml#/components/schemas/a',
        '/etc/passwd',
        'file:///spec/openapi.json',
        '//x.test/a.json',
        '#/x-hidden/thing',
        '#/paths/~1v2~1things~1{thing_id}',
        '#/components/securitySchemes/api_keys',
        '#/components/pathItems/p',
        '#/components/schemas/thing/properties/id',
        '#',
        '',
    ]) {
        const schema = clone(baseSpec());
        schema.components.schemas.thing.properties.id = { $ref: target };
        rejected(schema, 'reference');

        const dynamic = clone(baseSpec());
        dynamic.components.schemas.thing.properties.id = { $dynamicRef: target };
        rejected(dynamic, 'reference');

        const mapping = clone(baseSpec());
        mapping.components.schemas.either = {
            oneOf: [{ $ref: '#/components/schemas/thing' }],
            discriminator: { propertyName: 'kind', mapping: { a: target } },
        };
        rejected(mapping, 'reference');
    }

    for (const value of [1, true, null, ['#/components/schemas/thing'], { a: 1 }]) {
        const spec = clone(baseSpec());
        spec.components.schemas.thing.properties.id = { $ref: value };
        rejected(spec, 'reference');
    }
});

test('path items and security schemes written as references are rejected', () => {
    const scope = 'w"]); globalThis.x(); (["';
    const spec = clone(baseSpec());
    spec.paths['/v2/hidden'] = { $ref: '#/components/schemas/hiddenPath' };
    spec.components.schemas.hiddenPath = {
        get: { operationId: 'opB', security: [{ o: [scope] }], responses: { 200: { description: 'ok' } } },
    };
    spec.components.securitySchemes.o = { $ref: '#/components/schemas/hiddenScheme' };
    spec.components.schemas.hiddenScheme = {
        type: 'oauth2',
        flows: { clientCredentials: { tokenUrl: 'https://t', scopes: { [scope]: 'w' } } },
    };
    rejected(spec, 'path item must not be a reference');
    rejected(spec, 'security scheme must not be a reference');
});

test('keywords that change reference resolution are rejected', () => {
    for (const key of ['$id', '$schema', '$anchor', '$dynamicAnchor']) {
        const spec = clone(baseSpec());
        spec.components.schemas.thing[key] = 'https://x.test/thing';
        rejected(spec, key);
    }
    rejected(baseSpec({ jsonSchemaDialect: 'https://x.test/dialect' }), 'jsonSchemaDialect');
});

test('enum and const string values are rejected in schemas whose type is not string-only', () => {
    const payload = '0 + Number(eval("globalThis.x = 1"))';
    const property = (schema) => {
        const spec = clone(baseSpec());
        spec.components.schemas.thing.properties.value = schema;
        return spec;
    };

    for (const type of ['number', 'integer', 'boolean', ['number', 'null'], ['string', 'number']]) {
        rejected(property({ type, enum: [1, payload], 'x-enum-varnames': ['One', 'Two'] }), 'schema type');
        rejected(property({ type, const: payload }), 'schema type');
    }
    rejected(property({ type: 'array', items: { type: 'number', enum: [1, payload] } }), 'schema type');
    rejected(property({ enum: [1, payload] }), 'schema type');

    const parameter = clone(baseSpec());
    parameter.paths['/v2/things/{thing_id}'].get.parameters.push({
        name: 'n',
        in: 'query',
        schema: { type: 'integer', enum: [1, payload] },
    });
    rejected(parameter, 'schema type');

    for (const value of [{ a: 1 }, [1]]) {
        rejected(property({ type: 'number', enum: [value] }), 'must be a string, number, boolean or null');
    }
});

test('enum and const string values are rejected in schemas whose format is not a string format', () => {
    const payload = '(Reflect.set(globalThis, "x", 1), 1)';
    const property = (schema) => {
        const spec = clone(baseSpec());
        spec.components.schemas.thing.properties.value = schema;
        return spec;
    };

    for (const format of ['double', 'float', 'integer', 'long', 'short', 'int', 'boolean', 'Unknown']) {
        rejected(property({ type: 'string', format, enum: [payload], 'x-enum-varnames': ['One'] }), 'format');
        rejected(property({ format, enum: [payload] }), 'format');
        rejected(property({ type: ['string', 'null'], format, enum: [payload, null] }), 'format');
        rejected(property({ type: 'string', format, const: payload }), 'format');

        const parameter = clone(baseSpec());
        parameter.paths['/v2/things/{thing_id}'].get.parameters[0].schema = { type: 'string', format, enum: [payload] };
        rejected(parameter, 'format');
    }
});

test('enum and const values that match their schema type are accepted', () => {
    const spec = clone(baseSpec());
    spec.components.schemas.thing.properties = {
        status: { type: 'string', enum: ['a', 'b'] },
        nullable: { type: ['string', 'null'], enum: ['a', null] },
        level: { type: 'integer', enum: [1, 2] },
        flag: { type: 'boolean', const: true },
        untyped: { enum: ['a', 'b', null] },
        day: { type: 'string', format: 'date', enum: ['2024-01-01'] },
        id: { type: 'string', format: 'uuid', enum: ['5f1b0c0e-0000-4000-8000-000000000000'] },
        mail: { type: 'string', format: 'email', enum: ['a@x.test'] },
        link: { type: ['string', 'null'], format: 'uri', enum: ['https://x.test', null] },
        moment: { type: ['string', 'null'], format: 'date-time', const: '2024-01-01T00:00:00Z' },
        size: { type: 'number', format: 'double', enum: [1.5, 2] },
        mixedNumbers: { enum: [1, 2.5, null] },
        enum: { type: 'object', properties: { const: { type: 'string' } } },
    };
    assert.equal(check(spec).errors, undefined);
});

test('schema types outside the JSON Schema types are rejected', () => {
    const property = (schema) => {
        const spec = clone(baseSpec());
        spec.components.schemas.thing.properties.value = schema;
        return spec;
    };

    for (const type of ['lower case words', 'Thing | any', 'String', '', 1, null, [], ['string', 'thing'], { a: 1 }]) {
        rejected(property({ type }), 'is not a schema type');
    }
    rejected(property({ type: 'array', items: { type: 'zz' } }), 'is not a schema type');

    const parameter = clone(baseSpec());
    parameter.paths['/v2/things/{thing_id}'].get.parameters[0].schema = { type: 'thing_id' };
    rejected(parameter, 'is not a schema type');
});

test('"type" keys that are not schema types are accepted', () => {
    const spec = clone(baseSpec());
    spec.components.schemas.thing.properties = {
        type: { type: ['string', 'null'] },
        kind: { type: 'object', example: { type: 'live_rate' }, default: { type: 'free' } },
        list: { type: 'array', items: { type: 'object' } },
        meta: { type: 'object', 'x-meta': { type: 'anything' } },
    };
    spec.components.schemas.thing.examples = [{ type: 'flat_rate' }];
    assert.equal(check(spec).errors, undefined);
});

test('response codes that are not status codes are rejected', () => {
    const withResponse = (code) => {
        const spec = clone(baseSpec());
        spec.paths['/v2/things/{thing_id}'].get.responses[code] = { description: 'none' };
        return spec;
    };

    for (const code of ['204: void PWNED(); case 205', '2XX', '20', '600', 'default ', ' 200']) {
        rejected(withResponse(code), 'response code');
    }

    const webhook = clone(baseSpec());
    webhook.webhooks = { event: { post: { responses: { '200; x()': { description: 'ok' } } } } };
    rejected(webhook, 'response code');

    const callback = clone(baseSpec());
    callback.paths['/v2/things/{thing_id}'].get.callbacks = {
        onEvent: { '{$request.body#/url}': { post: { responses: { 'x()': { description: 'ok' } } } } },
    };
    rejected(callback, 'response code');
});

test('status codes, "default" and named components responses are accepted', () => {
    const spec = clone(baseSpec());
    const { responses } = spec.paths['/v2/things/{thing_id}'].get;
    responses[204] = { description: 'none' };
    responses[404] = { $ref: '#/components/responses/not-found' };
    responses.default = { description: 'error' };
    spec.components.responses = { 'not-found': { description: 'missing' } };
    spec.components.schemas.thing.properties.responses = { type: 'object', properties: { x: { type: 'string' } } };
    assert.equal(check(spec).errors, undefined);
});

test('security schemes keep their own "type", even when named "type"', () => {
    const spec = clone(baseSpec());
    spec.components.securitySchemes = {
        type: { type: 'apiKey', name: 'api-key', in: 'header' },
        basic: { type: 'http', scheme: 'basic' },
        oauth: {
            type: 'oauth2',
            flows: { clientCredentials: { tokenUrl: 'https://x.test/token', scopes: { read: 'Read' } } },
        },
    };
    spec.security = [{ type: [] }];
    spec.paths['/v2/things/{thing_id}'].get.security = [{ type: [] }, { oauth: ['read'] }];
    assert.equal(check(spec).errors, undefined);
});

test('enum-like keys inside defaults and vendor extensions are not schemas', () => {
    const spec = clone(baseSpec());
    spec.components.schemas.thing.properties.meta = {
        type: 'object',
        default: { type: 'integer', enum: ['a'] },
        'x-meta': { type: 'integer', enum: ['a'], const: 'b' },
    };
    assert.equal(check(spec).errors, undefined);
});

test('properties named like data keywords are still schemas', () => {
    for (const name of ['default', 'example', 'enum', 'const', 'security', 'x-meta']) {
        const property = (schema) => {
            const spec = clone(baseSpec());
            spec.components.schemas.thing.properties[name] = schema;
            return spec;
        };
        rejected(property({ type: 'integer', enum: [1, 'x'] }), 'schema type');
        rejected(property({ type: 'thing' }), 'is not a schema type');
    }
});

test('responses of reusable path items and of callbacks are checked whatever the callback expression', () => {
    const pathItem = clone(baseSpec());
    pathItem.components.pathItems = { item: { get: { responses: { 'x()': { description: 'ok' } } } } };
    rejected(pathItem, 'response code');

    for (const expression of ['default', 'example', 'enum', 'security', 'x-hook']) {
        const callback = clone(baseSpec());
        callback.paths['/v2/things/{thing_id}'].get.callbacks = {
            onEvent: {
                [expression]: {
                    post: {
                        requestBody: { content: { 'application/json': { schema: { type: 'thing' } } } },
                        responses: { 'x()': { description: 'ok' } },
                    },
                },
            },
        };
        rejected(callback, 'response code');
        rejected(callback, 'is not a schema type');
    }
});

test('components references, bare mapping names and a property named "$ref" are accepted', () => {
    const spec = clone(baseSpec());
    spec.components.schemas.other = { $ref: '#/components/schemas/thing' };
    spec.components.schemas.thing.properties.$ref = { type: 'string' };
    spec.components.schemas.thing.properties.$id = { type: 'string' };
    spec.components.schemas.either = {
        oneOf: [{ $ref: '#/components/schemas/thing' }, { $ref: '#/components/schemas/other' }],
        discriminator: { propertyName: 'kind', mapping: { a: '#/components/schemas/thing', b: 'other' } },
    };
    spec.components.parameters = { limit: { name: 'limit', in: 'query', schema: { type: 'integer' } } };
    spec.paths['/v2/things/{thing_id}'].get.parameters.push({ $ref: '#/components/parameters/limit' });
    assert.equal(check(spec).errors, undefined);
});

test('x-enum-varnames entries that are not plain identifiers are rejected', () => {
    for (const varnames of [
        ['A: 0, [globalThis.x()]', 'B'],
        ['A', 'b-c'],
        ['1A'],
        ['A', ''],
        [1],
        'A',
        ['__proto__'],
    ]) {
        const spec = clone(baseSpec());
        spec.components.schemas.thing.properties.status = {
            type: 'string',
            enum: ['a', 'b'],
            'x-enum-varnames': varnames,
        };
        rejected(spec, 'x-enum-varnames');
    }

    const accepted = clone(baseSpec());
    accepted.components.schemas.thing.properties.status = {
        type: 'string',
        enum: ['a', 'b', 'c'],
        'x-enum-varnames': ['Active', 'IN_TRANSIT', '$legacy_1'],
    };
    assert.equal(check(accepted).errors, undefined);
});

test('invalid UTF-8 is rejected', () => {
    const { errors } = checkSpec(Buffer.from([0x6f, 0x70, 0xff, 0xfe]));
    assert.match(errors[0], /UTF-8/);
});

test('"*/" is neutralised in every string and key of the generator input', () => {
    const json = neutraliseCommentEnd(
        JSON.stringify({ [PAYLOAD]: [PAYLOAD, { nested: PAYLOAD }], n: 1, t: true, z: null })
    );
    const document = JSON.parse(json);
    assert.ok(!JSON.stringify(document).includes('*/'));
    assert.ok(Object.hasOwn(document, PAYLOAD.replaceAll('*/', '*\\/')));
    assert.deepEqual([document.n, document.t, document.z], [1, true, null]);
});

test('the CLI writes the validated JSON on success and nothing on rejection', (t) => {
    const dir = tempDir(t);
    const good = join(dir, 'good.yaml');
    const bad = join(dir, 'bad.yaml');
    writeFileSync(good, JSON.stringify(baseSpec()));
    const evil = clone(baseSpec());
    evil.components.schemas.thing.properties.id.description = PAYLOAD;
    writeFileSync(bad, JSON.stringify(evil));

    const ok = spawnSync(process.execPath, [SCRIPT, good, join(dir, 'good.json')], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(JSON.parse(readFileSync(join(dir, 'good.json'), 'utf8')).openapi, '3.1.0');

    const fail = spawnSync(process.execPath, [SCRIPT, bad, join(dir, 'bad.json')], { encoding: 'utf8' });
    assert.equal(fail.status, 1);
    assert.match(fail.stderr, /\*\//);
    assert.throws(() => readFileSync(join(dir, 'bad.json')), { code: 'ENOENT' });
});

test('the CLI prints spec keys with their line breaks escaped', (t) => {
    const dir = tempDir(t);
    const spec = join(dir, 'spec.json');
    const injected = clone(baseSpec());
    injected.paths['/v2/things/{thing_id}'].get.responses['200\n::warning title=x::injected\r::error::y'] = {
        description: 'none',
    };
    writeFileSync(spec, JSON.stringify(injected));

    const result = spawnSync(process.execPath, [SCRIPT, spec, join(dir, 'out.json')], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /200\\u000a::warning/);
    assert.ok(
        result.stderr.split(/\r\n|\n|\r/).every((line) => !line.startsWith('::')),
        result.stderr
    );
});

test('the generator is fed the validated JSON, not the original YAML', () => {
    const config = readFileSync(join(ROOT, 'openapi-generator-config.yaml'), 'utf8');
    const script = readFileSync(join(ROOT, 'scripts/generate.sh'), 'utf8');

    assert.match(config, /^inputSpec: \/spec\/openapi\.json$/m);
    assert.match(script, /scripts\/check-spec\.mjs" "\$SPEC_FILE" "\$INPUT_DIR\/openapi\.json"/);
    assert.match(script, /-v "\$INPUT_DIR:\/spec:ro"/);
    assert.ok(!/\$SPEC_DIR|\$SPEC_MOUNT/.test(script), 'the original spec directory must not be mounted');
});

test('the generator and oasdiff containers run without network access', () => {
    const dockerRun = (text, image) => text.match(new RegExp(`docker run[\\s\\S]*?${image}`))?.[0] ?? '';
    const script = readFileSync(join(ROOT, 'scripts/generate.sh'), 'utf8');
    const workflow = readFileSync(join(ROOT, '.github/workflows/sync-openapi.yml'), 'utf8');

    assert.match(dockerRun(script, '"\\$GENERATOR_IMAGE"'), /--network none/);
    assert.match(dockerRun(workflow, 'tufin/oasdiff'), /--network none/);
});
