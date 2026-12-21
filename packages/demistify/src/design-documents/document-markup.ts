import { escapeHtml } from '../core/html-text.ts';
import { phosphorIconMarkup } from '../core/icons.ts';

export function safeText(value: string): string {
	return escapeHtml(value);
}

export function icon(name: string): string {
	return phosphorIconMarkup(name);
}

/** Keep keyboard position when a study replaces its rendered content. */
export function restoreDocumentFocusAfterRender(element: HTMLElement): () => void {
	const active = document.activeElement;
	if (!(active instanceof HTMLButtonElement) || !element.contains(active)) return (): void => {};
	const attribute = ['data-frame', 'data-action'].find((name): boolean =>
		active.hasAttribute(name),
	);
	if (!attribute) return (): void => {};
	const identity = active.getAttribute(attribute);
	return (): void => {
		const replacement = [...element.querySelectorAll<HTMLButtonElement>('button')].find(
			(button): boolean => button.getAttribute(attribute) === identity,
		);
		replacement?.focus({ preventScroll: true });
	};
}
