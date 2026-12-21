export interface DiagramWidths {
	/** Display width capped at 1x intrinsic SVG size so diagram labels never exceed prose. */
	readonly inlineWidth: number;
	/** Width at which the smallest SVG text reaches 16px, used by fullscreen label zoom. */
	readonly readableWidth: number;
	/** Natural SVG width rounded up to whole CSS pixels. */
	readonly intrinsicWidth: number;
}

const targetReadableLabelPx = 16;

/** Compute inline (max 1x) and fullscreen label-zoom widths from an SVG's intrinsic geometry. */
export function computeDiagramWidths(
	intrinsicWidth: number,
	textFontSizes: readonly number[],
): DiagramWidths | undefined {
	if (!Number.isFinite(intrinsicWidth) || intrinsicWidth <= 0) return undefined;
	const intrinsic = Math.ceil(intrinsicWidth);
	let minimumTextSize = Infinity;
	for (const fontSize of textFontSizes) {
		if (Number.isFinite(fontSize) && fontSize > 0)
			minimumTextSize = Math.min(minimumTextSize, fontSize);
	}
	const readableWidth = Number.isFinite(minimumTextSize)
		? Math.ceil(intrinsicWidth * (targetReadableLabelPx / minimumTextSize))
		: intrinsic;
	return {
		inlineWidth: intrinsic,
		readableWidth,
		intrinsicWidth: intrinsic,
	};
}
