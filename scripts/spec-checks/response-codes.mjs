import { isData, walkSpec } from './spec-walk.mjs';

/**
 * The generator renders an operation's response codes unquoted, as `case {{code}}:` labels. `2XX` ranges and the
 * `x-*` extensions OpenAPI allows there are rejected too: a range becomes `case 2XX:`, which does not compile.
 */
const RESPONSE_CODE = /^(?:[1-5]\d{2}|default)$/;

/**
 * @param {import('./spec-walk.mjs').SpecContext} context
 * @returns {boolean} whether the value is `components.responses`, whose keys are names only used through `$ref`
 */
const isComponentsResponses = ({ parent }) => parent?.key === 'components' && parent.parent?.parent === undefined;

/**
 * CHECK: the keys of every operation's `responses` are status codes or `default`.
 * @param {object} spec the parsed spec
 * @returns {string[]}
 */
export function checkResponseCodes(spec) {
    return walkSpec(
        spec,
        (node, context) =>
            context.isKeyword && context.key === 'responses' && !isComponentsResponses(context)
                ? Object.keys(node ?? {})
                      .filter((code) => !RESPONSE_CODE.test(code))
                      .map(
                          (code) =>
                              `${context.path}: response code ${JSON.stringify(code.slice(0, 80))} must be a status code or "default"`
                      )
                : [],
        isData
    );
}
