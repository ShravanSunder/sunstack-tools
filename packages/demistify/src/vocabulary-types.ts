export type AttributeType =
	| { readonly kind: 'text' }
	| { readonly kind: 'flag' }
	| { readonly kind: 'enum'; readonly values: readonly string[] }
	| { readonly kind: 'number'; readonly min: number; readonly max: number }
	| { readonly kind: 'id' }
	| { readonly kind: 'ids' };

export interface AttributeSpec {
	readonly description: string;
	readonly type: AttributeType;
	readonly required?: boolean;
	/** Missing it is allowed but worth a warning (e.g. a card without a tone has no icon). */
	readonly recommended?: boolean;
}

export interface ElementSpec {
	readonly description: string;
	readonly attributes: Readonly<Record<string, AttributeSpec>>;
	readonly childTag?: string;
	readonly noAuthoredChildren?: true;
	/** Attributes this element gives its direct children (e.g. `span` inside a grid). */
	readonly childAttributes?: Readonly<Record<string, AttributeSpec>>;
	/** The element must sit inside one of these. */
	readonly within?: readonly string[];
	/** Text the element reads from a `<script type="…">` child. */
	readonly source?: 'text/plain' | 'text/markdown';
}

export interface AttributeProblem {
	readonly attribute: string;
	readonly message: string;
	readonly severity?: 'warning';
	/** A safe mechanical repair: rename the attribute and/or replace its value. */
	readonly fix?: { readonly name?: string; readonly value?: string };
}
