import { afterEach, beforeEach, expect, test } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';

import { commentStorageKey } from '../../../../packages/demistify/src/core/comment-store.ts';
import { assignHeadingFragments } from '../../../../packages/demistify/src/core/heading-fragments.ts';
import { createCommentSnapshot } from '../../../../packages/demistify/src/core/review-model.ts';
import { browserScreenshotPath } from './browser-evidence.ts';
import { fixtureLocator, openFixture, requiredElement } from './fixture-page.ts';
import {
	openBoundaryReviewFixture,
	openReviewFixture,
	readChoiceResponse,
	readCurrentReview,
	textCaretRect,
} from './review-fixture.ts';

beforeEach((): void => {
	localStorage.removeItem(
		commentStorageKey({ documentId: 'demistify-review-boundary-fixture', documentRevision: 'r1' }),
	);
});
afterEach(async (): Promise<void> => {
	document.body.replaceChildren();
	await commands.setReducedMotion('no-preference');
	await page.viewport(1600, 1000);
});

test('detached Markdown finishes with local duplicate and connected heading collisions resolved', async (): Promise<void> => {
	const { document: fixture } = await openBoundaryReviewFixture();
	const occupied = fixture.createElement('h3');
	occupied.id = 'detached-notes--repeat';
	occupied.textContent = 'Authored heading';
	fixture.body.append(occupied);
	const markdown = fixture.createElement('ex-markdown');
	markdown.id = 'detached-notes';
	const source = fixture.createElement('script');
	source.type = 'text/markdown';
	source.textContent = '### Repeat\n\nFirst.\n\n### Repeat\n\nSecond.';
	markdown.append(source);
	fixture.body.append(markdown);
	markdown.remove();
	await expect.poll((): boolean => markdown.hasAttribute('prepared')).toBe(true);
	expect([...markdown.querySelectorAll('h3')].map((heading): string => heading.id)).toEqual([
		'detached-notes--repeat-2',
		'detached-notes--repeat-3',
	]);
	expect(occupied.id).toBe('detached-notes--repeat');
	const retained = fixture.createElement('section');
	retained.id = 'heading-repeat';
	retained.innerHTML =
		'<h3>Repeat</h3><span id="heading-repeat-2">Authored block</span><h3 id="heading-repeat-3">Authored heading</h3><h3>Repeat</h3><a href="#repeat">Read repeat</a>';
	assignHeadingFragments(retained);
	expect([...retained.querySelectorAll('h3')].map((heading): string => heading.id)).toEqual([
		'heading-repeat-4',
		'heading-repeat-3',
		'heading-repeat-5',
	]);
	expect(retained.querySelector('span')?.id).toBe('heading-repeat-2');
	expect(retained.id).toBe('heading-repeat');
	expect(retained.querySelector('a')?.getAttribute('href')).toBe('#heading-repeat-4');
});

test('a live comment draft and focused editor survive both sidebar presentation thresholds', async (): Promise<void> => {
	const { document: fixture, frame } = await openBoundaryReviewFixture();
	await fixtureLocator(frame, requiredElement(fixture, '#technical')).hover();
	await fixtureLocator(
		frame,
		requiredElement(fixture, '#technical > [data-comment-control]'),
	).click();
	await frame.getByRole('textbox', { name: 'Your comment', exact: true }).fill('Keep this draft.');
	const editor = fixture.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your comment"]');
	if (!editor) throw new Error('Comment editor is absent.');
	await page.viewport(390, 900);
	await expect.element(frame.getByRole('dialog', { name: 'Comments', exact: true })).toBeVisible();
	expect(fixture.querySelector('textarea[aria-label="Your comment"]')).toBe(editor);
	expect(fixture.activeElement).toBe(editor);
	expect(editor.value).toBe('Keep this draft.');
	await page.viewport(1600, 1000);
	await expect
		.element(frame.getByRole('complementary', { name: 'Comments', exact: true }))
		.toBeVisible();
	expect(fixture.querySelector('dialog[open]')).toBeNull();
	expect(fixture.activeElement).toBe(editor);
	expect(editor.value).toBe('Keep this draft.');
	await userEvent.keyboard('{Meta>}{Enter}{/Meta}');
	expect(readCurrentReview(fixture).comments[0]?.body).toBe('Keep this draft.');
	await frame.getByRole('button', { name: 'Close comments', exact: true }).click();
	expect(fixture.activeElement?.getAttribute('aria-label')).toBe('Comment on Technical scope (1)');
});

test('generated disclosure controls stay out of cross-block text quotes and canonical anchors', async (): Promise<void> => {
	const { document: fixture, frame } = await openBoundaryReviewFixture();
	const first = requiredElement(fixture, '#review-now .ex-choice-summary p');
	const last = requiredElement(fixture, '#first-passage');
	first.scrollIntoView({ block: 'center' });
	const start = textCaretRect(first, 0);
	const end = textCaretRect(last, 17);
	await commands.dragReviewSelection({
		startX: start.left + 0.5,
		startY: start.top + start.height / 2,
		endX: end.left,
		endY: end.top + end.height / 2,
	});
	await frame.getByRole('button', { name: 'Comment on selected text', exact: true }).click();
	await frame
		.getByRole('textbox', { name: 'Your comment', exact: true })
		.fill('Across a local disclosure.');
	await frame.getByRole('button', { name: 'Add comment', exact: true }).click();
	const anchor = readCurrentReview(fixture).comments[0]?.anchor;
	if (anchor?.kind !== 'text') throw new Error('No text anchor was saved.');
	expect(anchor.sourceText).toContain('Resolve the bounded question today.');
	expect(anchor.selectedText.endsWith('The first passage')).toBe(true);
	expect(anchor.sourceText).not.toContain('Details');
	expect(anchor.selectedText).not.toContain('Details');
});

test('a real cross-block drag saves the exact quote on the document and refuses changed source', async (): Promise<void> => {
	const { document: fixture, frame } = await openBoundaryReviewFixture();
	const first = requiredElement(fixture, '#first-passage');
	const second = requiredElement(fixture, '#second-passage');
	first.scrollIntoView({ block: 'center' });
	const start = textCaretRect(first, 4);
	const end = textCaretRect(second, 18);
	await commands.dragReviewSelection({
		startX: start.left + 0.5,
		startY: start.top + start.height / 2,
		endX: end.left,
		endY: end.top + end.height / 2,
	});
	const quote = 'first passage keeps the original source visible.\n\nThe second passage';
	await expect
		.poll((): string => fixture.defaultView?.getSelection()?.toString() ?? '')
		.toBe(quote);
	await frame.getByRole('button', { name: 'Comment on selected text', exact: true }).click();
	await frame
		.getByRole('textbox', { name: 'Your comment', exact: true })
		.fill('Keep both passages together.');
	await frame.getByRole('button', { name: 'Add comment', exact: true }).click();
	const anchor = readCurrentReview(fixture).comments[0]?.anchor;
	expect(anchor?.kind).toBe('text');
	expect(anchor?.targetId).toBe('content');
	if (anchor?.kind !== 'text') throw new Error('No text anchor was saved.');
	expect(anchor.selectedText).toBe(quote);
	expect(anchor.sourceText).toBe(
		'first passage keeps the original source visible.\n  The second passage',
	);
	expect(readCurrentReview(fixture).answers).toEqual([]);
	first.textContent = 'The source has changed.';
	await frame
		.getByRole('button', { name: 'Show anchor: Choose the review scope', exact: true })
		.click();
	await expect
		.element(frame.getByText('The selected text or its context has changed.', { exact: true }))
		.toBeVisible();
	expect(readCurrentReview(fixture).comments[0]?.anchor).toEqual(anchor);
});

test.each([1600, 390])(
	'a saved cross-block quote reopens its tab and disclosure and reveals the actual passage at %ipx',
	async (width): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openBoundaryReviewFixture();
		const context = fixture.createElement('section');
		context.innerHTML = `${'<p>Earlier evidence remains available while reading this long document.</p>'.repeat(40)}
			<ex-tabs>
				<section label="Evidence overview"><p>Open the archived evidence for the saved quotation.</p></section>
				<section label="Archived evidence"><details open><summary>Passage context</summary>
					<p id="saved-first">The first saved passage remains exact.</p>
					<p id="saved-second">The second saved passage completes the quote.</p>
				</details></section>
			</ex-tabs>`;
		requiredElement(fixture, 'ex-document').append(context);
		await frame.getByRole('tab', { name: 'Archived evidence', exact: true }).click();
		const first = requiredElement(fixture, '#saved-first');
		const second = requiredElement(fixture, '#saved-second');
		first.scrollIntoView({ block: 'center' });
		const start = textCaretRect(first, 4);
		const end = textCaretRect(second, 18);
		await commands.dragReviewSelection({
			startX: start.left + 0.5,
			startY: start.top + start.height / 2,
			endX: end.left,
			endY: end.top + end.height / 2,
		});
		await expect
			.poll((): string => fixture.defaultView?.getSelection()?.toString() ?? '')
			.toBe('first saved passage remains exact.\n\nThe second saved p');
		await frame.getByRole('button', { name: 'Comment on selected text', exact: true }).click();
		await frame.getByRole('textbox', { name: 'Your comment', exact: true }).fill('Return here.');
		await frame.getByRole('button', { name: 'Add comment', exact: true }).click();
		const saved = readCurrentReview(fixture).comments[0];
		expect(saved?.anchor.targetId).toBe('content');
		await frame.getByRole('button', { name: 'Close comments', exact: true }).click();
		await fixtureLocator(frame, requiredElement(context, 'summary')).click();
		await frame.getByRole('tab', { name: 'Evidence overview', exact: true }).click();
		requiredElement(fixture, 'h1').scrollIntoView({ block: 'start' });
		expect(fixture.scrollingElement?.scrollTop).toBeLessThan(100);
		await fixtureLocator(frame, requiredElement(fixture, '.ex-comments-trigger')).click();
		await frame
			.getByRole('button', { name: 'Show anchor: Choose the review scope', exact: true })
			.click();

		await expect
			.element(frame.getByRole('tab', { name: 'Archived evidence', exact: true }))
			.toHaveAttribute('aria-selected', 'true');
		expect(requiredElement(context, 'details').hasAttribute('open')).toBe(true);
		const passage = fixture.createRange();
		if (!first.firstChild || !second.firstChild) throw new Error('Saved passage is absent.');
		passage.setStart(first.firstChild, 4);
		passage.setEnd(second.firstChild, 18);
		await expect
			.poll((): boolean => {
				const bounds = passage.getBoundingClientRect();
				return bounds.height > 0 && bounds.top >= 48 && bounds.bottom <= 1000;
			})
			.toBe(true);
		expect(readCurrentReview(fixture).comments[0]).toEqual(saved);
		expect(readCurrentReview(fixture).answers).toEqual([]);
		if (width < 900) expect(fixture.querySelector('dialog[open]')).toBeNull();
	},
);

test('dragging actual card body text creates an option anchor without selecting its answer', async (): Promise<void> => {
	const { document: fixture, frame } = await openBoundaryReviewFixture();
	const passage = requiredElement(fixture, '#layout .ex-choice-summary li');
	passage.scrollIntoView({ block: 'center' });
	const start = textCaretRect(passage, 0);
	const end = textCaretRect(passage, 19);
	await commands.dragReviewSelection({
		startX: start.left + 0.5,
		startY: start.top + start.height / 2,
		endX: end.left,
		endY: end.top + end.height / 2,
	});
	await expect
		.poll((): string => fixture.defaultView?.getSelection()?.toString() ?? '')
		.toBe('Desktop containment');
	expect(readChoiceResponse(requiredElement(fixture, '#scope-question')).selected).toEqual([]);
	await frame.getByRole('button', { name: 'Comment on selected text', exact: true }).click();
	await frame
		.getByRole('textbox', { name: 'Your comment', exact: true })
		.fill('Preserve this item.');
	await frame.getByRole('button', { name: 'Add comment', exact: true }).click();
	const anchor = readCurrentReview(fixture).comments[0]?.anchor;
	expect(anchor?.kind).toBe('text');
	expect(anchor?.targetId).toBe('layout');
	if (anchor?.kind !== 'text') throw new Error('No passage anchor was saved.');
	expect(anchor.selectedText).toBe('Desktop containment');
	expect(readCurrentReview(fixture).answers).toEqual([]);
	const original = readCurrentReview(fixture).comments[0];
	await frame.getByRole('button', { name: 'Close comments', exact: true }).click();
	await fixtureLocator(frame, requiredElement(fixture, '#layout')).hover();
	await fixtureLocator(frame, requiredElement(fixture, '#layout > [data-comment-control]')).click();
	expect(
		fixture.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your comment"]')?.value,
	).toBe('Preserve this item.');
	expect(requiredElement(fixture, '.ex-comment-composer blockquote').textContent).toBe(
		'Desktop containment',
	);
	await frame.getByRole('button', { name: 'Cancel', exact: true }).click();
	await frame.getByRole('button', { name: 'Close comments', exact: true }).click();
	passage.scrollIntoView({ block: 'center' });
	const nextStart = textCaretRect(passage, 0);
	const nextEnd = textCaretRect(passage, 7);
	await commands.dragReviewSelection({
		startX: nextStart.left + 0.5,
		startY: nextStart.top + nextStart.height / 2,
		endX: nextEnd.left,
		endY: nextEnd.top + nextEnd.height / 2,
	});
	await expect
		.poll((): string => fixture.defaultView?.getSelection()?.toString() ?? '')
		.toBe('Desktop');
	await frame.getByRole('button', { name: 'Comment on selected text', exact: true }).click();
	expect(
		fixture.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your comment"]')?.value,
	).toBe('Preserve this item.');
	await frame
		.getByRole('textbox', { name: 'Your comment', exact: true })
		.fill('More precise feedback.');
	await frame.getByRole('button', { name: 'Save changes', exact: true }).click();
	expect(readCurrentReview(fixture).comments).toHaveLength(1);
	expect(readCurrentReview(fixture).comments[0]).toMatchObject({
		commentId: original?.commentId,
		anchor: { kind: 'text', targetId: 'layout', selectedText: 'Desktop' },
		body: 'More precise feedback.',
	});
	await frame.getByRole('button', { name: 'Close comments', exact: true }).click();
	passage.scrollIntoView({ block: 'center' });
	const secondBlock = requiredElement(fixture, '#layout .ex-choice-summary li + li');
	const blockStart = textCaretRect(passage, 0);
	const blockEnd = textCaretRect(secondBlock, 5);
	await commands.dragReviewSelection({
		startX: blockStart.left + 0.5,
		startY: blockStart.top + blockStart.height / 2,
		endX: blockEnd.left,
		endY: blockEnd.top + blockEnd.height / 2,
	});
	await expect
		.poll((): string => fixture.defaultView?.getSelection()?.toString() ?? '')
		.toContain('Phone');
	await frame.getByRole('button', { name: 'Comment on selected text', exact: true }).click();
	await frame.getByRole('button', { name: 'Save changes', exact: true }).click();
	expect(readCurrentReview(fixture).comments).toHaveLength(1);
	expect(readCurrentReview(fixture).comments[0]).toMatchObject({
		commentId: original?.commentId,
		anchor: { kind: 'text', targetId: 'layout' },
	});
});

test('a selection across options stays document-owned without editing question or option comments', async (): Promise<void> => {
	const snapshot = createCommentSnapshot({
		documentId: 'demistify-review-boundary-fixture',
		documentRevision: 'r1',
	});
	const original = [
		{ targetId: 'scope-question', label: 'Which scope?', body: 'Question feedback' },
		{ targetId: 'layout', label: 'Layout only', body: 'Option feedback' },
	].map(({ targetId, label, body }) => ({
		commentId: `saved-${targetId}`,
		anchor: { kind: 'entity', targetId, label },
		body,
		createdAt: '2026-10-24T10:00:00Z',
		updatedAt: '2026-10-24T10:00:00Z',
	}));
	localStorage.setItem(
		commentStorageKey(snapshot),
		JSON.stringify({ ...snapshot, comments: original }),
	);
	const { document: fixture, frame } = await openBoundaryReviewFixture();
	expect(readCurrentReview(fixture).comments).toEqual(original);
	const first = requiredElement(fixture, '#layout .ex-choice-summary li');
	const second = requiredElement(fixture, '#technical .ex-choice-summary p');
	requiredElement(fixture, '#scope-question').scrollIntoView({
		block: 'start',
		behavior: 'instant',
	});
	const start = textCaretRect(first, 0);
	const end = textCaretRect(second, second.firstChild?.textContent?.length ?? 0);
	await commands.dragReviewSelection({
		startX: start.left + 0.5,
		startY: start.top + start.height / 2,
		endX: end.left,
		endY: end.top + end.height / 2,
	});
	await expect
		.poll((): string => fixture.defaultView?.getSelection()?.toString() ?? '')
		.toMatch(/Desktop containment[\s\S]*comment anchors\.$/);
	await frame.getByRole('button', { name: 'Comment on selected text', exact: true }).click();
	expect(
		fixture.querySelector<HTMLTextAreaElement>('textarea[aria-label="Your comment"]')?.value,
	).toBe('');
	await frame
		.getByRole('textbox', { name: 'Your comment', exact: true })
		.fill('Cross-option feedback');
	await frame.getByRole('button', { name: 'Add comment', exact: true }).click();
	const saved = readCurrentReview(fixture).comments;
	expect(saved).toHaveLength(3);
	expect(saved.slice(0, 2)).toEqual(original);
	expect(saved[2]?.anchor).toMatchObject({ kind: 'text', targetId: 'content' });
});

test('a choice-only document gets automatic Comments and retains the 8px phone gutter', async (): Promise<void> => {
	await page.viewport(390, 900);
	const { document: fixture, frame } = await openFixture('review', '', 'choice-only.html');
	await expect.poll((): number => fixture.querySelectorAll('ex-choice input').length).toBe(2);
	const content = requiredElement(fixture, 'ex-document').getBoundingClientRect();
	expect(content.left).toBe(8);
	expect(fixture.documentElement.clientWidth - content.right).toBe(8);
	expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(391);
	await expect.poll((): number => fixture.querySelectorAll('.ex-comments-trigger').length).toBe(1);
	await frame.getByRole('radio', { name: 'Concise', exact: true }).click();
	expect(
		readChoiceResponse(requiredElement(fixture, '#format-question')).selected[0]?.optionId,
	).toBe('concise-format');
});

test.each([1600, 390])(
	'v1 Choice, Comments, native disclosures and Map work together at %ipx',
	async (width): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openFixture('show-me-work', '', 'rolling-v1.html');
		await expect.element(frame.getByRole('group', { name: 'Which store?' })).toBeVisible();
		await frame.getByRole('radio', { name: 'Postgres', exact: true }).click();
		await frame.getByRole('button', { name: 'Comments (0)', exact: true }).click();
		expect(readCurrentReview(fixture).answers).toMatchObject([
			{
				questionId: 'D1',
				decisionId: 'legacy/D1',
				selected: [{ optionId: 'pg', label: 'Postgres' }],
			},
		]);
		await page.screenshot({ path: browserScreenshotPath(`rolling-v1-choice-${width}.png`) });
		await frame.getByRole('button', { name: 'Map', exact: true }).click();
		const mapBranch = requiredElement(fixture, '#work-map a.ex-tree-go[href$="#delivery"]').closest(
			'.ex-tree-node',
		);
		if (!mapBranch) throw new Error('Missing published section branch.');
		expect(requiredElement(mapBranch, '.ex-map-count').textContent).toBe(' · 2');
		await frame.getByRole('button', { name: 'Close Map', exact: true }).click();
		expect(
			requiredElement(fixture, '#delivery > .ex-section-count, #delivery .ex-section-count')
				.textContent,
		).toContain('2');
		await fixtureLocator(frame, requiredElement(fixture, '#smaller > summary')).click();
		await fixtureLocator(frame, requiredElement(fixture, '#story-minor > summary')).click();
		expect(requiredElement(fixture, '#smaller').hasAttribute('open')).toBe(true);
		expect(requiredElement(fixture, '#story-minor').hasAttribute('open')).toBe(true);
		expect(requiredElement(fixture, '#ordinary-notes').hasAttribute('open')).toBe(false);
		await page.screenshot({ path: browserScreenshotPath(`rolling-v1-story-${width}.png`) });
	},
);

test('a settled choice shows the selected record and exports only the reader answer', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('review', '', 'settled-choice.html');
	await expect.element(frame.getByText('Chosen', { exact: true })).toBeVisible();
	await frame.getByRole('radio', { name: 'Read the report', exact: true }).click();
	await frame.getByRole('button', { name: 'Comments (0)', exact: true }).click();
	expect(readCurrentReview(fixture).answers).toMatchObject([
		{ questionId: 'reader', selected: [{ optionId: 'read-report', label: 'Read the report' }] },
	]);
});

test('a stored comment survives moving its passage into a section item', async (): Promise<void> => {
	const source = 'comment-section-migration.html';
	const archived = await openFixture('show-me-work', '', source);
	const archivedReview = readCurrentReview(archived.document);
	const targetId = 'evidence--review-p-2';
	const label = 'Keep the second passage available.';
	expect(requiredElement(archived.document, `#${targetId}`).textContent).toContain(label);
	const snapshot = createCommentSnapshot(archivedReview);
	const key = commentStorageKey(snapshot);
	const comment = {
		commentId: 'archived-passage',
		anchor: { kind: 'entity', targetId, label },
		body: 'Keep the reference to this passage.',
		createdAt: '2026-11-24T10:00:00Z',
		updatedAt: '2026-11-24T10:00:00Z',
	};
	localStorage.setItem(key, JSON.stringify({ ...snapshot, comments: [comment] }));
	try {
		document.body.replaceChildren();
		const { document: migrated, frame } = await openFixture(
			'show-me-work',
			'',
			`${source}?mode=migrated`,
		);
		const passage = requiredElement(migrated, '#evidence > ex-section-item > p:nth-child(2)');
		expect(passage.id).toBe(targetId);
		expect(readCurrentReview(migrated)).toMatchObject({ ...snapshot, comments: [comment] });
		await frame.getByRole('button', { name: 'Comments (1)', exact: true }).click();
		await frame.getByRole('button', { name: `Show anchor: ${label}`, exact: true }).click();
		await expect
			.element(frame.getByText('The original item is not on this page.', { exact: true }))
			.not.toBeInTheDocument();
		expect(
			requiredElement(passage, '[data-comment-control]').getAttribute('data-comment-count'),
		).toBe('1');

		document.body.replaceChildren();
		const edited = await openFixture('show-me-work', '', `${source}?mode=edited`);
		const editedReview = readCurrentReview(edited.document);
		expect(editedReview.documentRevision).not.toBe(snapshot.documentRevision);
		expect(editedReview.comments).toEqual([]);
	} finally {
		localStorage.removeItem(key);
	}
});

test('a migrated Choice preserves its published option and Details fragment IDs', async (): Promise<void> => {
	const { document: fixture, frame } = await openFixture('review', '', 'migrated-choice.html');
	await frame.getByRole('link', { name: 'Archived option link', exact: true }).click();
	expect(fixture.location.hash).toBe('#old-keep');
	expect(requiredElement(fixture, '#D1 #old-keep').textContent).toContain(
		'Keep the archived wording.',
	);
	await frame.getByRole('link', { name: 'Archived Details link', exact: true }).click();
	expect(fixture.location.hash).toBe('#old-keep--choice-details');
	await expect.element(frame.getByText('The original Details remain reachable.')).toBeVisible();
	expect(requiredElement(fixture, '#old-keep--choice-details #old-detail-body').id).toBe(
		'old-detail-body',
	);
});

test('editable shortcuts keep native newlines and unified manual-copy/export content retains identities', async (): Promise<void> => {
	const { document: fixture, frame } = await openBoundaryReviewFixture();
	await frame.getByRole('textbox', { name: 'Scratch note', exact: true }).click();
	await userEvent.keyboard('c');
	expect(requiredElement(fixture, '.ex-comments-trigger').getAttribute('aria-expanded')).toBe(
		'false',
	);
	await fixtureLocator(frame, requiredElement(fixture, '#layout .ex-choice-summary li')).click();
	await fixtureLocator(frame, requiredElement(fixture, '#technical')).hover();
	await fixtureLocator(
		frame,
		requiredElement(fixture, '#technical > [data-comment-control]'),
	).click();
	await frame.getByRole('textbox', { name: 'Your comment', exact: true }).click();
	await userEvent.keyboard('First{Enter}Second{Shift>}{Enter}{/Shift}Third');
	expect(readCurrentReview(fixture).comments).toEqual([]);
	await userEvent.keyboard('{Meta>}{Enter}{/Meta}');
	const saved = readCurrentReview(fixture);
	expect(saved.comments[0]?.body).toBe('First\nSecond\nThird');
	const navigator = fixture.defaultView?.navigator;
	if (!navigator) throw new Error('Fixture navigator is unavailable.');
	Object.defineProperty(navigator, 'clipboard', {
		configurable: true,
		value: {
			writeText: async (): Promise<never> => {
				throw new Error('Clipboard denied');
			},
		},
	});
	await frame.getByRole('button', { name: 'Copy review', exact: true }).click();
	const manual = frame.getByRole('textbox', { name: 'Review for manual copy', exact: true });
	await expect.element(manual).toBeVisible();
	const manualText =
		fixture.querySelector<HTMLTextAreaElement>('textarea[aria-label="Review for manual copy"]')
			?.value ?? '';
	for (const text of [
		'demistify-review-boundary-fixture',
		'Document revision: r1',
		`Review ID: ${saved.reviewId}`,
		`Comment ID: ${saved.comments[0]?.commentId}`,
		'Target ID: technical',
		'Question ID: scope-question',
		'Layout only (layout)',
		'First\nSecond\nThird',
	])
		expect(manualText).toContain(text);
	const view = fixture.defaultView;
	if (!view) throw new Error('Fixture window is unavailable.');
	let exported: Blob | undefined;
	Object.defineProperty(view.URL, 'createObjectURL', {
		configurable: true,
		value: (blob: Blob): string => {
			exported = blob;
			return 'blob:review-test-unavailable';
		},
	});
	await frame.getByRole('button', { name: 'Export review', exact: true }).click();
	if (!exported) throw new Error('Export did not create a review Blob.');
	expect(JSON.parse(await exported.text())).toEqual(saved);
});

test('phone anchor reveal dismisses Comments, missing targets stay honest, and old disconnect cannot close new Details', async (): Promise<void> => {
	await page.viewport(390, 900);
	const { document: fixture, frame } = await openReviewFixture('boundary-sidebar.html');
	const context = requiredElement(fixture, '#context');
	context.scrollIntoView({ block: 'center' });
	// On a compact reader the exact section action is revealed by keyboard focus.
	const marker = context.querySelector<HTMLButtonElement>(':scope > button[data-comment-control]');
	if (!marker) throw new Error('Missing comment button');
	marker.focus();
	await userEvent.keyboard('{Enter}');
	await frame.getByRole('textbox', { name: 'Your comment', exact: true }).fill('Context feedback');
	await frame.getByRole('button', { name: 'Add comment', exact: true }).click();
	await frame.getByRole('button', { name: 'Show anchor: Review context', exact: true }).click();
	expect(fixture.querySelector('dialog[open]')).toBeNull();
	await userEvent.keyboard('c');
	context.remove();
	await expect.poll((): boolean => context.isConnected).toBe(false);
	await frame.getByRole('button', { name: 'Show anchor: Review context', exact: true }).click();
	await expect
		.element(frame.getByText('The original item is not on this page.', { exact: true }))
		.toBeVisible();
	// Direct component integration covers the behind-modal replacement edge.
	const details = fixture.querySelector<HTMLButtonElement>('#technical .ex-choice-details-button');
	if (!details) throw new Error('Details is absent.');
	details.click();
	const comments = requiredElement(fixture, 'ex-comments');
	comments.remove();
	await expect
		.element(frame.getByRole('dialog', { name: 'Technical scope', exact: true }))
		.toBeVisible();
	await frame.getByRole('button', { name: 'Close', exact: true }).click();
	expect(fixture.activeElement?.isConnected).toBe(true);
});

test.each([1600, 390])(
	'fullscreen restores active Comments before borrowing original choice state at width %i',
	async (width): Promise<void> => {
		await page.viewport(width, 1000);
		const { document: fixture, frame } = await openBoundaryReviewFixture();
		const choice = requiredElement(fixture, '#scope-question');
		await fixtureLocator(frame, requiredElement(fixture, '#layout .ex-choice-summary li')).click();
		await frame.getByRole('button', { name: 'Comments (0)', exact: true }).click();
		choice.scrollIntoView({ block: 'center' });
		if (width < 900) {
			// Component integration reaches the modal handoff; native pointer input is inert behind the sheet.
			const expand = choice.querySelector<HTMLButtonElement>(
				'button[aria-label="Expand Which scope?"]',
			);
			if (!expand) throw new Error('Expand control is absent.');
			expand.click();
		} else {
			await fixtureLocator(frame, choice).hover();
			await frame.getByRole('button', { name: 'Expand Which scope?', exact: true }).click();
		}
		await expect
			.element(frame.getByRole('dialog', { name: 'Which scope?', exact: true }))
			.toBeVisible();
		expect(requiredElement(fixture, '.ex-comments-trigger').getAttribute('aria-expanded')).toBe(
			'false',
		);
		await userEvent.keyboard('{Escape}');
		expect(readChoiceResponse(choice).selected[0]?.optionId).toBe('layout');
		if (width >= 900)
			expect(fixture.activeElement?.getAttribute('aria-label')).toBe('Expand Which scope?');
		else expect(fixture.activeElement?.isConnected).toBe(true);
	},
);

test('malformed declarations reject visibly without another Comments authority', async (): Promise<void> => {
	const { document: fixture, frame } = await openBoundaryReviewFixture();
	const invalid = fixture.createElement('ex-choice');
	invalid.id = 'bad-choice';
	invalid.setAttribute('title', 'Bad input');
	invalid.innerHTML =
		'<ex-option id="duplicate-option" title="First"><template slot="summary">First.</template></ex-option><ex-option id="duplicate-option" title="Second"><template slot="summary">Second.</template></ex-option>';
	requiredElement(fixture, '#content').append(invalid);
	await expect
		.element(frame.getByRole('alert').filter({ hasText: 'Choice could not load' }))
		.toBeVisible();
	const duplicate = fixture.createElement('ex-comments');
	duplicate.setAttribute('for', 'content');
	fixture.body.append(duplicate);
	await expect
		.element(frame.getByRole('alert').filter({ hasText: 'only one Comments surface' }))
		.toBeVisible();
	const unidentified = fixture.createElement('ex-document');
	unidentified.id = 'unidentified';
	// Missing metadata now derives defaults; an explicitly invalid override still rejects.
	unidentified.setAttribute('document-id', '');
	fixture.body.append(unidentified);
	const missingIdentity = fixture.createElement('ex-comments');
	missingIdentity.setAttribute('for', 'unidentified');
	fixture.body.append(missingIdentity);
	await expect
		.poll((): number => missingIdentity.querySelectorAll('[role="alert"]').length)
		.toBe(1);
	expect(fixture.querySelectorAll('.ex-comments-trigger')).toHaveLength(1);
});

test('reconnecting one Comments instance under another revision rejects scope mixing', async (): Promise<void> => {
	const { document: fixture, frame } = await openBoundaryReviewFixture();
	await fixtureLocator(frame, requiredElement(fixture, '#technical')).hover();
	await fixtureLocator(
		frame,
		requiredElement(fixture, '#technical > [data-comment-control]'),
	).click();
	await frame
		.getByRole('textbox', { name: 'Your comment', exact: true })
		.fill('Original revision comment.');
	await frame.getByRole('button', { name: 'Add comment', exact: true }).click();
	const saved = readCurrentReview(fixture);
	const comments = requiredElement(fixture, 'ex-comments');
	comments.remove();
	requiredElement(fixture, '#content').setAttribute('revision', 'r2');
	fixture.body.append(comments);
	await expect
		.element(
			frame.getByRole('alert').filter({ hasText: 'cannot change document identity or revision' }),
		)
		.toBeVisible();
	expect(fixture.querySelectorAll('.ex-comments-trigger')).toHaveLength(0);
	expect(readCurrentReview(fixture)).toEqual(saved);
	expect(
		localStorage.getItem(
			commentStorageKey({
				documentId: 'demistify-review-boundary-fixture',
				documentRevision: 'r2',
			}),
		),
	).toBeNull();
});

test.each(['dark', 'light'])(
	'shared reduced motion and usable controls retain annotation roles in %s phone theme',
	async (theme): Promise<void> => {
		await page.viewport(390, 900);
		await commands.setReducedMotion('reduce');
		const { document: fixture, frame } = await openBoundaryReviewFixture();
		if (fixture.documentElement.dataset['theme'] !== theme)
			await frame.getByRole('button', { name: 'Switch light or dark theme', exact: true }).click();
		await fixtureLocator(frame, requiredElement(fixture, '#layout .ex-choice-summary li')).click();
		await fixtureLocator(frame, requiredElement(fixture, '#technical')).hover();
		const marker = fixture.querySelector<HTMLButtonElement>('#technical > [data-comment-control]');
		if (!marker) throw new Error('Missing option comment button');
		expect(fixture.defaultView?.getComputedStyle(marker).opacity).toBe('0');
		marker.focus();
		await userEvent.keyboard('{Enter}');
		await frame.getByRole('textbox', { name: 'Your comment', exact: true }).fill('Theme feedback');
		await frame.getByRole('button', { name: 'Add comment', exact: true }).click();
		const panel = requiredElement(fixture, 'dialog[open]');
		expect(fixture.defaultView?.getComputedStyle(panel).animationName).toBe('none');
		expect(panel.getBoundingClientRect().width).toBeLessThanOrEqual(390);
		const trigger = requiredElement(fixture, '.ex-comments-trigger');
		expect(trigger.querySelector('.ex-comment-symbol-filled')).not.toBeNull();
		expect(trigger.getAttribute('aria-label')).toBe('Comments (1)');
		const annotation = fixture.defaultView?.getComputedStyle(trigger).color;
		expect(annotation).toBe(
			fixture.defaultView?.getComputedStyle(
				requiredElement(fixture, '#technical > [data-comment-control]'),
			).color,
		);
		expect(annotation).not.toBe(
			fixture.defaultView?.getComputedStyle(requiredElement(fixture, '#layout')).borderColor,
		);
		await frame.getByRole('button', { name: 'Close comments', exact: true }).click();
		expect(fixture.documentElement.scrollWidth).toBeLessThanOrEqual(391);
	},
);
