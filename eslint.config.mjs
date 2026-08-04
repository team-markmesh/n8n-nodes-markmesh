import communityNodes from '@n8n/eslint-plugin-community-nodes';
import parser from '@typescript-eslint/parser';
import jsoncParser from 'jsonc-eslint-parser';
import n8nNodesBase from 'eslint-plugin-n8n-nodes-base';

// TWO rule sets, and only one of them is the gate.
//
// `@n8n/eslint-plugin-community-nodes` is what
// `npx @n8n/scan-community-package` actually runs, and a package that
// fails it cannot be verified. `eslint-plugin-n8n-nodes-base` is the
// older checklist: still useful for display-name casing, option
// ordering and description punctuation, but it predates the
// verification rules and in places CONTRADICTS them.
//
// v0.2.1 is why this file exists in this shape. It passed
// `npm run lint` and then failed the scanner with 9 errors, because
// local lint was the old plugin only. The rule is now: where the two
// disagree, the verification set wins and the older rule is turned off
// with the reason written down.
//
// ESM (`.mjs`) because the community-nodes plugin ships ESM-only;
// `require()` of it throws ERR_REQUIRE_ESM.

const rulesOf = (name) => n8nNodesBase.configs[name].rules;

// Rules from the OLD plugin that the verification set contradicts.
// Each one here is a direct conflict, not a preference.
const supersededByVerificationRules = {
	// Old: `inputs`/`outputs` must be the string literal `['main']`.
	// New: `@n8n/community-nodes/node-connection-type-literal` requires
	// `NodeConnectionTypes.Main` and rejects the literal. The new rule
	// gates verification, so it wins.
	'n8n-nodes-base/node-class-description-inputs-wrong-regular-node': 'off',
	'n8n-nodes-base/node-class-description-outputs-wrong': 'off',
};

export default [
	{
		ignores: ['dist/**', 'node_modules/**', 'gulpfile.js', 'index.js', '.prettierrc.js'],
	},
	{
		files: ['package.json'],
		languageOptions: { parser: jsoncParser },
		plugins: { 'n8n-nodes-base': n8nNodesBase },
		rules: {
			...rulesOf('community'),
			// Ours is a first-party node for a service we run, not a
			// fork of the starter template.
			'n8n-nodes-base/community-package-json-name-still-default': 'off',
		},
	},
	{
		files: ['credentials/**/*.ts', 'nodes/**/*.ts'],
		languageOptions: {
			parser,
			parserOptions: { sourceType: 'module', extraFileExtensions: ['.json'] },
		},
		plugins: { '@n8n/community-nodes': communityNodes },
		rules: communityNodes.configs.recommended.rules,
	},
	{
		files: ['credentials/**/*.ts'],
		languageOptions: {
			parser,
			parserOptions: { sourceType: 'module', extraFileExtensions: ['.json'] },
		},
		plugins: { 'n8n-nodes-base': n8nNodesBase },
		rules: {
			...rulesOf('credentials'),
			...supersededByVerificationRules,
			// Contradicts `cred-class-field-documentation-url-not-http-url`
			// in the same rule set: one demands a camelCase identifier, the
			// other an https URL, and its autofix rewrote our URL to
			// `httpsMarkmeshComAgents`. Its own description settles it —
			// "Only applicable to nodes in the main repository" — and this
			// is a community package.
			'n8n-nodes-base/cred-class-field-documentation-url-miscased': 'off',
		},
	},
	{
		files: ['nodes/**/*.ts'],
		languageOptions: {
			parser,
			parserOptions: { sourceType: 'module', extraFileExtensions: ['.json'] },
		},
		plugins: { 'n8n-nodes-base': n8nNodesBase },
		rules: {
			...rulesOf('nodes'),
			...supersededByVerificationRules,
		},
	},
];
