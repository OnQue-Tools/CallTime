// Smoke test: builds every definition against a fake instance, validates the manifest
// and exercises the protocol parsing. Runs with plain Node after `npm install`.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { validateManifest } from '@companion-module/base/manifest'
import { getActions } from '../src/actions.js'
import { getFeedbacks, feedbackSignature } from '../src/feedbacks.js'
import { getVariableDefinitions, getVariableValues } from '../src/variables.js'
import { getPresets } from '../src/presets.js'
import { emptyState, normalizeState, fmtTime, progressBand } from '../src/util.js'

const require = createRequire(import.meta.url)

// ─── Manifest ─────────────────────────────────────────────────────────────────
const manifest = JSON.parse(readFileSync(new URL('../companion/manifest.json', import.meta.url), 'utf8'))
validateManifest(manifest, true)
assert.equal(manifest.id, 'onque-calltime')

// ─── Fake instance ────────────────────────────────────────────────────────────
const sent = []
const logs = []
const inst = {
	label: 'calltime',
	state: normalizeState({
		type: 'state',
		timer: { phase: 'running', durationMs: 300000, remainingMs: 30000, overtimeMs: 0 },
		flash: { id: 'f1', presetId: 'p2', text: 'Wrap up', color: 'red', durationSec: 5 },
		blackout: true,
		presets: [
			{ id: 'p1', text: 'Good luck!!', color: 'white', durationSec: 4 },
			{ id: 'p2', text: 'Wrap up', color: 'red', durationSec: 5 },
			{ id: 'p3', text: '', color: 'white', durationSec: 3 },
		],
		quickPresets: [
			{ label: '1 min', ms: 60000 },
			{ label: '5 min', ms: 300000 },
		],
		overtimeEnabled: true,
	}),
	send: (msg) => (sent.push(msg), true),
	log: (level, message) => logs.push([level, message]),
}

// ─── Actions ──────────────────────────────────────────────────────────────────
const actions = getActions(inst)
for (const [id, def] of Object.entries(actions)) {
	assert.ok(def.name, `action ${id} has a name`)
	assert.ok(Array.isArray(def.options), `action ${id} has options`)
	assert.equal(typeof def.callback, 'function', `action ${id} has a callback`)
	for (const opt of def.options) {
		assert.ok(opt.type && opt.id && opt.label, `action ${id} option ${opt.id} is well formed`)
		if (opt.type === 'dropdown') assert.ok(opt.choices.some((c) => c.id === opt.default), `action ${id}.${opt.id} default is a choice`)
		if (opt.type === 'number') assert.ok(opt.min <= opt.default && opt.default <= opt.max, `action ${id}.${opt.id} default in range`)
	}
}
const run = (id, options = {}) => {
	sent.length = 0
	const def = actions[id]
	const defaults = Object.fromEntries(def.options.map((o) => [o.id, o.default]))
	def.callback({ id: 'x', controlId: 'c', actionId: id, options: { ...defaults, ...options }, surfaceId: undefined }, {})
	return sent[0]
}
assert.deepEqual(run('start'), { cmd: 'start' })
assert.deepEqual(run('toggle'), { cmd: 'toggle' })
assert.deepEqual(run('set_duration', { duration: ' 10:00 ', start: true }), { cmd: 'set', duration: '10:00', start: true })
assert.deepEqual(run('adjust', { seconds: -60 }), { cmd: 'adjust', seconds: -60 })
assert.deepEqual(run('flash_preset'), { cmd: 'flashPreset', id: 'p1', color: undefined })
assert.deepEqual(run('flash_preset', { preset: 'p2', color: 'white' }), { cmd: 'flashPreset', id: 'p2', color: 'white' })
assert.deepEqual(run('flash_message', { text: 'Hi', color: 'red', seconds: 3 }), { cmd: 'flash', text: 'Hi', color: 'red', seconds: 3 })
assert.deepEqual(run('flash_quick', { color: 'red' }), { cmd: 'flash', text: '', color: 'red', seconds: 1 })
assert.deepEqual(run('blackout', { state: 'off' }), { cmd: 'blackout', state: 'off' })
assert.equal(actions.flash_preset.options[0].choices[2].label, 'Message 3', 'empty message text gets a fallback label')

// ─── Feedbacks ────────────────────────────────────────────────────────────────
const feedbacks = getFeedbacks(inst)
const fb = (id, options = {}) => {
	const def = feedbacks[id]
	const defaults = Object.fromEntries(def.options.map((o) => [o.id, o.default]))
	return def.callback({ type: def.type, id: 'f', controlId: 'c', feedbackId: id, options: { ...defaults, ...options }, previousOptions: null }, {})
}
for (const [id, def] of Object.entries(feedbacks)) {
	assert.ok(['boolean', 'advanced', 'value'].includes(def.type), `feedback ${id} type`)
	if (def.type === 'boolean') assert.ok(def.defaultStyle, `feedback ${id} has defaultStyle`)
	if (def.type === 'advanced') assert.ok(Array.isArray(def.affectedProperties), `feedback ${id} has affectedProperties`)
}
assert.equal(fb('phase', { phase: 'running' }), true)
assert.equal(fb('phase', { phase: 'paused' }), false)
assert.equal(fb('time_below', { seconds: 60 }), true)
assert.equal(fb('time_below', { seconds: 10 }), false)
assert.equal(fb('finished'), false)
assert.equal(fb('flash_active'), true)
assert.equal(fb('flash_active', { preset: 'p2' }), true)
assert.equal(fb('flash_active', { preset: 'p1' }), false)
assert.equal(fb('blackout'), true)
assert.equal(progressBand(inst.state), 'yellow', '30s of 5min is under 15 %')
assert.deepEqual(Object.keys(fb('progress_color')).sort(), ['bgcolor', 'color'])
assert.equal(typeof feedbackSignature(inst.state), 'string')

// ─── Variables ────────────────────────────────────────────────────────────────
const defs = getVariableDefinitions(inst.state)
const values = getVariableValues(inst.state)
for (const key of Object.keys(values)) assert.ok(defs[key], `variable ${key} is defined`)
for (const key of Object.keys(defs)) assert.ok(key in values, `variable ${key} has a value`)
assert.equal(values.time, '00:30')
assert.equal(values.remaining_seconds, 30)
assert.equal(values.duration, '05:00')
assert.equal(values.preset_2_text, 'Wrap up')
assert.equal(values.flash_text, 'Wrap up')
assert.equal(values.blackout, true)
const overtime = normalizeState({ timer: { phase: 'done', durationMs: 60000, remainingMs: 0, overtimeMs: 61000 } })
assert.equal(getVariableValues(overtime).time, '+01:01')
assert.equal(progressBand(overtime), 'red')
assert.equal(fmtTime(75 * 60000), '75:00', 'minutes over 59 are not wrapped')

// ─── Presets ──────────────────────────────────────────────────────────────────
const { structure, presets } = getPresets(inst.state, inst.label)
const referenced = structure.flatMap((s) => s.definitions)
assert.deepEqual([...referenced].sort(), Object.keys(presets).sort(), 'every preset is listed in exactly one section')
for (const [id, p] of Object.entries(presets)) {
	assert.equal(p.type, 'simple', `preset ${id} type`)
	assert.ok(p.style && typeof p.style.text === 'string', `preset ${id} style`)
	for (const step of p.steps) for (const a of [...step.down, ...step.up]) assert.ok(actions[a.actionId], `preset ${id} uses known action ${a.actionId}`)
	for (const f of p.feedbacks) assert.ok(feedbacks[f.feedbackId], `preset ${id} uses known feedback ${f.feedbackId}`)
}
assert.equal(presets.time.style.text, '$(calltime:time)')
assert.ok(presets.flash_msg_2 && presets.duration_2, 'dynamic presets exist')

// ─── Protocol parsing / empty state ───────────────────────────────────────────
const empty = emptyState()
assert.equal(getVariableValues(empty).time, '00:00')
getActions({ ...inst, state: empty })
getFeedbacks({ ...inst, state: empty })
getPresets(empty, 'x')
const n = normalizeState({ type: 'state', timer: { phase: 'bogus' }, presets: 'nope', flash: { color: 'blue' } })
assert.equal(n.timer.phase, 'idle')
assert.deepEqual(n.presets, [])
assert.equal(n.flash.color, 'white')

// The entrypoint must load and export the instance class as default plus UpgradeScripts
const mod = await import('../src/main.js')
assert.equal(typeof mod.default, 'function')
assert.ok(Array.isArray(mod.UpgradeScripts))
assert.equal(typeof mod.default.prototype.getConfigFields, 'function')

// Base package version sanity
const basePkg = require('@companion-module/base/package.json')
assert.ok(basePkg.version.startsWith('2.'), `expected @companion-module/base 2.x, got ${basePkg.version}`)

console.log('smoke test passed')
