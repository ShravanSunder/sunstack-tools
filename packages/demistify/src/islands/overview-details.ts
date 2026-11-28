import { createIconButton } from '../core/icons.ts';
import { reportIssue } from '../core/issues.ts';
import { openDrawer } from './drawer.ts';
import { copyInspectionContent } from './inspection-copy.ts';

/** The same document-scale details view serves milestone and project diagram links. */
export class OverviewDetailsIsland extends HTMLElement {
	connectedCallback(): void {
		const label = this.getAttribute('label')?.trim();
		if (label) this.setAttribute('aria-label', label);
		else reportIssue(this, '<ex-overview-details> needs a label for the sidebar title.');
	}

	open(): void {
		const authoredLabel = this.getAttribute('label')?.trim();
		const label = authoredLabel?.length ? authoredLabel : 'Details';
		openDrawer(label, (close) => {
			const content = copyInspectionContent(this);
			if (!content) return undefined;
			content.removeAttribute('id');
			const header = document.createElement('header');
			header.className = 'ex-inspect-header';
			const title = document.createElement('strong');
			title.textContent = label;
			header.append(title, createIconButton('x', 'Close', close));
			const body = document.createElement('div');
			body.className = 'ex-inspect-body';
			body.append(content);
			return {
				header,
				body,
				presentation: { kind: 'overview-details' },
				restore: (): void => {},
			};
		});
	}
}
