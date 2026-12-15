import { reportIssue } from '../core/issues.ts';
import { normalizeIslandText, readIslandSource } from '../core/source-text.ts';
import { assignDiagramFragments } from '../layout/target-resolution.ts';
import { traceDiagram } from '../layout/trace.ts';
import { renderDiagramSvg } from '../render/diagram-client.ts';
import { colorPreparedDiagram } from '../render/diagram-palette.ts';
import { hasGraphEdges } from '../render/graph-source.ts';
import { installIslandInspector, openIsland } from './inspector.ts';

/** Records widths for readable diagrams and for label zoom from a fitted schema. */
function sizeDiagram(owner: HTMLElement): void {
	const svg = owner.querySelector(':scope > svg');
	const width = Number.parseFloat(svg?.getAttribute('width') ?? '');
	if (!(svg instanceof SVGSVGElement) || !(width > 0)) return;
	const preferredWidth = width < 720 ? Math.min(width * 1.25, 720) : width;
	let minimumTextSize = Infinity;
	for (const label of svg.querySelectorAll('text')) {
		const fontSize = Number.parseFloat(label.getAttribute('font-size') ?? '');
		if (fontSize > 0) minimumTextSize = Math.min(minimumTextSize, fontSize);
	}
	const readableWidth = Number.isFinite(minimumTextSize)
		? Math.ceil(width * (16 / minimumTextSize))
		: Math.ceil(width);
	// CSS applies the floor against the current column width, including after a tab or drawer resize.
	svg.style.setProperty(
		'--diagram-width',
		`${Math.max(Math.round(preferredWidth), readableWidth)}px`,
	);
	svg.style.setProperty('--diagram-readable-width', `${readableWidth}px`);
	svg.style.setProperty('--diagram-intrinsic-width', `${Math.ceil(width)}px`);
}

function openLinkedElement(target: HTMLElement): void {
	// An island opens beside the diagram, so the reader keeps the picture in view.
	if (target.localName.startsWith('ex-')) {
		openIsland(target, 'sidebar');
		return;
	}
	target.scrollIntoView({ behavior: 'smooth', block: 'center' });
	target.focus({ preventScroll: true });
}

/** Reports diagram text the engine accepted but drew wrong. */
function checkDiagram(owner: HTMLElement, sourceText: string): void {
	for (const group of owner.querySelectorAll<SVGGElement>('g.subgraph[data-id]')) {
		if (Number.parseFloat(group.querySelector('rect')?.getAttribute('width') ?? '1') > 0) continue;
		reportIssue(
			owner,
			`Subgraph "${group.dataset['id'] ?? ''}" is empty: declare its nodes inside the subgraph block.`,
		);
	}
	if (hasGraphEdges(sourceText) && !owner.querySelector('.edge'))
		reportIssue(
			owner,
			'No arrows rendered: check the arrow syntax, e.g. a --> b or a -->|label| b.',
		);
}

/** Matching node IDs and group header IDs open the target document element. */
function linkDiagramElements(owner: HTMLElement): void {
	for (const element of owner.querySelectorAll<SVGGElement>(
		'g.node[data-id], g.subgraph[data-id]',
	)) {
		const target = document.getElementById(element.dataset['id'] ?? '');
		if (!target || owner.contains(target)) continue;
		const isGroup = element.classList.contains('subgraph');
		const control = isGroup ? element.querySelector<SVGTextElement>(':scope > text') : element;
		if (!control || control.classList.contains('ex-linked-node')) continue;

		const tone = target.getAttribute('tone');
		if (tone && !isGroup) element.setAttribute('tone', tone);
		control.classList.add('ex-linked-node');
		control.setAttribute('tabindex', '0');
		control.setAttribute('role', 'button');
		control.setAttribute(
			'aria-label',
			`Open ${target.getAttribute('label') ?? element.dataset['label'] ?? ''}`,
		);
		const open = (): void => openLinkedElement(target);
		control.addEventListener('click', open);
		control.addEventListener('keydown', (event: KeyboardEvent): void => {
			if (event.key !== 'Enter' && event.key !== ' ') return;
			event.preventDefault();
			open();
		});
		if (isGroup) {
			const header = element.querySelector(':scope > rect:nth-of-type(2)');
			header?.classList.add('ex-linked-group-header');
			header?.addEventListener('click', (): void => {
				control.focus({ preventScroll: true });
				open();
			});
		}
	}
}

export class MermaidIsland extends HTMLElement {
	private renderPromise: Promise<void> | undefined;
	private visibilityObserver: IntersectionObserver | undefined;
	private scrollObserver: ResizeObserver | undefined;
	private scrollHint: HTMLSpanElement | undefined;
	private addedScrollTabStop = false;
	connectedCallback(): void {
		// A cold scoped fragment must find and reveal this lazy island before its SVG exists.
		assignDiagramFragments(this);
		if (this.hasAttribute('prepared')) {
			// Pre-rendered by the packager: link and trace the shipped SVG.
			assignDiagramFragments(this);
			sizeDiagram(this);
			linkDiagramElements(this);
			installIslandInspector(this);
			const svg = this.querySelector(':scope > svg');
			if (svg instanceof SVGSVGElement) {
				colorPreparedDiagram(svg);
				traceDiagram(svg);
				this.observeScrollWidth(svg);
			}
			return;
		}
		if (this.renderPromise) return;
		this.visibilityObserver?.disconnect();
		this.visibilityObserver = new IntersectionObserver(
			(entries): void => {
				if (!entries.some((entry): boolean => entry.isIntersecting)) return;
				this.visibilityObserver?.disconnect();
				this.renderPromise ??= this.renderDiagram();
			},
			{ rootMargin: '300px 0px' },
		);
		this.visibilityObserver.observe(this);
	}
	disconnectedCallback(): void {
		this.visibilityObserver?.disconnect();
		this.scrollObserver?.disconnect();
	}

	private observeScrollWidth(svg: SVGSVGElement): void {
		if (this.closest('[data-inspector-content]')) return;
		this.scrollObserver?.disconnect();
		const readableWidth = Number.parseFloat(svg.style.getPropertyValue('--diagram-readable-width'));
		const standaloneFlow =
			svg.querySelector('g.node') &&
			!this.closest('ex-compare, ex-tabs, [data-inspector-copy], .ex-inspect-body');
		let toggle = this.querySelector<HTMLButtonElement>(
			':scope > .ex-inspect-controls > .ex-diagram-fit',
		);
		const update = (): void => {
			// Fullscreen temporarily moves the live SVG out of its original scroller.
			if (svg.parentElement !== this) return;
			if (standaloneFlow && readableWidth > this.clientWidth + 1 && this.clientWidth > 0) {
				const controls = this.querySelector(':scope > .ex-inspect-controls');
				if (controls && !toggle) {
					const button = document.createElement('button');
					button.type = 'button';
					button.className = 'ex-diagram-fit';
					button.textContent = 'Read labels';
					button.addEventListener('click', () => {
						const reading = this.classList.toggle('ex-reading-labels');
						this.scrollLeft = 0;
						button.textContent = reading ? 'Fit diagram' : 'Read labels';
					});
					controls.prepend(button);
					toggle = button;
				}
			} else if (toggle) {
				toggle.remove();
				toggle = null;
				this.classList.remove('ex-reading-labels');
			}
			const overflows =
				this.clientWidth > 0 && svg.getBoundingClientRect().width > this.clientWidth + 1;
			if (overflows) {
				if (!this.scrollHint) {
					const hint = document.createElement('span');
					hint.className = 'ex-diagram-scroll-hint';
					hint.textContent = 'Scroll sideways to see the full diagram';
					this.scrollHint = hint;
					// Keep the cue in view while the SVG scrolls beneath it.
					this.addEventListener('scroll', this.positionScrollHint, { passive: true });
				}
				if (this.scrollHint.parentElement !== this) this.append(this.scrollHint);
				this.positionScrollHint();
				if (!this.hasAttribute('tabindex')) {
					this.tabIndex = 0;
					this.addedScrollTabStop = true;
				}
			} else {
				if (this.scrollHint?.parentElement === this) this.scrollHint.remove();
				if (this.addedScrollTabStop) this.removeAttribute('tabindex');
				this.addedScrollTabStop = false;
			}
		};
		this.scrollObserver = new ResizeObserver(update);
		this.scrollObserver.observe(this);
		this.scrollObserver.observe(svg);
		update();
	}

	private readonly positionScrollHint = (): void => {
		if (this.scrollHint) this.scrollHint.style.translate = `${this.scrollLeft}px`;
	};

	private async renderDiagram(): Promise<void> {
		if (this.hasAttribute('prepared')) return;
		const sourceText = readIslandSource(this) ?? '';
		this.setAttribute('aria-busy', 'true');
		try {
			this.innerHTML = await renderDiagramSvg(normalizeIslandText(sourceText));
			this.setAttribute('prepared', '');
			assignDiagramFragments(this);
			sizeDiagram(this);
			checkDiagram(this, sourceText);
			linkDiagramElements(this);
			installIslandInspector(this);
			const svg = this.querySelector(':scope > svg');
			if (svg instanceof SVGSVGElement) {
				traceDiagram(svg);
				this.observeScrollWidth(svg);
			}
			this.dispatchEvent(new Event('island-ready', { bubbles: true }));
		} catch (error) {
			this.textContent = `Mermaid could not render: ${String(error)}`;
			reportIssue(this, `Mermaid could not render: ${String(error)}`);
		} finally {
			this.removeAttribute('aria-busy');
		}
	}
}
