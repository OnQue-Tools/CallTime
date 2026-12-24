import { presetLabel } from './util.js'

const COLOR_CHOICES = [
	{ id: 'white', label: 'White' },
	{ id: 'red', label: 'Red' },
]

export function getActions(inst) {
	const presetChoices = inst.state.presets.map((p, i) => ({ id: p.id, label: presetLabel(p, i) }))
	const noPresets = presetChoices.length === 0

	return {
		start: {
			name: 'Start / Resume',
			description: 'Starts the countdown, resumes a paused one, or starts a new run after the timer finished',
			options: [],
			callback: () => inst.send({ cmd: 'start' }),
		},
		pause: {
			name: 'Pause',
			options: [],
			callback: () => inst.send({ cmd: 'pause' }),
		},
		toggle: {
			name: 'Start / Pause (toggle)',
			options: [],
			callback: () => inst.send({ cmd: 'toggle' }),
		},
		reset: {
			name: 'Reset',
			description: 'Stops the timer and returns it to the set duration',
			options: [],
			callback: () => inst.send({ cmd: 'reset' }),
		},
		set_duration: {
			name: 'Set duration',
			options: [
				{
					type: 'textinput',
					id: 'duration',
					label: 'Duration (MM:SS, H:MM:SS, 5m30s or minutes)',
					default: '05:00',
					useVariables: true,
				},
				{
					type: 'checkbox',
					id: 'start',
					label: 'Start immediately',
					default: false,
				},
			],
			callback: (action) =>
				inst.send({ cmd: 'set', duration: String(action.options.duration ?? '').trim(), start: !!action.options.start }),
		},
		adjust: {
			name: 'Adjust time',
			description: 'Adds (positive) or removes (negative) time from the timer',
			options: [
				{
					type: 'number',
					id: 'seconds',
					label: 'Seconds',
					default: 60,
					min: -36000,
					max: 36000,
					step: 1,
				},
			],
			callback: (action) => inst.send({ cmd: 'adjust', seconds: Number(action.options.seconds) || 0 }),
		},
		flash_preset: {
			name: 'Flash message',
			description: 'Shows one of the flash messages configured in CallTime',
			options: [
				{
					type: 'dropdown',
					id: 'preset',
					label: 'Message',
					choices: noPresets ? [{ id: '', label: '(no flash messages configured in CallTime)' }] : presetChoices,
					default: noPresets ? '' : presetChoices[0].id,
				},
				{
					type: 'dropdown',
					id: 'color',
					label: 'Colour',
					choices: [{ id: 'preset', label: 'As configured in CallTime' }, ...COLOR_CHOICES],
					default: 'preset',
				},
			],
			callback: (action) => {
				const id = String(action.options.preset ?? '')
				if (!id) {
					inst.log('warn', 'Flash message action has no message selected')
					return
				}
				const color = action.options.color === 'preset' ? undefined : action.options.color
				inst.send({ cmd: 'flashPreset', id, color })
			},
		},
		flash_message: {
			name: 'Flash custom text',
			options: [
				{ type: 'textinput', id: 'text', label: 'Text', default: '', useVariables: true },
				{ type: 'dropdown', id: 'color', label: 'Colour', choices: COLOR_CHOICES, default: 'white' },
				{ type: 'number', id: 'seconds', label: 'Seconds', default: 5, min: 1, max: 600, step: 1 },
			],
			callback: (action) =>
				inst.send({
					cmd: 'flash',
					text: String(action.options.text ?? ''),
					color: action.options.color === 'red' ? 'red' : 'white',
					seconds: Number(action.options.seconds) || 5,
				}),
		},
		flash_quick: {
			name: 'Quick flash (1 second, no text)',
			options: [{ type: 'dropdown', id: 'color', label: 'Colour', choices: COLOR_CHOICES, default: 'white' }],
			callback: (action) =>
				inst.send({ cmd: 'flash', text: '', color: action.options.color === 'red' ? 'red' : 'white', seconds: 1 }),
		},
		blackout: {
			name: 'Blackout output',
			options: [
				{
					type: 'dropdown',
					id: 'state',
					label: 'State',
					choices: [
						{ id: 'toggle', label: 'Toggle' },
						{ id: 'on', label: 'On' },
						{ id: 'off', label: 'Off' },
					],
					default: 'toggle',
				},
			],
			callback: (action) => inst.send({ cmd: 'blackout', state: action.options.state ?? 'toggle' }),
		},
	}
}
