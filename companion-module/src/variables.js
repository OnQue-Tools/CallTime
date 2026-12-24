import { fmtTime } from './util.js'

export function getVariableDefinitions(state) {
	const defs = {
		time: { name: 'Time remaining (MM:SS), or +MM:SS once in overtime' },
		time_remaining: { name: 'Time remaining (MM:SS)' },
		remaining_seconds: { name: 'Time remaining (seconds)' },
		duration: { name: 'Set duration (MM:SS)' },
		duration_seconds: { name: 'Set duration (seconds)' },
		overtime: { name: 'Overtime (MM:SS)' },
		overtime_seconds: { name: 'Overtime (seconds)' },
		phase: { name: 'Timer phase (idle / running / paused / done)' },
		blackout: { name: 'Blackout active (true / false)' },
		flash_active: { name: 'Flash message showing (true / false)' },
		flash_text: { name: 'Text of the flash message currently showing' },
		preset_count: { name: 'Number of flash messages configured in CallTime' },
	}
	state.presets.forEach((_, i) => {
		defs[`preset_${i + 1}_text`] = { name: `Flash message ${i + 1} text` }
	})
	return defs
}

export function getVariableValues(state) {
	const t = state.timer
	const values = {
		time: t.phase === 'done' ? `+${fmtTime(t.overtimeMs)}` : fmtTime(t.remainingMs),
		time_remaining: fmtTime(t.remainingMs),
		remaining_seconds: Math.max(0, Math.ceil(t.remainingMs / 1000)),
		duration: fmtTime(t.durationMs),
		duration_seconds: Math.round(t.durationMs / 1000),
		overtime: fmtTime(t.overtimeMs),
		overtime_seconds: Math.floor(t.overtimeMs / 1000),
		phase: t.phase,
		blackout: state.blackout,
		flash_active: !!state.flash,
		flash_text: state.flash ? state.flash.text : '',
		preset_count: state.presets.length,
	}
	state.presets.forEach((p, i) => {
		values[`preset_${i + 1}_text`] = p.text
	})
	return values
}
