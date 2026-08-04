const parser = require('@typescript-eslint/parser');
const n8nNodesBase = require('eslint-plugin-n8n-nodes-base');

// n8n's community-node rules are the de-facto submission checklist for
// their verification queue — display-name casing, option ordering,
// description punctuation, credential naming. Running them locally is
// cheaper than finding out in review.
//
// The plugin still ships eslintrc-shaped configs (`env`, `parserOptions`,
// `plugins` as an array), which flat config cannot `extend`. Lifting the
// `rules` map out is the standard migration; the rest of those objects
// is legacy scaffolding this file already provides.
const rulesOf = (name) => n8nNodesBase.configs[name].rules;

module.exports = [
	{
		ignores: ['dist/**', 'node_modules/**', 'gulpfile.js', 'index.js', '.prettierrc.js'],
	},
	{
		files: ['package.json'],
		languageOptions: {
			parser: require('jsonc-eslint-parser'),
		},
		plugins: { 'n8n-nodes-base': n8nNodesBase },
		rules: {
			...rulesOf('community'),
			// Ours is a first-party node for a service we run, not a
			// fork of the starter template.
			'n8n-nodes-base/community-package-json-name-still-default': 'off',
		},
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
		rules: rulesOf('nodes'),
	},
];
