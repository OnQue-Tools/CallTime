import { COLOR } from './colors.js'
import { fmtTime, presetLabel } from './util.js'

function button(name, text, actions, extra = {}) {
	return {
		type: 'simple',
		name,
		style: { text, size: 'auto', color: COLOR.white, bgcolor: COLOR.black, ...(extra.style || {}) },
		steps: [{ down: actions, up: [] }],
		feedbacks: extra.feedbacks || [],
	}
}

export function getPresets(state, label) {
	const presets = {}
	const timerIds = []
	const durationIds = []
	const flashIds = []
	const outputIds = []

	presets.start_pause = button('Start / Pause', 'Start', [{ actionId: 'toggle', options: {} }], {
		feedbacks: [
			{ feedbackId: 'phase', options: { phase: 'running' }, style: { text: 'Pause', bgcolor: COLOR.green, color: COLOR.black } },
			{ feedbackId: 'phase', options: { phase: 'paused' }, style: { text: 'Resume', bgcolor: COLOR.yellow, color: COLOR.black } },
			{ feedbackId: 'phase', options: { phase: 'done' }, style: { text: 'Start new', bgcolor: COLOR.red, color: COLOR.white } },
		],
	})
	timerIds.push('start_pause')

	presets.time = button('Time remaining', `$(${label}:time)`, [{ actionId: 'toggle', options: {} }], {
		style: { size: '30' },
		feedbacks: [{ feedbackId: 'progress_color', options: {} }],
	})
	timerIds.push('time')

	presets.reset = button('Reset', 'Reset', [{ actionId: 'reset', options: {} }], {
		style: { bgcolor: COLOR.grey },
	})
	timerIds.push('reset')

	for (const [id, seconds, text] of [
		['minus_5m', -300, '-5 min'],
		['minus_1m', -60, '-1 min'],
		['plus_1m', 60, '+1 min'],
		['plus_5m', 300, '+5 min'],
	]) {
		presets[id] = button(text, text, [{ actionId: 'adjust', options: { seconds } }], {
			style: { bgcolor: seconds < 0 ? COLOR.darkRed : COLOR.darkGreen },
		})
		timerIds.push(id)
	}

	state.quickPresets.forEach((q, i) => {
		const id = `duration_${i + 1}`
		presets[id] = button(
			`Set ${q.label}`,
			q.label,
			[{ actionId: 'set_duration', options: { duration: fmtTime(q.ms), start: false } }],
			{ feedbacks: [{ feedbackId: 'phase', options: { phase: 'idle' }, style: { bgcolor: COLOR.grey } }] },
		)
		durationIds.push(id)
	})

	presets.flash_white = button('Quick flash white', 'Flash\nwhite', [{ actionId: 'flash_quick', options: { color: 'white' } }], {
		style: { bgcolor: COLOR.white, color: COLOR.black },
	})
	presets.flash_red = button('Quick flash red', 'Flash\nred', [{ actionId: 'flash_quick', options: { color: 'red' } }], {
		style: { bgcolor: COLOR.darkRed },
	})
	flashIds.push('flash_white', 'flash_red')

	state.presets.forEach((p, i) => {
		const id = `flash_msg_${i + 1}`
		presets[id] = button(
			`Flash: ${presetLabel(p, i)}`,
			presetLabel(p, i),
			[{ actionId: 'flash_preset', options: { preset: p.id, color: 'preset' } }],
			{
				style: p.color === 'red' ? { bgcolor: COLOR.darkRed } : { bgcolor: COLOR.grey },
				feedbacks: [
					{
						feedbackId: 'flash_active',
						options: { preset: p.id },
						style:
							p.color === 'red'
								? { bgcolor: COLOR.red, color: COLOR.white }
								: { bgcolor: COLOR.white, color: COLOR.black },
					},
				],
			},
		)
		flashIds.push(id)
	})

	presets.blackout = button('Blackout', 'Blackout', [{ actionId: 'blackout', options: { state: 'toggle' } }], {
		style: { bgcolor: COLOR.grey },
		feedbacks: [{ feedbackId: 'blackout', options: {}, style: { bgcolor: COLOR.red, color: COLOR.white } }],
	})
	outputIds.push('blackout')

	const structure = [
		{ id: 'timer', name: 'Timer', definitions: timerIds },
		{ id: 'durations', name: 'Durations', description: 'Quick durations as configured in CallTime', definitions: durationIds },
		{ id: 'flash', name: 'Flash messages', definitions: flashIds },
		{ id: 'output', name: 'Output', definitions: outputIds },
	]

	return { structure, presets }
}
