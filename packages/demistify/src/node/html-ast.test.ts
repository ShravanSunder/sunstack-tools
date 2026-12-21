import { parse } from 'parse5';
import { expect, test } from 'vitest';

import {
	attributeMap,
	attributeValue,
	childElements,
	descendantElements,
	hasAncestor,
	hasLooseText,
	parentElement,
	textContentOf,
	walkElements,
} from './html-ast.ts';

test('walkElements traverses templates only when includeTemplates is true', (): void => {
	// Arrange
	const document = parse(
		'<section><template><span id="inner">Hi</span></template><p>Out</p></section>',
	);

	// Act
	const withTemplates = Array.from(walkElements(document, true), (element) => element.tagName);
	const withoutTemplates = Array.from(walkElements(document, false), (element) => element.tagName);

	// Assert
	expect(withTemplates).toContain('span');
	expect(withoutTemplates).not.toContain('span');
	expect(withoutTemplates).toContain('p');

	const template = Array.from(walkElements(document)).find(
		(element) => element.tagName === 'template',
	);
	if (!template) throw new Error('Expected template element.');
	expect(Array.from(walkElements(template, true), (element) => element.tagName)).toEqual(['span']);
});

test('attribute, ancestor, text, and loose-text helpers inspect parsed elements', (): void => {
	// Arrange
	const document = parse(
		'<div id="outer" data-role="host"> loose <section><em id="leaf">Hello</em></section></div>',
	);
	const div = Array.from(walkElements(document)).find((element) => element.tagName === 'div');
	if (!div) throw new Error('Expected div element.');
	const section = childElements(div)[0];
	const leaf = descendantElements(div).find((element) => element.tagName === 'em');
	if (!section || !leaf) throw new Error('Expected nested elements.');

	// Act & Assert
	expect(attributeValue(div, 'data-role')).toBe('host');
	expect(attributeValue(div, 'missing')).toBeUndefined();
	expect(attributeMap(div).get('id')).toBe('outer');
	expect(parentElement(leaf)).toBe(section);
	expect(hasAncestor(leaf, ['div'])).toBe(true);
	expect(hasAncestor(leaf, ['article'])).toBe(false);
	expect(textContentOf(div).trim()).toBe('loose Hello');
	expect(hasLooseText(div)).toBe(true);
	expect(hasLooseText(section)).toBe(false);
});
