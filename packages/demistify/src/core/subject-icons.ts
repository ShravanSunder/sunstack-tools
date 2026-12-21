/**
 * The curated subject icons: what a thing is (a database, a user, a deploy), as opposed to a tone,
 * which says what state or kind it is. A short fixed list keeps choice small and the icon font tiny.
 */
export const subjectIcons = [
	'database',
	'hard-drives',
	'cloud',
	'globe',
	'cpu',
	'stack',
	'plug',
	'code',
	'terminal',
	'git-branch',
	'scales',
	'target',
	'article',
	'path',
	'package',
	'gear',
	'bug',
	'test-tube',
	'user',
	'users',
	'robot',
	'lock',
	'key',
	'shield-check',
	'file',
	'folder',
	'kanban',
	'book-open',
	'clock',
	'envelope',
	'chat-circle',
	'bell',
	'shopping-cart',
	'credit-card',
	'truck',
	'chart-line',
	'rocket',
	'flag',
	'arrow-bend-up-right',
] as const;

/** Names models often reach for, mapped to the curated icon they mean. */
export const subjectIconAliases: Readonly<Record<string, (typeof subjectIcons)[number]>> = {
	server: 'hard-drives',
	servers: 'hard-drives',
	// oxlint-disable-next-line id-length -- aliases are the words models write.
	db: 'database',
	storage: 'database',
	person: 'user',
	people: 'users',
	team: 'users',
	bot: 'robot',
	// oxlint-disable-next-line id-length -- aliases are the words models write.
	ai: 'robot',
	agent: 'robot',
	security: 'shield-check',
	settings: 'gear',
	config: 'gear',
	mail: 'envelope',
	email: 'envelope',
	message: 'chat-circle',
	chat: 'chat-circle',
	notification: 'bell',
	doc: 'file',
	document: 'file',
	docs: 'book-open',
	time: 'clock',
	metrics: 'chart-line',
	chart: 'chart-line',
	deploy: 'rocket',
	release: 'rocket',
	api: 'plug',
	queue: 'stack',
	network: 'globe',
	web: 'globe',
	branch: 'git-branch',
	test: 'test-tube',
	cart: 'shopping-cart',
	payment: 'credit-card',
	shipping: 'truck',
	cli: 'terminal',
	library: 'package',
	module: 'package',
	secret: 'key',
};

const subjectIconSet: ReadonlySet<string> = new Set(subjectIcons);

export function resolveSubjectIcon(requested: string): string | undefined {
	return subjectIconSet.has(requested)
		? requested
		: Object.hasOwn(subjectIconAliases, requested)
			? subjectIconAliases[requested]
			: undefined;
}
