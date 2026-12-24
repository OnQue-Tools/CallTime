import { InstanceBase, InstanceStatus, TCPHelper } from '@companion-module/base'
import { UpgradeScripts } from './upgrades.js'
import { getActions } from './actions.js'
import { getFeedbacks, feedbackSignature } from './feedbacks.js'
import { getVariableDefinitions, getVariableValues } from './variables.js'
import { getPresets } from './presets.js'
import { emptyState, normalizeState } from './util.js'

export { UpgradeScripts }

const DEFAULT_PORT = 7788

export default class CallTimeInstance extends InstanceBase {
	config = {}
	socket = null
	buffer = ''
	state = emptyState()
	definitionsKey = null
	feedbackKey = null
	variablesKey = null

	async init(config) {
		this.config = config
		this.rebuildDefinitions()
		this.connect()
	}

	async destroy() {
		this.disconnect()
	}

	async configUpdated(config) {
		this.config = config
		this.connect()
	}

	getConfigFields() {
		return [
			{
				type: 'static-text',
				id: 'info',
				width: 12,
				label: 'Information',
				value:
					'Enter the IP address and port shown in CallTime under Settings > Remote Control (Bitfocus Companion). ' +
					'Use 127.0.0.1 when Companion runs on the same computer as CallTime.',
			},
			{
				type: 'textinput',
				id: 'host',
				label: 'CallTime IP address',
				width: 8,
				default: '127.0.0.1',
			},
			{
				type: 'number',
				id: 'port',
				label: 'Port',
				width: 4,
				default: DEFAULT_PORT,
				min: 1,
				max: 65535,
			},
		]
	}

	// ─── Connection ────────────────────────────────────────────────────────────

	connect() {
		this.disconnect()
		const host = String(this.config.host ?? '').trim()
		const port = Number(this.config.port) || DEFAULT_PORT
		if (!host) {
			this.updateStatus(InstanceStatus.BadConfig, 'CallTime IP address is required')
			return
		}
		this.updateStatus(InstanceStatus.Connecting)
		const socket = new TCPHelper(host, port, { reconnect: true, reconnect_interval: 2000 })
		this.socket = socket
		socket.on('status_change', (status, message) => this.updateStatus(status, message))
		socket.on('error', (err) => this.log('debug', `Socket error: ${err.message}`))
		socket.on('connect', () => {
			this.buffer = ''
			this.log('info', `Connected to CallTime at ${host}:${port}`)
			this.send({ cmd: 'status' })
		})
		socket.on('data', (chunk) => this.onData(chunk))
	}

	disconnect() {
		if (this.socket) {
			this.socket.destroy()
			this.socket = null
		}
		this.buffer = ''
	}

	send(msg) {
		if (!this.socket || !this.socket.isConnected) {
			this.log('warn', `Not connected to CallTime - dropped command "${msg.cmd}"`)
			return false
		}
		return this.socket.send(JSON.stringify(msg) + '\n')
	}

	onData(chunk) {
		this.buffer += chunk.toString('utf8')
		let nl
		while ((nl = this.buffer.indexOf('\n')) >= 0) {
			const line = this.buffer.slice(0, nl).trim()
			this.buffer = this.buffer.slice(nl + 1)
			if (!line) continue
			let msg
			try {
				msg = JSON.parse(line)
			} catch {
				this.log('warn', `Ignoring non-JSON line from CallTime: ${line.slice(0, 80)}`)
				continue
			}
			this.handleMessage(msg)
		}
		if (this.buffer.length > 1024 * 1024) this.buffer = ''
	}

	handleMessage(msg) {
		if (!msg || typeof msg !== 'object') return
		if (msg.type === 'state') {
			this.applyState(normalizeState(msg))
		} else if (msg.type === 'error') {
			this.log('warn', `CallTime rejected "${msg.cmd ?? '?'}": ${msg.message}`)
		}
	}

	// ─── State -> Companion ────────────────────────────────────────────────────

	applyState(state) {
		this.state = state

		// Actions, feedbacks, variables and presets depend on the configured messages/durations
		const definitionsKey = JSON.stringify([state.presets, state.quickPresets, this.label])
		if (definitionsKey !== this.definitionsKey) this.rebuildDefinitions()

		const values = getVariableValues(state)
		const variablesKey = JSON.stringify(values)
		if (variablesKey !== this.variablesKey) {
			this.variablesKey = variablesKey
			this.setVariableValues(values)
		}

		const feedbackKey = feedbackSignature(state)
		if (feedbackKey !== this.feedbackKey) {
			this.feedbackKey = feedbackKey
			this.checkAllFeedbacks()
		}
	}

	rebuildDefinitions() {
		this.definitionsKey = JSON.stringify([this.state.presets, this.state.quickPresets, this.label])
		this.setActionDefinitions(getActions(this))
		this.setFeedbackDefinitions(getFeedbacks(this))
		this.setVariableDefinitions(getVariableDefinitions(this.state))
		const { structure, presets } = getPresets(this.state, this.label)
		this.setPresetDefinitions(structure, presets)
	}
}
