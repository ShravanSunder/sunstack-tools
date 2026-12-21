import { createModeChoices, createSearchField, type SearchField } from '../core/controls.ts';
import { createIconButton, createPhosphorIcon } from '../core/icons.ts';
import { galleryFacetValues, type GalleryCapture, type GalleryFacet } from './gallery-data.ts';

export function galleryElement<TTag extends keyof HTMLElementTagNameMap>(
	tag: TTag,
	className = '',
	text = '',
): HTMLElementTagNameMap[TTag] {
	const element = document.createElement(tag);
	element.className = className;
	element.textContent = text;
	return element;
}

export interface GalleryControls {
	readonly header: HTMLElement;
	readonly search: HTMLInputElement;
	readonly searchField: SearchField;
	readonly filtersButton: HTMLButtonElement;
	readonly filtersPanel: HTMLElement;
	readonly help: HTMLButtonElement;
	readonly helpPanel: HTMLElement;
	readonly count: HTMLOutputElement;
	readonly reviewChoice: HTMLButtonElement;
	readonly gridChoice: HTMLButtonElement;
	readonly thumbnails: HTMLButtonElement;
	readonly body: HTMLElement;
	readonly strip: HTMLElement;
	readonly viewer: HTMLElement;
	readonly toolbar: HTMLElement;
	readonly title: HTMLElement;
	readonly fit: HTMLButtonElement;
	readonly fill: HTMLButtonElement;
	readonly zoomOut: HTMLButtonElement;
	readonly zoomIn: HTMLButtonElement;
	readonly fullscreen: HTMLButtonElement;
	readonly original: HTMLAnchorElement;
	readonly grid: HTMLElement;
	readonly message: HTMLElement;
}

export function renderGalleryTitle(title: HTMLElement, capture: GalleryCapture): void {
	title.replaceChildren(galleryElement('strong', '', capture.title));
	for (const tag of galleryFacetValues(capture, 'tags'))
		title.append(galleryElement('span', 'ex-gallery-title-tag', ` · #${tag}`));
}

export function createCaptureFigure(capture: GalleryCapture): HTMLElement {
	const figure = capture.source.cloneNode(true);
	if (!(figure instanceof HTMLElement)) throw new Error('Invalid gallery figure.');
	for (const controls of figure.querySelectorAll('.ex-inspect-controls')) controls.remove();
	figure.id = capture.id;
	figure.classList.add('ex-gallery-picture');
	figure.setAttribute('label', capture.title);
	return figure;
}

function controlGroup(label: string, controls: readonly HTMLElement[]): HTMLElement {
	const group = galleryElement('div', 'ex-gallery-control-group');
	group.setAttribute('role', 'group');
	group.setAttribute('aria-label', label);
	group.append(...controls);
	return group;
}

export function createGalleryControls(prefix: string): GalleryControls {
	const header = galleryElement('header', 'ex-gallery-header');
	const searchField = createSearchField('Search screenshots');
	const search = searchField.input;
	const filtersButton = createIconButton('funnel-simple', 'Filter screenshots', (): void => {});
	filtersButton.append('Filters');
	const filtersPanel = galleryElement('div', 'ex-gallery-filters');
	filtersPanel.id = `${prefix}-filters`;
	filtersPanel.popover = 'auto';
	filtersPanel.setAttribute('aria-label', 'Screenshot filters');
	filtersButton.popoverTargetElement = filtersPanel;
	const count = galleryElement('output', 'ex-gallery-count');
	count.setAttribute('aria-live', 'polite');
	const modes = createModeChoices(
		'Gallery layout',
		[
			{ value: 'review', label: 'Review view', icon: 'sidebar-simple' },
			{ value: 'grid', label: 'Grid view', icon: 'squares-four' },
		],
		'review',
		(): void => {},
		true,
	);
	const reviewChoice = modes.buttons.get('review');
	const gridChoice = modes.buttons.get('grid');
	if (!reviewChoice || !gridChoice) throw new Error('Gallery layout choices are missing.');
	const thumbnails = createIconButton('list', 'Hide thumbnails', (): void => {});
	thumbnails.setAttribute('aria-controls', `${prefix}-thumbnails`);
	header.append(thumbnails, searchField.element, filtersButton, count, modes.element);
	const body = galleryElement('div', 'ex-gallery-body');
	const strip = galleryElement('aside', 'ex-gallery-strip');
	strip.id = `${prefix}-thumbnails`;
	strip.setAttribute('aria-label', 'Screenshots');
	const viewer = galleryElement('section', 'ex-gallery-viewer');
	const toolbar = galleryElement('div', 'ex-gallery-toolbar');
	const title = galleryElement('div', 'ex-gallery-title');
	const fit = createIconButton('corners-out', 'Fit screenshot', (): void => {});
	fit.append('Fit');
	const fill = createIconButton('resize', 'Fill screenshot', (): void => {});
	fill.append('Fill');
	const zoomOut = createIconButton('magnifying-glass-minus', 'Zoom out', (): void => {});
	const zoomIn = createIconButton('magnifying-glass-plus', 'Zoom in', (): void => {});
	const fullscreen = createIconButton('arrows-out', 'View screenshot fullscreen', (): void => {});
	const original = galleryElement('a', 'ex-icon-button');
	original.target = '_blank';
	original.rel = 'noopener';
	original.title = 'Open original image';
	original.setAttribute('aria-label', 'Open original image');
	original.innerHTML = '<i class="ph ph-arrow-square-out" aria-hidden="true"></i>';
	const help = createIconButton('keyboard', 'Keyboard shortcuts', (): void => {});
	const helpPanel = galleryElement('aside', 'ex-gallery-filters ex-gallery-shortcuts');
	helpPanel.id = `${prefix}-shortcuts`;
	helpPanel.popover = 'auto';
	helpPanel.setAttribute('aria-label', 'Keyboard shortcuts');
	helpPanel.innerHTML =
		'<strong>Keyboard shortcuts</strong><dl><dt>Left / Right</dt><dd>Previous / next screen, keeping the variation</dd><dt>Up / Down</dt><dd>Previous / next variation, continuing across screen groups</dd><dt>⌘ / Ctrl + wheel</dt><dd>Zoom</dd><dt>Drag or scroll</dt><dd>Pan</dd><dt>Esc</dt><dd>Close fullscreen or this help</dd></dl>';
	help.popoverTargetElement = helpPanel;
	header.append(helpPanel);
	toolbar.append(
		title,
		controlGroup('Image zoom', [fit, fill, zoomOut, zoomIn]),
		controlGroup('Viewing actions', [fullscreen, original, help]),
	);
	viewer.append(toolbar);
	body.append(strip, viewer);
	const grid = galleryElement('div', 'ex-gallery-grid');
	const message = galleryElement('p', 'ex-gallery-message');
	message.setAttribute('role', 'status');
	return {
		header,
		search,
		searchField,
		filtersButton,
		filtersPanel,
		help,
		helpPanel,
		count,
		reviewChoice,
		gridChoice,
		thumbnails,
		body,
		strip,
		viewer,
		toolbar,
		title,
		fit,
		fill,
		zoomOut,
		zoomIn,
		fullscreen,
		original,
		grid,
		message,
	};
}

interface GalleryFacetControlsOptions {
	readonly controls: GalleryControls;
	readonly captures: readonly GalleryCapture[];
	readonly facets: readonly GalleryFacet[];
	readonly reset: () => void;
	readonly change: (field: string, value: string, checked: boolean) => void;
}

export function renderGalleryFacetControls(options: GalleryFacetControlsOptions): void {
	const { controls, captures, facets, reset, change } = options;
	const resetButton = galleryElement('button', '', 'Reset filters');
	resetButton.type = 'button';
	resetButton.addEventListener('click', reset);
	controls.filtersButton.hidden = facets.length === 0;
	controls.filtersPanel.append(resetButton);
	for (const facet of facets) {
		const group = galleryElement('fieldset');
		const legend = galleryElement('legend', '', facet.label);
		if (facet.icon) legend.prepend(createPhosphorIcon(facet.icon));
		group.append(legend);
		for (const value of new Set(
			captures.flatMap((capture): readonly string[] => galleryFacetValues(capture, facet.field)),
		)) {
			const label = galleryElement('label');
			const input = galleryElement('input');
			input.type = 'checkbox';
			input.value = value;
			input.dataset['galleryFacet'] = facet.field;
			input.addEventListener('change', (): void => change(facet.field, value, input.checked));
			label.append(input, value);
			group.append(label);
		}
		controls.filtersPanel.append(group);
	}
}

export interface GalleryListRenderInput {
	readonly controls: GalleryControls;
	readonly captures: readonly GalleryCapture[];
	readonly view: 'review' | 'grid';
	readonly onSelect: (id: string) => void;
	readonly onInspect: (id: string) => void;
}

export function renderGalleryList({
	controls,
	captures,
	view,
	onSelect,
	onInspect,
}: GalleryListRenderInput): void {
	controls.strip.replaceChildren();
	controls.grid.replaceChildren();
	let groupName = '';
	for (const capture of captures) {
		const screen = capture.metadata['screen'] ?? 'Captures';
		if (screen !== groupName) {
			controls.strip.append(galleryElement('p', 'ex-gallery-group', screen));
			groupName = screen;
		}
		const button = galleryElement('button', 'ex-gallery-thumbnail');
		button.type = 'button';
		button.dataset['captureId'] = capture.id;
		button.setAttribute('aria-label', capture.title);
		const image = capture.source.querySelector<HTMLImageElement>('img')?.cloneNode(true);
		if (image instanceof HTMLImageElement) {
			image.loading = 'lazy';
			image.alt = '';
			button.append(image);
		}
		const label = galleryElement('span', '', capture.title);
		if (capture.metadata['viewport'])
			label.append(galleryElement('small', '', capture.metadata['viewport']));
		button.append(label);
		button.addEventListener('click', (event: MouseEvent): void => {
			event.stopPropagation();
			onSelect(capture.id);
		});
		controls.strip.append(button);
		if (view === 'grid') {
			const figure = createCaptureFigure(capture);
			const gridImage = figure.querySelector('img');
			const open = galleryElement('button', 'ex-gallery-grid-open');
			open.type = 'button';
			open.setAttribute('aria-label', `View ${capture.title} fullscreen`);
			if (gridImage) {
				gridImage.replaceWith(open);
				open.append(gridImage);
			}
			open.addEventListener('click', (event: MouseEvent): void => {
				event.stopPropagation();
				onInspect(capture.id);
			});
			controls.grid.append(figure);
		}
	}
}
