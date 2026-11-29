import { expect, test } from 'vitest';

import {
	buildNavigationRegistry,
	rebaseProjectNavigation,
	type LocatedNavigationPage,
} from './design-navigation.ts';

test('children of an aliased overview use the canonical page as their parent', (): void => {
	const initiativePages: LocatedNavigationPage[] = [
		{ id: 'home', title: 'Home', href: 'index.html', file: '/site/index.html', icon: 'file' },
		{
			id: 'shared',
			title: 'Shared overview',
			href: 'shared.html',
			file: '/site/shared.html',
			icon: 'folder',
		},
	];
	const registry = buildNavigationRegistry(initiativePages, [
		{
			name: 'sessions',
			pages: [
				{
					...initiativePages[1],
					id: 'overview',
					owned: false,
					file: '/site/shared.html',
					title: 'Sessions',
					href: '../shared.html',
					icon: 'folder',
				},
				{
					id: 'specification',
					title: 'Specification',
					href: 'specification.html',
					file: '/site/sessions/specification.html',
					icon: 'file',
					owned: true,
				},
			],
		},
	]);

	const navigation = rebaseProjectNavigation('/site/sessions', registry);

	expect(navigation.pages.map(({ id, parent }) => ({ id, parent }))).toEqual([
		{ id: 'home', parent: undefined },
		{ id: 'shared', parent: 'home' },
		{ id: 'sessions/specification', parent: 'shared' },
	]);
});
