import { classifyDocumentLink } from '../core/document-links.ts';
import { createHead, readIcon } from '../core/head.ts';
import { createPhosphorIcon, readerEntityVisuals } from '../core/icons.ts';
import { reportIssue } from '../core/issues.ts';
import type { SharedMapNode } from '../core/shared-navigation.ts';
import { readIslandSource } from '../core/source-text.ts';
import { createToneIcon, isTone, readTone, type Tone } from '../core/tones.ts';
import type { LoadedNavigation } from '../layout/shared-navigation.ts';
import {
	sharedTreeEntries,
	sharedTreeHref,
	subscribeToSharedTreeSource,
} from '../layout/shared-tree-source.ts';
import { openIsland } from './inspector.ts';

/**
 * A tree written as a Markdown list: a status report, a checklist, a breakdown or a map of a page.
 * A leading tone word (`done: Build passes`) gives a node its icon and colour; `[x]` and `[ ]` make
 * a checklist; a link to `#id` jumps to that island. `layout="map"` draws the same list as a
 * left-to-right mind map, which falls back to the outline when narrow.
 */
export class TreeIsland extends HTMLElement {
	private rendering = false;
	private bound = false;
	private unsubscribeSharedSource: (() => void) | undefined;
	private renderedSource: LoadedNavigation | undefined;
	private detailTargets: ReadonlyMap<string, string> | undefined;

	connectedCallback(): void {
		if (this.hasAttribute('data-inspector-content')) return;
		if (this.hasAttribute('navigation') && !this.hasAttribute('data-inspector-copy')) {
			this.connectSharedTree();
			return;
		}
		if (this.hasAttribute('prepared')) {
			this.bindControls();
			return;
		}
		if (this.rendering) return;
		this.rendering = true;
		void this.render();
	}

	disconnectedCallback(): void {
		this.unsubscribeSharedSource?.();
		this.unsubscribeSharedSource = undefined;
	}

	private connectSharedTree(): void {
		const mode = this.getAttribute('navigation');
		if (mode !== 'page' && mode !== 'collection') {
			this.showSharedState('Shared Trees need navigation="page" or navigation="collection".');
			return;
		}
		const hasIndependentSource = Array.from(this.childNodes).some(
			(node): boolean =>
				(node instanceof Text && Boolean(node.data.trim())) ||
				(node instanceof Element && !node.matches('a[slot="details"][hidden]')),
		);
		if (
			!this.hasAttribute('prepared') &&
			!this.querySelector('.ex-tree-state') &&
			hasIndependentSource
		) {
			this.showSharedState('A shared Tree accepts only hidden, local Details links.');
			return;
		}
		this.unsubscribeSharedSource = subscribeToSharedTreeSource(this, (result): void => {
			if (result.kind === 'unavailable') {
				this.showSharedState(result.message);
				return;
			}
			if (result.source === this.renderedSource) return;
			const entries = sharedTreeEntries(result.source, mode);
			if (!entries) {
				this.showSharedState('This page needs exactly one address in the navigation registry.');
				return;
			}
			if (!entries.length) {
				this.showSharedState('No map entries for this view.', false);
				return;
			}
			this.detailTargets ??= this.readSharedDetails();
			this.renderedSource = result.source;
			this.classList.add('ex-tree-shared');
			this.showBranches(this.renderSharedBranches(entries, result.source));
		});
	}

	private showSharedState(message: string, issue = true): void {
		if (issue) reportIssue(this, message);
		const state = this.querySelector(':scope > .ex-tree-state') ?? document.createElement('p');
		state.className = 'ex-tree-state';
		state.textContent = message;
		if (!state.parentElement) this.append(state);
	}

	private readSharedDetails(): ReadonlyMap<string, string> {
		const targets = new Map<string, string>();
		const duplicates = new Set<string>();
		const here = new URL(document.URL);
		for (const declaration of this.querySelectorAll(':scope > a[slot="details"]')) {
			const from = declaration.getAttribute('data-for') ?? '';
			const href = declaration.getAttribute('href') ?? '';
			const source = classifyDocumentLink(from, here);
			const detail = classifyDocumentLink(href, here);
			if (
				!from.startsWith('#') ||
				!href.startsWith('#') ||
				source.kind !== 'local' ||
				detail.kind !== 'local'
			) {
				reportIssue(this, 'Tree Details require local fragments in data-for and href.');
				continue;
			}
			if (targets.has(source.reference) || duplicates.has(source.reference)) {
				reportIssue(this, `Duplicate Tree Details for "#${source.reference}".`);
				targets.delete(source.reference);
				duplicates.add(source.reference);
				continue;
			}
			const target = document.getElementById(detail.reference);
			if (
				!document.getElementById(source.reference) ||
				!target ||
				this.contains(target) ||
				target.contains(this)
			) {
				reportIssue(
					this,
					`Tree Details need existing, independent sections: "${from}" and "${href}".`,
				);
				continue;
			}
			targets.set(source.reference, detail.reference);
		}
		return targets;
	}

	private renderSharedBranches(
		nodes: readonly SharedMapNode[],
		source: LoadedNavigation,
	): HTMLUListElement {
		const list = document.createElement('ul');
		for (const node of nodes) {
			const item = document.createElement('li');
			const row = document.createElement('div');
			row.className = 'ex-tree-node';
			const titleRow = document.createElement('div');
			titleRow.className = 'ex-tree-title-row';
			const icon = createPhosphorIcon(node.icon);
			icon.classList.add('ex-tone-icon', 'ex-tree-subject');
			const title = document.createElement(node.target ? 'a' : 'strong');
			title.textContent = node.title;
			titleRow.append(icon, title);
			if (node.target && title instanceof HTMLAnchorElement) {
				const href = sharedTreeHref(source, node.target);
				title.setAttribute('href', href);
				const detail =
					href.startsWith('#') && node.target.fragment
						? this.detailTargets?.get(node.target.fragment)
						: undefined;
				if (detail) {
					const button = document.createElement('button');
					button.type = 'button';
					button.className = 'ex-icon-button ex-tree-details-button';
					button.dataset['exTreeDetail'] = detail;
					button.setAttribute('aria-label', `Open details for ${node.title}`);
					button.setAttribute('aria-haspopup', 'dialog');
					button.title = 'Details';
					button.append(createPhosphorIcon('article'));
					titleRow.append(button);
				}
			}
			row.append(titleRow);
			if (node.description) {
				const description = document.createElement('p');
				description.className = 'ex-tree-description';
				description.textContent = node.description;
				row.append(description);
			}
			item.append(row);
			if (node.children.length) item.append(this.renderSharedBranches(node.children, source));
			list.append(item);
		}
		return list;
	}

	private async render(): Promise<void> {
		// Comments can append controls while the Markdown module loads, obscuring bare text.
		const source = readIslandSource(this) ?? '';
		const { renderMarkdownContent } = await import('../render/markdown-content.ts');
		const holder = document.createElement('div');
		holder.innerHTML = renderMarkdownContent(source);
		const list = holder.querySelector('ul, ol');
		if (!list) {
			reportIssue(this, 'ex-tree needs a Markdown list: "- item", children indented under it.');
			return;
		}
		this.showBranches(convertList(list));
	}

	private showBranches(branches: HTMLUListElement): void {
		const title = this.getAttribute('title');
		const body = document.createElement('div');
		body.className = 'ex-tree-body';
		if (title) {
			// The title is the root node, so a map grows from it.
			const root = document.createElement('ul');
			const item = document.createElement('li');
			item.className = 'ex-tree-root';
			const label = createHead('div', 'ex-tree-node', {
				tone: readTone(this, undefined),
				icon: readIcon(this),
				title,
			});
			label.querySelector('strong')?.classList.add('ex-tree-label');
			if (branches.children.length) label.prepend(treeDisclosure(title, true));
			item.append(label, branches);
			root.append(item);
			body.append(root);
			this.setAttribute('label', this.getAttribute('label') ?? title);
			this.removeAttribute('title');
		} else body.append(branches);
		const requirementTree = this.hasAttribute('data-design-need');
		this.classList.toggle('ex-requirement-tree', requirementTree);
		this.classList.add('ex-tree-icons');
		for (const row of this.classList.contains('ex-tree-shared')
			? []
			: body.querySelectorAll('.ex-tree-node')) {
			const branch = Boolean(row.parentElement?.querySelector(':scope > ul'));
			const requirement = requirementTree && row.parentElement?.parentElement === branches;
			row.classList.toggle('ex-tree-requirement', requirement);
			if (!row.querySelector('.ex-tone-icon')) {
				const icon = createPhosphorIcon(
					requirement
						? readerEntityVisuals.requirements.icon
						: requirementTree
							? readerEntityVisuals.specification.icon
							: branch
								? 'folder'
								: 'file',
				);
				icon.classList.add('ex-tone-icon', 'ex-tree-subject');
				row.prepend(icon);
			}
			const links = row.querySelectorAll('.ex-tree-go');
			if (links.length) {
				const actions = document.createElement('span');
				actions.className = 'ex-tree-actions';
				actions.append(...links);
				row.append(actions);
			}
		}
		this.replaceChildren(body);
		this.setAttribute('prepared', '');
		this.bindControls();
	}

	private bindControls(): void {
		if (this.bound) return;
		this.bound = true;
		this.addEventListener('click', (event): void => this.handleClick(event));
	}

	private handleClick(event: MouseEvent): void {
		if (!(event.target instanceof Element)) return;
		if (event.target.closest('a') || event.target.closest('ex-tree') !== this) return;
		const detailsButton = event.target.closest<HTMLButtonElement>('button[data-ex-tree-detail]');
		if (detailsButton) {
			const target = document.getElementById(detailsButton.dataset['exTreeDetail'] ?? '');
			if (target && !this.contains(target) && !target.contains(this)) openIsland(target, 'modal');
			else reportIssue(this, 'Tree Details section is unavailable.');
			return;
		}
		const node = event.target.closest('button.ex-tree-disclosure');
		if (node instanceof HTMLElement && this.contains(node)) toggle(node);
	}
}

function toggle(node: HTMLElement): void {
	const open = node.getAttribute('aria-expanded') !== 'true';
	node.setAttribute('aria-expanded', String(open));
	node.closest('li')?.toggleAttribute('data-collapsed', !open);
}

/** The first text in a node: where a leading tone word sits. */
function firstText(element: Element): Text | undefined {
	const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node; node = walker.nextNode())
		if (node instanceof Text && node.data.trim()) return node;
	return undefined;
}

function convertList(list: Element): HTMLUListElement {
	const branches = document.createElement('ul');
	for (const item of Array.from(list.children)) {
		if (item.localName !== 'li') continue;
		const node = document.createElement('li');
		const label = document.createElement('div');
		label.className = 'ex-tree-node';
		const labelContent = document.createElement('div');
		labelContent.className = 'ex-tree-label';
		label.append(labelContent);
		const children: Element[] = [];
		for (const child of Array.from(item.childNodes)) {
			if (child instanceof Element && (child.localName === 'ul' || child.localName === 'ol'))
				children.push(child);
			else labelContent.append(child);
		}
		let tone: Tone | undefined;
		const box = label.querySelector('input[type="checkbox"]');
		if (box instanceof HTMLInputElement) {
			tone = box.checked ? 'done' : 'planned';
			box.remove();
		}
		const text = firstText(label);
		const foldedPrefix =
			children.length > 0 &&
			text &&
			!text.parentElement?.closest('blockquote, code, strong, em, a, del, kbd, samp')
				? /^\s*folded:\s*/.exec(text.data)
				: null;
		if (text && foldedPrefix) text.data = text.data.slice(foldedPrefix[0].length);
		const word = text ? /^\s*([a-z]+):\s*/.exec(text.data) : null;
		if (text && word?.[1] && isTone(word[1])) {
			tone = word[1];
			text.data = text.data.slice(word[0].length);
		}
		if (tone) {
			node.setAttribute('tone', tone);
			label.prepend(createToneIcon(tone));
		}
		for (const original of labelContent.querySelectorAll<HTMLAnchorElement>('a[href]')) {
			const navigation = document.createElement('a');
			navigation.href = original.href;
			navigation.className = 'ex-tree-go';
			navigation.setAttribute('aria-label', `Go to ${original.textContent?.trim() ?? 'target'}`);
			navigation.title = navigation.getAttribute('aria-label') ?? '';
			const destination = classifyDocumentLink(
				original.href,
				new URL(document.URL),
				new URL(document.baseURI),
			);
			navigation.append(
				createPhosphorIcon(
					destination.kind === 'local' ? 'arrow-bend-down-right' : 'arrow-up-right',
				),
			);
			original.replaceWith(...Array.from(original.childNodes));
			label.append(navigation);
		}
		node.append(label);
		const nested = children.map(convertList);
		if (nested.length > 0) {
			node.toggleAttribute('data-collapsed', Boolean(foldedPrefix));
			label.prepend(treeDisclosure(labelContent.textContent?.trim() ?? 'branch', !foldedPrefix));

			node.append(...nested);
		}
		branches.append(node);
	}
	return branches;
}

function treeDisclosure(label: string, expanded: boolean): HTMLButtonElement {
	const button = document.createElement('button');
	button.type = 'button';
	button.className = 'ex-tree-disclosure ex-icon-button';
	button.setAttribute('aria-expanded', String(expanded));
	button.setAttribute('aria-label', `Toggle ${label}`);
	button.append(createPhosphorIcon('caret-right'));
	return button;
}
