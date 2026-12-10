interface AuthoringIssue {
	readonly element: Element | undefined;
	readonly message: string;
}

const reportedIssues: AuthoringIssue[] = [];
/** Messages already reported for each actual element, so two unnamed elements stay distinct. */
const reportedElementMessages = new WeakMap<Element, Set<string>>();
const reportedPageMessages = new Set<string>();
let panel: HTMLElement | undefined;
let renderFrame: number | undefined;

function describeElement(element: Element | undefined): string {
	if (!element) return 'page';
	return element.id ? `${element.localName}#${element.id}` : element.localName;
}

function renderPanel(): void {
	renderFrame = undefined;
	if (!panel) {
		panel = document.createElement('aside');
		panel.className = 'ex-issues';
		panel.setAttribute('role', 'status');
		panel.setAttribute('aria-label', 'Authoring issues');
		document.body.append(panel);
	}
	const heading = document.createElement('strong');
	heading.textContent = `${reportedIssues.length} authoring issue${reportedIssues.length === 1 ? '' : 's'}`;
	const list = document.createElement('ol');
	for (const issue of reportedIssues) {
		const item = document.createElement('li');
		const button = document.createElement('button');
		button.type = 'button';
		button.textContent = `${describeElement(issue.element)}: ${issue.message}`;
		button.addEventListener('click', (): void => {
			issue.element?.scrollIntoView({ block: 'center' });
			issue.element?.classList.add('ex-issue-target');
		});
		item.append(button);
		list.append(item);
	}
	panel.replaceChildren(heading, list);
}

/** Authoring issues are for agents and authors; the panel appears only when the address asks for it. */
function authorCheckRequested(): boolean {
	return new URLSearchParams(location.search).has('ex-check');
}

/** True the first time this element (or the page) reports this message. */
function firstReport(element: Element | undefined, message: string): boolean {
	let messages = reportedPageMessages;
	if (element) {
		messages = reportedElementMessages.get(element) ?? new Set<string>();
		reportedElementMessages.set(element, messages);
	}
	if (messages.has(message)) return false;
	messages.add(message);
	return true;
}

/**
 * Records an authoring problem once per element and message, including a reconnected element.
 * Agents read the console warning and the issue count on the root element; readers see neither
 * unless the page was opened with `?ex-check`. Issues include authoring warnings; only the CLI
 * separates errors from warnings.
 */
export function reportIssue(element: Element | undefined, message: string): void {
	if (!firstReport(element, message)) return;
	reportedIssues.push({ element, message });
	element?.classList.add('ex-issue-target');
	document.documentElement.dataset['exIssues'] = String(reportedIssues.length);
	// oxlint-disable-next-line no-console -- headless page checks read authoring issues from the console.
	console.warn(`[demistify] ${describeElement(element)}: ${message}`);
	if (!authorCheckRequested()) return;
	document.documentElement.dataset['exCheck'] = '';
	renderFrame ??= requestAnimationFrame(renderPanel);
}

/** Reports duplicate ids and unknown ex-* elements once the vocabulary is registered. */
export function reportStructuralIssues(): void {
	const seenIds = new Set<string>();
	for (const element of document.querySelectorAll('[id]:not(svg *)')) {
		if (seenIds.has(element.id))
			reportIssue(element, `Duplicate id "${element.id}"; ids must be unique.`);
		seenIds.add(element.id);
	}
	for (const element of document.querySelectorAll('*')) {
		if (element.localName.startsWith('ex-') && !customElements.get(element.localName))
			reportIssue(element, `Unknown element <${element.localName}>.`);
	}
}
