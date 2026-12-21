import { sectionHolds } from './core/section-routing.ts';
import type { AttributeSpec, ElementSpec } from './vocabulary-types.ts';

interface SectionAttributes {
	readonly icon: AttributeSpec;
	readonly tone: AttributeSpec;
	readonly series: AttributeSpec;
}

/** Reuse the canonical shared attribute definitions without a runtime import cycle. */
export function sectionElementVocabulary(
	shared: SectionAttributes,
): Readonly<Record<string, ElementSpec>> {
	return {
		'ex-map': {
			description:
				'One authored Tree in the shared non-modal Map rail, mutually exclusive with Comments.',
			attributes: {
				for: {
					description: 'Id of the original page scope whose sections the Map names.',
					type: { kind: 'id' },
					required: true,
				},
			},
		},
		'ex-section': {
			description:
				'An empty declaration. Put content in a separate ex-section-item, never inside ex-section.',
			noAuthoredChildren: true,
			attributes: {
				id: {
					description: 'Stable section target for Map.',
					type: { kind: 'text' },
					required: true,
				},
				title: {
					description: 'The authored section name, without a count.',
					type: { kind: 'text' },
					required: true,
				},
				icon: shared.icon,
				tone: shared.tone,
				series: shared.series,
				holds: {
					description: 'Collects record items in this state.',
					type: { kind: 'enum', values: sectionHolds },
				},
			},
		},
		'ex-section-item': {
			description:
				'Content belonging to a section. Use exactly one record or section attribute, outside all ex-section and ex-section-item elements.',
			attributes: {
				record: {
					description:
						'Decision or assumption ID that routes this item. Use a single native ex-choice for a choice, or direct authored prose for a ruling or assumption.',
					type: { kind: 'text' },
				},
				section: {
					description: 'ID of an ordinary section that receives this item.',
					type: { kind: 'text' },
				},
			},
		},
	};
}
