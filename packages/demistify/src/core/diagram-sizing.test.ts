import { expect, test } from 'vitest';

import { computeDiagramWidths } from './diagram-sizing.ts';

test('caps inline diagram width at 1x while preserving readableWidth for label zoom', (): void => {
	// Arrange & Act
	const widths = computeDiagramWidths(571.4, [13, 12, 11]);

	// Assert
	expect(widths).toEqual({
		inlineWidth: 572,
		readableWidth: Math.ceil(571.4 * (16 / 11)),
		intrinsicWidth: 572,
	});
});

test('keeps small diagrams at 1x without upscaling past intrinsic width', (): void => {
	// Arrange & Act
	const widths = computeDiagramWidths(154, [13]);

	// Assert
	expect(widths).toEqual({
		inlineWidth: 154,
		readableWidth: Math.ceil(154 * (16 / 13)),
		intrinsicWidth: 154,
	});
});

test('computes smaller readableWidth when every SVG label is already larger than 16px', (): void => {
	// Arrange & Act
	const widths = computeDiagramWidths(800, [20, 18]);

	// Assert
	expect(widths).toEqual({
		inlineWidth: 800,
		readableWidth: Math.ceil(800 * (16 / 18)),
		intrinsicWidth: 800,
	});
});

test('ignores invalid text sizes and rejects non-positive diagram widths', (): void => {
	expect(computeDiagramWidths(400, [0, -5, Number.NaN])).toEqual({
		inlineWidth: 400,
		readableWidth: 400,
		intrinsicWidth: 400,
	});
	expect(computeDiagramWidths(0, [13])).toBeUndefined();
	expect(computeDiagramWidths(-100, [13])).toBeUndefined();
});
