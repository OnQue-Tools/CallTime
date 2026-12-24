import { COLOR, BAND_STYLE } from './colors.js'
import { presetLabel, progressBand } from './util.js'

const PHASE_CHOICES = [
	{ id: 'idle', label: 'Idle (not started)' },
	{ id: 'running', label: 'Running' },
	{ id: 'paused', label: 'Paused' },
	{ id: 'done', label: 'Finished (zero / overtime)' },
]

export function getFeedbacks(inst) {
	const presetChoices = [
		{ id: 'any', label: 'Any flash message' },
		...inst.state.presets.map((p, i) => ({ id: p.id, label: presetLabel(p, i) })),
	]

	return {
		phase: {
			type: 'boolean',
			name: 'Timer phase',
			description: 'True while the timer is in the selected phase',
			options: [{ type: 'dropdown', id: 'phase', label: 'Phase', choices: PHASE_CHOICES, default: 'running' }],
			defaultStyle: { bgcolor: COLOR.green, color: COLOR.black },
			showInvert: true,
			callback: (fb) => inst.state.timer.phase === fb.options.phase,
		},
		time_below: {
			type: 'boolean',
			name: 'Time remaining below',
			description: 'True while the timer is running or paused and the remaining time is at or under the threshold',
			options: [{ type: 'number', id: 'seconds', label: 'Seconds', default: 60, min: 0, max: 36000, step: 1 }],
			defaultStyle: { bgcolor: COLOR.yellow, color: COLOR.black },
			showInvert: true,
			callback: (fb) => {
				const { phase, remainingMs } = inst.state.timer
				if (phase !== 'running' && phase !== 'paused') return false
				return remainingMs <= (Number(fb.options.seconds) || 0) * 1000
			},
		},
		finished: {
			type: 'boolean',
			name: 'Timer finished',
			description: 'True once the countdown has reached zero (including overtime)',
			options: [],
			defaultStyle: { bgcolor: COLOR.red, color: COLOR.white },
			showInvert: true,
			callback: () => inst.state.timer.phase === 'done',
		},
		progress_color: {
			type: 'advanced',
			name: 'Progress colour',
			description: "Colours the button like CallTime's progress bar: green, then orange, yellow and red when finished",
			options: [],
			affectedProperties: ['bgcolor', 'color'],
			callback: () => BAND_STYLE[progressBand(inst.state)],
		},
		flash_active: {
			type: 'boolean',
			name: 'Flash message showing',
			description: 'True while a flash message is on the output',
			options: [{ type: 'dropdown', id: 'preset', label: 'Message', choices: presetChoices, default: 'any' }],
			defaultStyle: { bgcolor: COLOR.white, color: COLOR.black },
			showInvert: true,
			callback: (fb) => {
				const flash = inst.state.flash
				if (!flash) return false
				return fb.options.preset === 'any' || flash.presetId === fb.options.preset
			},
		},
		blackout: {
			type: 'boolean',
			name: 'Blackout active',
			options: [],
			defaultStyle: { bgcolor: COLOR.red, color: COLOR.white },
			showInvert: true,
			callback: () => inst.state.blackout,
		},
	}
}

/** Small signature of everything the feedbacks depend on, so they are only re-checked when it changes. */
export function feedbackSignature(state) {
	return [
		state.timer.phase,
		Math.ceil(state.timer.remainingMs / 1000),
		progressBand(state),
		state.flash ? (state.flash.presetId ?? state.flash.id) : '',
		state.blackout ? 1 : 0,
	].join('|')
}
