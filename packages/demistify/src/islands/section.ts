import { createHead, readIcon } from '../core/head.ts';
import { reportIssue } from '../core/issues.ts';
import { readSectionMembership } from '../core/section-membership.ts';
import { sectionHolds, type SectionHold } from '../core/section-routing.ts';
import { readTone } from '../core/tones.ts';

const recordSectionIcons = {
	'needs-owner': 'user',
	'decided-by-agent': 'robot',
	settled: 'user',
	assumed: 'test-tube',
} satisfies Record<SectionHold, string>;

export class SectionIsland extends HTMLElement {
	private headerObserver: ResizeObserver | undefined;
	private membershipObserver: MutationObserver | undefined;

	connectedCallback(): void {
		if (this.closest('[data-inspector-content], [data-inspector-copy]')) return;
		if (!this.hasAttribute('prepared')) {
			const title = this.getAttribute('title')?.trim();
			if (!this.id || !title) {
				reportIssue(this, 'A section needs its stable id and title.');
				return;
			}
			const hold = sectionHolds.find((state) => state === this.getAttribute('holds'));
			const tone = readTone(this, undefined);
			const header = createHead('h3', 'ex-section-head', {
				title,
				icon: readIcon(this) ?? (hold && !tone ? recordSectionIcons[hold] : undefined),
				tone,
			});
			const count = document.createElement('span');
			count.className = 'ex-section-count';
			header.append(count);
			this.dataset['title'] = title;
			this.removeAttribute('title');
			// A published v1 section may still contain its original authored body.
			if (
				!Array.from(this.childNodes).some((child) =>
					child instanceof Element
						? child.localName !== 'ex-section-item'
						: child.nodeType === Node.TEXT_NODE && child.textContent?.trim(),
				)
			)
				this.classList.add('ex-section-floating');
			this.prepend(header);
			this.setAttribute('prepared', '');
		}
		const header = this.querySelector(':scope > .ex-section-head');
		if (!header) return;
		const count = header.querySelector('.ex-section-count');
		const refreshMembership = (): void => {
			const label = `· ${readSectionMembership(this)}`;
			if (count && count.textContent !== label) count.textContent = label;
		};
		this.membershipObserver?.disconnect();
		this.membershipObserver = new MutationObserver(refreshMembership);
		this.membershipObserver.observe(this, { childList: true, subtree: true });
		refreshMembership();
		const measureHeader = (): void => {
			this.style.setProperty(
				'--ex-section-header-height',
				`${header.getBoundingClientRect().height}px`,
			);
		};
		this.headerObserver?.disconnect();
		this.headerObserver = new ResizeObserver(measureHeader);
		this.headerObserver.observe(header);
		measureHeader();
	}

	disconnectedCallback(): void {
		this.membershipObserver?.disconnect();
		this.headerObserver?.disconnect();
	}
}
