import { expect, test } from 'vitest';

import { navigationTargetHref, sharedNavigationSchema } from './shared-navigation.ts';

const collection = {
	version: 1,
	pages: [{ id: 'work', title: 'Work', href: '../pages/work.html', icon: 'path' }],
	map: [
		{
			title: 'Delivery',
			description: 'Find delivery relationships.',
			icon: 'envelope',
			children: [
				{
					title: 'Preserve custody',
					description: 'Inspect durable custody.',
					icon: 'user',
					target: { page: 'work', fragment: 'saved%20state' },
				},
			],
		},
	],
	walkthroughs: [
		{
			id: 'follow-delivery',
			title: 'How does delivery survive?',
			description: 'Inspect the real state owner.',
			steps: [
				{ target: { page: 'work', fragment: 'saved%20state' }, narration: 'Find the durable row.' },
			],
		},
	],
};

test('hierarchical navigation accepts qualified targets and rejects invalid parent graphs', (): void => {
	const home = { id: 'home', title: 'Initiative', href: 'index.html', icon: 'file', kind: 'home' };
	const project = {
		id: 'sessions/overview',
		title: 'Sessions',
		href: 'sessions/index.html',
		icon: 'folder',
		parent: 'home',
	};
	const page = {
		id: 'sessions/program-design',
		title: 'Program design',
		href: 'sessions/program.html',
		icon: 'file',
		parent: project.id,
	};
	const parse = (pages: unknown): ReturnType<typeof sharedNavigationSchema.safeParse> =>
		sharedNavigationSchema.safeParse({
			version: 1,
			pages,
			map: [
				{ title: 'Program design', description: 'Design', icon: 'file', target: { page: page.id } },
			],
		});

	expect(parse([home, project, page]).success).toBe(true);
	expect(parse([home, { ...project, parent: 'missing' }, page]).error?.message).toContain(
		'Unknown page parent',
	);
	expect(parse([home, { ...project, parent: page.id }, page]).error?.message).toContain('Cycle');
	expect(parse([home, { ...project, parent: undefined }, page]).error?.message).toContain(
		'exactly one root',
	);
	expect(parse([home, project, page, page]).error?.message).toContain('Duplicate page id');
});

test('shared targets resolve beside the JSON and encode literal fragment characters once', (): void => {
	const navigation = sharedNavigationSchema.parse(collection);
	const href = navigationTargetHref(
		navigation,
		{ page: 'work', fragment: 'saved%20state' },
		'https://example.test/design/navigation/catalog.json',
	);
	expect(href).toBe('https://example.test/design/pages/work.html#saved%2520state');
});

test('page kinds are metadata when a registry has no parents', (): void => {
	expect(
		sharedNavigationSchema.safeParse({
			version: 1,
			pages: [
				{ id: 'home', title: 'Home', href: 'index.html', icon: 'file', kind: 'home' },
				{ id: 'rules', title: 'Rules', href: 'rules.html', icon: 'file', kind: 'specification' },
			],
		}).success,
	).toBe(true);
});

test('shared navigation rejects dangling targets in both Map and Walkthroughs', (): void => {
	const map = [
		{
			title: 'Lost',
			description: 'Find the missing target.',
			icon: 'user',
			target: { page: 'missing' },
		},
	];
	expect(sharedNavigationSchema.safeParse({ ...collection, map }).success).toBe(false);
	const walkthroughs = [
		{ ...collection.walkthroughs[0], steps: [{ target: { page: 'missing' }, narration: 'Lost.' }] },
	];
	expect(sharedNavigationSchema.safeParse({ ...collection, walkthroughs }).success).toBe(false);
});

test('Map nodes accept a title without prose and reject the replaced label-only shape', (): void => {
	expect(
		sharedNavigationSchema.safeParse({ ...collection, map: [{ label: 'Old label', icon: 'user' }] })
			.success,
	).toBe(false);
	expect(
		sharedNavigationSchema.safeParse({
			...collection,
			map: [{ title: 'Rule name', icon: 'user' }],
		}).success,
	).toBe(true);
});

test('shared identities, icons and link protocols cannot silently become ambiguous', (): void => {
	expect(
		sharedNavigationSchema.safeParse({
			...collection,
			pages: [...collection.pages, ...collection.pages],
		}).success,
	).toBe(false);
	expect(
		sharedNavigationSchema.safeParse({
			...collection,
			walkthroughs: [...collection.walkthroughs, ...collection.walkthroughs],
		}).success,
	).toBe(false);
	expect(
		sharedNavigationSchema.safeParse({
			...collection,
			map: [{ title: 'Bad icon', description: 'An invalid subject.', icon: 'not-a-subject' }],
		}).success,
	).toBe(false);
	expect(
		sharedNavigationSchema.safeParse({
			...collection,
			pages: [{ ...collection.pages[0], href: 'javascript:alert(1)' }],
		}).success,
	).toBe(false);
});

test('walkthrough deep links preserve local IDs on distinct route home pages', (): void => {
	const route = collection.walkthroughs[0];
	const pages = [
		...collection.pages,
		{ id: 'peer', title: 'Peer', href: 'peer.html', icon: 'path' },
	];
	const walkthroughs = [
		{ ...route, home: 'work' },
		{ ...route, home: 'peer' },
	];
	expect(
		sharedNavigationSchema.parse({ ...collection, pages, walkthroughs }).walkthroughs,
	).toHaveLength(2);
	expect(
		sharedNavigationSchema.safeParse({
			...collection,
			pages,
			walkthroughs: [walkthroughs[0], route],
		}).success,
	).toBe(false);
});
