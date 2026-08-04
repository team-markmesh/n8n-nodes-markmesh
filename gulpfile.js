const path = require('path');
const { task, src, dest } = require('gulp');

// n8n loads node icons from the built `dist` tree, and `tsc` only emits
// JavaScript — so the SVGs have to be copied across separately or every
// node renders with the generic fallback icon.
task('build:icons', copyIcons);

function copyIcons() {
	const nodeSource = path.resolve('nodes', '**', '*.{png,svg}');
	const nodeDestination = path.resolve('dist', 'nodes');

	src(nodeSource, { encoding: false }).pipe(dest(nodeDestination));

	const credSource = path.resolve('credentials', '**', '*.{png,svg}');
	const credDestination = path.resolve('dist', 'credentials');

	return src(credSource, { encoding: false, allowEmpty: true }).pipe(dest(credDestination));
}
