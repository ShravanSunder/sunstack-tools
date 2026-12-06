import {
	directoryDatePresets,
	isDirectoryDatePreset,
	type DirectoryDatePreset,
	type DirectoryFilterState,
} from '../core/directory-filters.ts';

interface DatePickerActions {
	readonly choosePreset: (preset: DirectoryDatePreset) => void;
	readonly applyCustom: (from: string, to: string) => void;
	readonly back: () => void;
}

export function directoryDatePicker(
	selected: DirectoryFilterState,
	actions: DatePickerActions,
): HTMLElement {
	const panel = document.createElement('div');
	panel.className = 'ex-directory-date-panel';
	const back = document.createElement('button');
	back.type = 'button';
	back.className = 'ex-directory-back';
	back.textContent = '‹ Filters';
	const presets = document.createElement('div');
	presets.className = 'ex-directory-date-presets';
	presets.setAttribute('role', 'group');
	presets.setAttribute('aria-label', 'Relative dates');
	for (const key of Object.keys(directoryDatePresets)) {
		if (!isDirectoryDatePreset(key)) continue;
		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'ex-directory-option';
		button.textContent = directoryDatePresets[key].label;
		button.setAttribute('aria-pressed', String(selected.get('range')?.[0] === key));
		button.addEventListener('click', (): void => actions.choosePreset(key));
		presets.append(button);
	}
	const custom = document.createElement('button');
	custom.type = 'button';
	custom.className = 'ex-directory-option';
	custom.textContent = 'Custom';
	custom.setAttribute('aria-pressed', String(selected.has('from') || selected.has('to')));
	const fields = document.createElement('form');
	fields.className = 'ex-directory-date-fields';
	fields.hidden = true;
	const from = dateField(fields, 'From', selected.get('from')?.[0] ?? '');
	const to = dateField(fields, 'To', selected.get('to')?.[0] ?? '');
	const apply = document.createElement('button');
	apply.type = 'submit';
	apply.textContent = 'Apply dates';
	fields.append(apply);
	fields.addEventListener('submit', (event): void => {
		event.preventDefault();
		actions.applyCustom(from.value, to.value);
	});
	custom.addEventListener('click', (): void => {
		presets.hidden = true;
		fields.hidden = false;
		back.textContent = '‹ Date range';
		from.focus({ preventScroll: true });
	});
	presets.append(custom);
	panel.append(back, presets, fields);
	back.addEventListener('click', (): void => {
		if (fields.hidden) actions.back();
		else {
			fields.hidden = true;
			presets.hidden = false;
			back.textContent = '‹ Filters';
			custom.focus({ preventScroll: true });
		}
	});
	presets.addEventListener('keydown', (event): void => {
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		const buttons = [...presets.querySelectorAll('button')];
		const current = buttons.findIndex((button) => button === event.target);
		if (current < 0 || !buttons.length) return;
		event.preventDefault();
		const step = event.key === 'ArrowDown' ? 1 : -1;
		buttons[(current + step + buttons.length) % buttons.length]?.focus();
	});
	return panel;
}

function dateField(form: HTMLElement, labelText: string, value: string): HTMLInputElement {
	const label = document.createElement('label');
	label.textContent = labelText;
	const input = document.createElement('input');
	input.type = 'date';
	input.value = value;
	label.append(input);
	form.append(label);
	return input;
}
