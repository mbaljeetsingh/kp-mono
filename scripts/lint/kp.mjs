// Rules this repo needs that Oxlint has no built-in for. Loaded by the root
// vite.config.ts as an Oxlint JS plugin, as `kp/<rule>`.
import { definePlugin, defineRule } from 'vite-plus/lint/plugins';

const ERROR_NAME = /[eE]rror$/;

// A query's error is a plain object, though postgrest-js types it as an Error,
// so tsc lets `throw error` through — and 41 of them made every page's
// `instanceof Error` show "Failed". toError is how one is thrown. This was an
// ESLint no-restricted-syntax selector (ThrowStatement > Identifier /
// MemberExpression named *error); Oxlint has no selector rule, so it is spelled
// out here.
const throwToError = defineRule({
  meta: {
    type: 'problem',
    messages: {
      identifier:
        "A query's error is a plain object, not an Error: throw toError(error) from @kp/api.",
      member: "A query's error is a plain object, not an Error: throw toError(…) from @kp/api.",
    },
  },
  create(context) {
    return {
      ThrowStatement(node) {
        const arg = node.argument;
        if (arg.type === 'Identifier' && ERROR_NAME.test(arg.name)) {
          context.report({ node: arg, messageId: 'identifier' });
        } else if (
          arg.type === 'MemberExpression' &&
          arg.property.type === 'Identifier' &&
          ERROR_NAME.test(arg.property.name)
        ) {
          context.report({ node: arg, messageId: 'member' });
        }
      },
    };
  },
});

export default definePlugin({
  meta: { name: 'kp' },
  rules: { 'throw-to-error': throwToError },
});
