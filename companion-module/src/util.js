/** Format milliseconds as MM:SS (minutes can exceed 59, matching the CallTime display). */
export function fmtTime(ms) {
	if (!Number.isFinite(ms) || ms < 0) return '--:--'
	const total = Math.max(0, Math.ceil(ms / 1000))
	const m = Math.floor(total / 60)
	const s = total % 60
	return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/** Empty state used before the first message from CallTime arrives. */
export function emptyState() {
	return {
		timer: { phase: 'idle', durationMs: 0, remainingMs: 0, overtimeMs: 0 },
		flash: null,
		blackout: false,
		presets: [],
		quickPresets: [],
		overtimeEnabled: true,
	}
}

/** Coerce a raw {"type":"state"} message from CallTime into the shape the module relies on. */
export function normalizeState(msg) {
	const timer = msg.timer || {}
	return {
		timer: {
			phase: ['idle', 'running', 'paused', 'done'].includes(timer.phase) ? timer.phase : 'idle',
			durationMs: Number(timer.durationMs) || 0,
			remainingMs: Number(timer.remainingMs) || 0,
			overtimeMs: Number(timer.overtimeMs) || 0,
		},
		flash: msg.flash
			? {
					id: String(msg.flash.id ?? ''),
					presetId: msg.flash.presetId != null ? String(msg.flash.presetId) : null,
					text: String(msg.flash.text ?? ''),
					color: msg.flash.color === 'red' ? 'red' : 'white',
					durationSec: Number(msg.flash.durationSec) || 0,
				}
			: null,
		blackout: !!msg.blackout,
		presets: Array.isArray(msg.presets)
			? msg.presets.map((p, i) => ({
					id: String(p.id ?? i),
					text: String(p.text ?? ''),
					color: p.color === 'red' ? 'red' : 'white',
					durationSec: Number(p.durationSec) || 5,
				}))
			: [],
		quickPresets: Array.isArray(msg.quickPresets)
			? msg.quickPresets
					.map((p) => ({ label: String(p.label ?? ''), ms: Number(p.ms) || 0 }))
					.filter((p) => p.ms > 0)
			: [],
		overtimeEnabled: msg.overtimeEnabled !== false,
	}
}

/** Label for a flash message in dropdowns and presets. */
export function presetLabel(p, index) {
	return p.text.trim() || `Message ${index + 1}`
}

/**
 * Same thresholds as the CallTime progress bar:
 * finished -> red, under 15 % -> yellow, under 40 % -> orange, otherwise green.
 */
export function progressBand(state) {
	const { phase, durationMs, remainingMs } = state.timer
	if (phase === 'done') return 'red'
	const ratio = durationMs > 0 ? Math.min(1, Math.max(0, remainingMs / durationMs)) : 1
	if (ratio < 0.15) return 'yellow'
	if (ratio < 0.4) return 'orange'
	return 'green'
}
