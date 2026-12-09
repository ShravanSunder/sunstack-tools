import { assignHeadingFragments } from '../core/heading-fragments.ts';
import { createIconButton } from '../core/icons.ts';
import { reportIssue } from '../core/issues.ts';
import { anchorPopover } from '../core/popover-position.ts';
import { DocumentSearch } from './command-search.ts';
import { NavigationGuide } from './navigation-guide.ts';
import { createDocumentToolbar, type DocumentToolbar } from './page-navigation.ts';
import { registerReaderControl, registerReaderToolbar } from './reader-controls.ts';
import { collectSearchDestinations, readSearchIndex } from './search-destinations.ts';
import {
	loadSharedNavigation,
	mountSharedNavigation,
	sharedPageLinks,
	hierarchicalSearchPages,
	sharedMapDestinations,
	sharedWalkthroughDestinations,
	type LoadedNavigation,
} from './shared-navigation.ts';
import { navigationContentRoot, publishSharedTreeSource } from './shared-tree-source.ts';

export class HeadingNavigation extends HTMLElement {
	private contentObserver: MutationObserver | undefined;
	private scheduledFrame: number | undefined;
	private navigationPanel: HTMLElement | undefined;
	private outlineGuide: NavigationGuide | undefined;
	private outlineScroller: HTMLElement | undefined;
	private railMarkers: HTMLElement | undefined;
	private contentRoot: HTMLElement | undefined;
	private pageLinks: readonly HTMLAnchorElement[] = [];
	private presentationsButton: HTMLButtonElement | undefined;
	private unregisterPresentations: (() => void) | undefined;
	private documentSearch: DocumentSearch | undefined;
	private documentToolbar: DocumentToolbar | undefined;
	private unregisterToolbar: (() => void) | undefined;
	private unregisterPages: (() => void) | undefined;
	private headingButton: HTMLButtonElement | undefined;
	private sharedSource: LoadedNavigation | undefined;
	private sourceRequest: AbortController | undefined;
	private disposeShared: (() => void) | undefined;
	private readonly headingLinks = new Map<Element, readonly HTMLAnchorElement[]>();
	private readonly sidebarMedia = window.matchMedia('(min-width: 1440px)');
	private changingPopover = false;
	private readonly updatePresentation = (): void => {
		if (!this.navigationPanel) return;
		if (this.navigationPanel.matches(':popover-open')) this.closePanel();
		this.toggleAttribute('data-pinned', this.sidebarMedia.matches);
		this.navigationPanel.toggleAttribute('data-pinned', this.sidebarMedia.matches);
		if (this.headingButton)
			this.headingButton.hidden =
				this.sidebarMedia.matches || this.navigationPanel.hasAttribute('data-empty');
		if (this.sidebarMedia.matches) this.navigationPanel.removeAttribute('popover');
		else this.navigationPanel.popover = 'auto';
	};
	private currentHeading: Element | undefined;
	private requestedHeading: Element | undefined;
	private readerEvents: AbortController | undefined;
	private touchY = 0;
	private readonly requestHeading = (event: MouseEvent): void => {
		if (!(event.target instanceof Element) || event.metaKey || event.ctrlKey || event.shiftKey)
			return;
		const href = event.target.closest('a')?.getAttribute('href');
		if (!href) return;
		let fragment: string;
		try {
			const destination = new URL(href, document.baseURI);
			if (
				destination.origin !== location.origin ||
				destination.pathname !== location.pathname ||
				destination.search !== location.search ||
				!destination.hash
			)
				return;
			fragment = decodeURIComponent(destination.hash.slice(1));
		} catch {
			return;
		}
		const target = document.getElementById(fragment);
		if (!target || !this.headingLinks.has(target)) return;
		this.requestedHeading = target;
		this.updateCurrentSection();
	};
	private releaseHeading(target: EventTarget | null, direction: number): void {
		if (!this.requestedHeading) return;
		for (
			let element = target instanceof Element ? target : null;
			element && element !== document.body;
			element = element.parentElement
		) {
			const style = getComputedStyle(element);
			if (!/(auto|scroll)/.test(style.overflowY) || element.scrollHeight <= element.clientHeight)
				continue;
			const canScroll =
				direction < 0
					? element.scrollTop > 0
					: element.scrollTop + element.clientHeight < element.scrollHeight - 1;
			if (canScroll || /contain|none/.test(style.overscrollBehaviorY)) return;
		}
		const maximum = document.documentElement.scrollHeight - window.innerHeight;
		if (direction < 0 ? window.scrollY <= 0 : window.scrollY >= maximum - 1) return;
		this.requestedHeading = undefined;
		this.scheduleCurrentSection();
	}
	/** Whether each heading's top is above the reading line (a quarter down the viewport). */
	private readonly passedHeadings = new WeakMap<Element, boolean>();
	private headingObserver: IntersectionObserver | undefined;
	private readingLineDirty = false;
	private readonly scheduleCurrentSection = (): void => {
		if (this.scheduledFrame !== undefined) return;
		this.scheduledFrame = requestAnimationFrame((): void => {
			this.scheduledFrame = undefined;
			if (this.readingLineDirty) this.readHeadingPositions();
			this.updateCurrentSection();
		});
	};

	connectedCallback(): void {
		const reference = this.getAttribute('src') ?? '';
		if (this.hasAttribute('src') && !this.sharedSource) {
			this.sourceRequest?.abort();
			const request = new AbortController();
			this.sourceRequest = request;
			this.setAttribute('aria-busy', 'true');
			void loadSharedNavigation(reference, request.signal)
				.then((source): void => {
					if (request.signal.aborted || !this.isConnected) return;
					if (
						this.querySelector('[slot="pages"], [slot="presentations"]') ||
						document.querySelector('ex-map, ex-presentation')
					)
						throw new Error(
							'Shared navigation cannot also own authored page lists, Map or Walkthrough declarations.',
						);
					this.sharedSource = source;
					publishSharedTreeSource(this, { kind: 'ready', source });
					this.removeAttribute('aria-busy');
					this.connectNavigation();
				})
				.catch((error: unknown): void => {
					if (request.signal.aborted || !this.isConnected) return;
					this.removeAttribute('aria-busy');
					const message = error instanceof Error ? error.message : 'Invalid navigation source.';
					reportIssue(this, message);
					const notice = document.createElement('p');
					notice.className = 'ex-navigation-error';
					notice.setAttribute('role', 'alert');
					notice.textContent = `Navigation unavailable: ${message}`;
					publishSharedTreeSource(this, {
						kind: 'unavailable',
						message: 'Shared map unavailable.',
					});
					this.after(notice);
					this.connectNavigation();
				});
			return;
		}
		this.connectNavigation();
	}

	private connectNavigation(): void {
		if (this.navigationPanel) {
			document.body.append(this.navigationPanel);
			if (this.documentToolbar) {
				document.body.append(this.documentToolbar.element, this.documentToolbar.pagePanel);
				this.unregisterToolbar = registerReaderToolbar(this.documentToolbar.element);
				this.unregisterPages = registerReaderControl('pages', this.documentToolbar.pagesButton);
			}
			this.documentSearch?.connect();
			if (this.presentationsButton)
				this.unregisterPresentations = registerReaderControl(
					'walkthrough',
					this.presentationsButton,
				);
			this.connectObservers();
			return;
		}
		this.contentRoot = navigationContentRoot(this);
		this.pageLinks = this.hasAttribute('src')
			? this.sharedSource
				? sharedPageLinks(this.sharedSource)
				: []
			: Array.from(this.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(
					(link): boolean => !link.closest('[slot="presentations"]'),
				);
		const indexed = [
			...readSearchIndex(),
			...(this.sharedSource ? sharedWalkthroughDestinations(this.sharedSource) : []),
			...(this.sharedSource ? sharedMapDestinations(this.sharedSource) : []),
		];
		const searchLinks = [
			...this.pageLinks,
			...this.querySelectorAll<HTMLAnchorElement>('[slot="presentations"] a[href]'),
		];
		this.documentSearch = new DocumentSearch(
			() =>
				collectSearchDestinations({
					contentRoot: this.contentRoot ?? document.body,
					links: searchLinks,
					indexed,
					pageTitle: this.pageName(),
				}),
			this.sharedSource ? hierarchicalSearchPages(this.sharedSource) : undefined,
		);
		this.documentSearch.connect();
		if (
			this.hasAttribute('src')
				? this.sharedSource
				: indexed.some(({ kind }) => kind === 'walkthrough' || kind === 'journey') ||
					document.querySelector('ex-presentation[id]') ||
					this.querySelector('[slot="presentations"] a')
		) {
			this.presentationsButton = createIconButton('compass', 'Browse walkthroughs', (): void =>
				this.documentSearch?.open('walkthroughs', this.presentationsButton),
			);
			this.presentationsButton.classList.add('ex-presentations-trigger');
			const hint = document.createElement('kbd');
			hint.className = 'ex-shortcut-hint';
			hint.textContent = 'W';
			this.presentationsButton.append(hint);
			this.unregisterPresentations = registerReaderControl('walkthrough', this.presentationsButton);
		}
		this.documentToolbar = createDocumentToolbar(
			this.pageLinks,
			this.sharedSource,
			this.pageName(),
			(pages, restore): void => this.documentSearch?.openSiblingPages(pages, restore),
		);
		this.unregisterPages = registerReaderControl('pages', this.documentToolbar.pagesButton);
		this.unregisterToolbar = registerReaderToolbar(this.documentToolbar.element);
		const navigationPanel = document.createElement('nav');
		navigationPanel.className = 'ex-heading-panel';
		navigationPanel.popover = 'auto';
		navigationPanel.setAttribute('aria-label', 'Page navigation');
		this.navigationPanel = navigationPanel;
		const railMarkers = document.createElement('nav');
		railMarkers.className = 'ex-heading-markers';
		railMarkers.setAttribute('aria-label', 'Section shortcuts');
		this.railMarkers = railMarkers;
		const menuButton = createIconButton('list', 'Browse page headings', (): void =>
			this.openPanel(),
		);
		menuButton.popoverTargetElement = navigationPanel;
		menuButton.popoverTargetAction = 'show';
		menuButton.classList.add('ex-heading-trigger');
		this.headingButton = menuButton;
		this.documentToolbar.element.append(menuButton);
		this.replaceChildren(railMarkers);
		document.body.append(navigationPanel);
		this.addEventListener('pointerenter', (): void => this.openPanel());
		this.addEventListener('pointerleave', (event: PointerEvent): void => {
			if (!this.containsNavigation(event.relatedTarget)) this.closePanel();
		});
		this.addEventListener('focusout', (event: FocusEvent): void => {
			if (!this.containsNavigation(event.relatedTarget)) this.closePanel();
		});
		railMarkers.addEventListener('pointerover', (event: PointerEvent): void => {
			if (event.target instanceof Element) this.previewHeading(event.target.closest('a'));
		});
		railMarkers.addEventListener('focusin', (event: FocusEvent): void => {
			if (event.target instanceof HTMLAnchorElement) {
				this.openPanel();
				this.previewHeading(event.target);
			}
		});
		railMarkers.addEventListener('pointerleave', (): void => this.previewHeading(null));
		navigationPanel.addEventListener('pointerleave', (event: PointerEvent): void => {
			if (!this.containsNavigation(event.relatedTarget)) this.closePanel();
		});
		navigationPanel.addEventListener('click', (event: MouseEvent): void => {
			if (event.target instanceof Element && event.target.closest('a')) this.closePanel();
		});
		navigationPanel.addEventListener('focusout', (event: FocusEvent): void => {
			if (!this.containsNavigation(event.relatedTarget)) this.closePanel();
		});
		navigationPanel.addEventListener('beforetoggle', (): void => {
			this.changingPopover = true;
		});
		navigationPanel.addEventListener('toggle', (): void => {
			this.changingPopover = false;
			if (
				!this.matches(':hover') &&
				!this.headingButton?.matches(':hover') &&
				!navigationPanel.matches(':hover') &&
				!this.containsNavigation(document.activeElement)
			)
				this.closePanel();
		});
		this.contentObserver = new MutationObserver((records): void => {
			// The body fallback includes our portal: its outline writes are not content changes.
			if (
				records.some(
					(record): boolean =>
						Boolean(this.contentRoot?.contains(record.target)) &&
						!this.containsNavigation(record.target),
				)
			)
				this.renderHeadings();
		});
		this.connectObservers();
	}

	private connectObservers(): void {
		if (!this.contentRoot || !this.contentObserver) return;
		this.readerEvents?.abort();
		this.readerEvents = new AbortController();
		const { signal } = this.readerEvents;
		document.addEventListener(
			'keydown',
			(event): void => {
				if (
					event.defaultPrevented ||
					event.isComposing ||
					event.repeat ||
					!event.altKey ||
					event.ctrlKey ||
					event.metaKey ||
					event.shiftKey ||
					!/^Digit[1-9]$/.test(event.code)
				)
					return;
				const target = event.target instanceof Element ? event.target : undefined;
				const editor = target?.closest(
					'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]',
				);
				if (editor && !editor.closest('.ex-command-dialog, .ex-navigation-map')) return;
				const link = this.pageLinks[Number(event.code.slice(-1)) - 1];
				if (!link) return;
				event.preventDefault();
				location.assign(link.href);
			},
			{ signal },
		);
		if (this.documentToolbar)
			anchorPopover(this.documentToolbar.pagesButton, this.documentToolbar.pagePanel, signal);
		document.addEventListener('click', this.requestHeading, { signal });
		// A large jump can skip the observer's narrow reading window entirely. Reconcile once
		// when native page scrolling settles, rather than measuring every heading every frame.
		document.addEventListener(
			'scrollend',
			(event): void => {
				if (event.target !== document) return;
				this.readHeadingPositions();
				if (this.requestedHeading) {
					const bounds = this.requestedHeading.getBoundingClientRect();
					const margin =
						Number.parseFloat(getComputedStyle(this.requestedHeading).scrollMarginTop) || 0;
					const maximum = document.documentElement.scrollHeight - window.innerHeight;
					const requestedPosition = Math.max(
						0,
						Math.min(maximum, window.scrollY + bounds.top - margin),
					);
					// Scrollbar movement has no wheel/key event. Keep the override only at its actual
					// native anchor position (including bottom clamp), after smooth scrolling settles.
					if (Math.abs(window.scrollY - requestedPosition) > 2) this.requestedHeading = undefined;
				}
				this.updateCurrentSection();
			},
			{ signal },
		);
		document.addEventListener(
			'wheel',
			(event): void => {
				if (!event.defaultPrevented && event.deltaY)
					this.releaseHeading(event.target, event.deltaY);
			},
			{ signal, passive: true },
		);
		document.addEventListener(
			'touchstart',
			(event): void => {
				this.touchY = event.touches[0]?.clientY ?? 0;
			},
			{ signal, passive: true },
		);
		document.addEventListener(
			'touchmove',
			(event): void => {
				const nextY = event.touches[0]?.clientY ?? this.touchY;
				if (!event.defaultPrevented && nextY !== this.touchY)
					this.releaseHeading(event.target, this.touchY - nextY);
				this.touchY = nextY;
			},
			{ signal, passive: true },
		);
		document.addEventListener(
			'keydown',
			(event): void => {
				if (
					event.defaultPrevented ||
					event.altKey ||
					event.ctrlKey ||
					event.metaKey ||
					(event.target instanceof Element &&
						event.target.closest(
							'input,textarea,select,[contenteditable="true"],[role="tab"],[role="radio"]',
						))
				)
					return;
				if (
					event.key === ' ' &&
					event.target instanceof Element &&
					event.target.closest('button,a')
				)
					return;
				if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key))
					this.releaseHeading(
						event.target,
						['ArrowUp', 'PageUp', 'Home'].includes(event.key) ||
							(event.key === ' ' && event.shiftKey)
							? -1
							: 1,
					);
			},
			{ signal },
		);
		this.contentObserver.observe(this.contentRoot, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ['hidden'],
		});
		this.sidebarMedia.addEventListener('change', this.updatePresentation);
		this.updatePresentation();
		this.renderHeadings();
		if (this.sharedSource && this.contentRoot)
			this.disposeShared = mountSharedNavigation(this.sharedSource, this.contentRoot);
	}

	disconnectedCallback(): void {
		this.sourceRequest?.abort();
		this.disposeShared?.();
		this.disposeShared = undefined;
		this.readerEvents?.abort();
		this.contentObserver?.disconnect();
		this.headingObserver?.disconnect();
		this.sidebarMedia.removeEventListener('change', this.updatePresentation);
		this.outlineGuide?.disconnect();
		this.outlineGuide = undefined;
		this.readingLineDirty = false;
		this.navigationPanel?.remove();
		this.unregisterPages?.();
		this.unregisterPages = undefined;
		this.unregisterToolbar?.();
		this.unregisterToolbar = undefined;
		this.documentToolbar?.element.remove();
		this.documentToolbar?.pagePanel.remove();
		this.documentSearch?.disconnect();
		this.unregisterPresentations?.();
		this.unregisterPresentations = undefined;
		if (this.scheduledFrame !== undefined) cancelAnimationFrame(this.scheduledFrame);
		this.scheduledFrame = undefined;
		this.changingPopover = false;
	}

	private renderHeadings(): void {
		if (!this.contentRoot || !this.navigationPanel || !this.railMarkers) return;
		assignHeadingFragments(this.contentRoot);
		const firstHeading = this.contentRoot.querySelector('h1');
		const headings = Array.from(
			this.contentRoot.querySelectorAll<HTMLHeadingElement>('h1,h2,h3,h4,h5,h6'),
		).filter(
			(heading): boolean =>
				heading !== firstHeading && !heading.closest('[hidden], figcaption, ex-gallery'),
		);
		this.documentToolbar?.updateTitle(this.pageName());
		const previousHeadings = [...this.headingLinks.keys()];
		if (
			this.outlineGuide &&
			headings.length === previousHeadings.length &&
			headings.every((heading, index): boolean => {
				const link = this.headingLinks.get(heading)?.[1];
				return (
					heading === previousHeadings[index] &&
					link?.getAttribute('href') === `#${heading.id}` &&
					link.textContent === heading.textContent?.trim()
				);
			})
		) {
			// Content can move existing headings past the reading line without intersecting it.
			this.readingLineDirty = true;
			this.scheduleCurrentSection();
			return;
		}

		document.documentElement.dataset['outline'] = String(headings.length > 0);
		this.navigationPanel.toggleAttribute('data-empty', headings.length === 0);
		if (this.headingButton)
			this.headingButton.hidden = this.sidebarMedia.matches || headings.length === 0;
		this.headingLinks.clear();
		this.navigationPanel.replaceChildren();
		this.railMarkers.replaceChildren();
		const outline = document.createElement('div');
		outline.className = 'ex-heading-outline';
		this.outlineScroller = outline;
		const sectionLabel = document.createElement('strong');
		sectionLabel.className = 'ex-navigation-label';
		sectionLabel.textContent = 'On this page';
		const rows = document.createElement('div');
		outline.append(sectionLabel, rows);
		this.navigationPanel.append(outline);
		this.outlineGuide?.disconnect();
		this.outlineGuide = new NavigationGuide(rows);
		const links: HTMLAnchorElement[] = [];
		const headingLevels: number[] = [];
		let previousDepth = 0;
		for (const heading of headings) {
			const label = heading.textContent?.trim() ?? '';
			const level = heading.tagName.slice(1);
			const marker = document.createElement('a');
			marker.href = `#${heading.id}`;
			marker.dataset['level'] = level;
			marker.setAttribute('aria-label', label);
			const menuLink = marker.cloneNode(false);
			if (!(menuLink instanceof HTMLAnchorElement)) continue;
			const headingLevel = Number(level);
			while (headingLevels.length && Number(headingLevels.at(-1)) >= headingLevel)
				headingLevels.pop();
			const depth = headingLevels.length;
			headingLevels.push(headingLevel);
			menuLink.style.setProperty('--ex-heading-depth', String(depth));
			menuLink.toggleAttribute('data-depth-change', depth !== previousDepth);
			previousDepth = depth;
			const text = document.createElement('span');
			text.textContent = label;
			menuLink.append(text);
			this.headingLinks.set(heading, [marker, menuLink]);
			this.railMarkers.append(marker);
			links.push(menuLink);
		}
		this.outlineGuide.replaceRows(links);
		this.currentHeading = undefined;
		this.observeHeadings();
		this.updateCurrentSection();
	}

	private pageName(): string {
		const pageTitle = this.pageLinks
			.find((link): boolean => new URL(link.href).pathname === location.pathname)
			?.textContent?.trim();
		if (pageTitle) return pageTitle;
		const heading = this.contentRoot?.querySelector('h1')?.textContent?.trim();
		return heading?.length ? heading : document.title;
	}

	private containsNavigation(target: EventTarget | null): boolean {
		return (
			target instanceof Node &&
			(this.contains(target) ||
				Boolean(this.headingButton?.contains(target)) ||
				Boolean(this.navigationPanel?.contains(target)))
		);
	}

	private openPanel(): void {
		if (
			!this.navigationPanel?.hasAttribute('popover') ||
			this.changingPopover ||
			this.navigationPanel.matches(':popover-open')
		)
			return;
		this.navigationPanel.showPopover();
	}

	private closePanel(): void {
		if (this.changingPopover || !this.navigationPanel?.matches(':popover-open')) return;
		this.navigationPanel.hidePopover();
	}

	private previewHeading(marker: HTMLAnchorElement | null): void {
		for (const links of this.headingLinks.values()) {
			for (const link of links) link.toggleAttribute('data-preview', links[0] === marker);
			if (links[0] === marker) links[1]?.scrollIntoView({ block: 'nearest' });
		}
	}

	/**
	 * The browser reports when a heading crosses the reading line, so scrolling reads no layout:
	 * measuring every heading on each scroll frame forced a full layout while islands rendered.
	 */
	private observeHeadings(): void {
		this.headingObserver?.disconnect();
		this.headingObserver = new IntersectionObserver(
			(entries): void => {
				for (const entry of entries) {
					const line = entry.rootBounds?.bottom ?? window.innerHeight * 0.25;
					const bounds = entry.boundingClientRect;
					this.passedHeadings.set(entry.target, bounds.height > 0 && bounds.top <= line);
				}
				this.scheduleCurrentSection();
			},
			{ rootMargin: '0px 0px -75% 0px' },
		);
		for (const heading of this.headingLinks.keys()) this.headingObserver.observe(heading);
	}

	private readHeadingPositions(): void {
		this.readingLineDirty = false;
		const readingLine = window.innerHeight * 0.25;
		for (const heading of this.headingLinks.keys()) {
			const bounds = heading.getBoundingClientRect();
			this.passedHeadings.set(heading, bounds.height > 0 && bounds.top <= readingLine);
		}
	}

	private updateCurrentSection(): void {
		let activeHeading = this.headingLinks.keys().next().value;
		for (const heading of this.headingLinks.keys())
			if (this.passedHeadings.get(heading)) activeHeading = heading;
		if (this.requestedHeading && this.headingLinks.has(this.requestedHeading))
			activeHeading = this.requestedHeading;
		// Rewriting every link on every scroll frame restyles the outline; only touch it on a change.
		if (activeHeading === this.currentHeading) return;
		this.currentHeading = activeHeading;
		const outlineLink = activeHeading && this.headingLinks.get(activeHeading)?.[1];
		this.outlineGuide?.setCurrent(outlineLink);
		if (outlineLink && this.sidebarMedia.matches && this.outlineScroller) {
			const scroller = this.outlineScroller;
			const viewport = scroller.getBoundingClientRect();
			const row = outlineLink.getBoundingClientRect();
			const headingHeight = scroller.firstElementChild?.getBoundingClientRect().height ?? 0;
			const above = row.top - viewport.top - headingHeight;
			const below = row.bottom - viewport.bottom;
			if (above < 0) scroller.scrollTop += above;
			else if (below > 0) scroller.scrollTop += below;
		}
		for (const [heading, links] of this.headingLinks) {
			for (const link of links) {
				if (heading === activeHeading) link.setAttribute('aria-current', 'location');
				else link.removeAttribute('aria-current');
			}
		}
	}
}
