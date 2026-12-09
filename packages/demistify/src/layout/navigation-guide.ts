const svgNamespace = 'http://www.w3.org/2000/svg';

interface GuideSegment {
	readonly start: number;
	readonly length: number;
}

/** Measure the rendered rows so the guide follows indentation and wrapped labels. */
export class NavigationGuide {
	private readonly guide = document.createElementNS(svgNamespace, 'svg');
	private readonly track = document.createElementNS(svgNamespace, 'path');
	private readonly currentStroke = document.createElementNS(svgNamespace, 'path');
	private readonly curveMeasure = document.createElementNS(svgNamespace, 'path');
	private readonly observer = new ResizeObserver((): void => this.measureRows());
	private readonly segments = new Map<HTMLElement, GuideSegment>();
	private rows: readonly HTMLElement[] = [];
	private currentRow: HTMLElement | undefined;
	private totalLength = 0;

	constructor(private readonly container: HTMLElement) {
		container.classList.add('ex-nav-guide-rows');
		this.guide.classList.add('ex-nav-guide');
		this.guide.setAttribute('aria-hidden', 'true');
		this.currentStroke.classList.add('ex-nav-guide-current');
		this.currentStroke.setAttribute('visibility', 'hidden');
		this.guide.append(this.track, this.currentStroke);
	}

	replaceRows(rows: readonly HTMLElement[]): void {
		this.disconnect();
		this.rows = rows;
		this.container.replaceChildren(this.guide, ...rows);
		this.observer.observe(this.container);
		for (const row of rows) this.observer.observe(row);
	}

	disconnect(): void {
		this.observer.disconnect();
		this.segments.clear();
	}

	setCurrent(row: HTMLElement | undefined): void {
		this.currentRow = row;
		this.paintCurrent(true);
	}

	private measureRows(): void {
		const bounds = this.container.getBoundingClientRect();
		if (!bounds.width || !bounds.height) return;
		const rightToLeft = getComputedStyle(this.container).direction === 'rtl';
		let path = '';
		let length = 0;
		let previous: { readonly x: number; readonly bottom: number } | undefined;
		this.segments.clear();

		for (const row of this.rows) {
			const rect = row.getBoundingClientRect();
			if (!rect.height) continue;
			const x = (rightToLeft ? rect.right : rect.left) - bounds.left;
			const top = rect.top - bounds.top;
			const bottom = rect.bottom - bounds.top;
			if (!previous) path += `M ${x} ${top}`;
			else if (previous.x === x) {
				path += ` L ${x} ${top}`;
				length += top - previous.bottom;
			} else {
				const middle = (previous.bottom + top) / 2;
				const curve = `C ${previous.x} ${middle}, ${x} ${middle}, ${x} ${top}`;
				path += ` ${curve}`;
				this.curveMeasure.setAttribute('d', `M ${previous.x} ${previous.bottom} ${curve}`);
				length += this.curveMeasure.getTotalLength();
			}
			path += ` L ${x} ${bottom}`;
			const rowLength = bottom - top;
			this.segments.set(row, { start: length, length: rowLength });
			length += rowLength;
			previous = { x, bottom };

			const label = row.querySelector('span');
			if (label) {
				const range = document.createRange();
				range.selectNodeContents(label);
				const title = range.getBoundingClientRect();
				const titleEnd = rightToLeft ? rect.right - title.left : title.right - rect.left;
				row.style.setProperty('--ex-nav-title-end', `${titleEnd}px`);
			}
		}

		this.totalLength = length;
		this.track.setAttribute('d', path);
		this.currentStroke.setAttribute('d', path);
		this.paintCurrent(false);
	}

	private paintCurrent(animate: boolean): void {
		const segment = this.currentRow && this.segments.get(this.currentRow);
		if (!segment) {
			this.currentStroke.setAttribute('visibility', 'hidden');
			return;
		}
		this.currentStroke.toggleAttribute(
			'data-glide',
			animate && !this.currentStroke.hasAttribute('visibility'),
		);
		this.currentStroke.removeAttribute('visibility');
		// A single dash on the full path follows the bend as its offset changes.
		this.currentStroke.style.strokeDasharray = `${segment.length - 3}px ${this.totalLength + 1}px`;
		this.currentStroke.style.strokeDashoffset = `${-(segment.start + 1.5)}px`;
	}
}
