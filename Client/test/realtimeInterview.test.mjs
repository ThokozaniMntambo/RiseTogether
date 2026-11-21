import test from 'node:test'
import assert from 'node:assert/strict'
import { RealtimeInterview } from '../src/realtimeInterview.ts'

const setup = { jobTitle: 'Developer', company: '', interviewType: 'Technical' }
function harness({ permission, blockedPlayback = false, create, heartbeat, end, invalidAnswer = false, offer } = {}) {
  const calls = [], sent = []
  const track = { enabled: true, stopped: false, stop() { this.stopped = true }, onended: null }
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] }
  let peer, player
  class Peer {
    constructor() { peer = this; this.connectionState = 'new' }
    addTrack() {}
    createDataChannel() { this.channel = { readyState: 'open', send: e => sent.push(JSON.parse(e)), close() { this.readyState = 'closed'; this.onclose?.() } }; return this.channel }
    async createOffer() { return offer ? offer() : { type: 'offer', sdp: 'v=0\r\nmock-offer' } }
    async setLocalDescription(offer) { this.localDescription = offer }
    async setRemoteDescription(answer) { if (invalidAnswer) throw new Error('private SDP'); this.answer = answer; this.channel.onopen() }
    close() { this.closed = true; this.connectionState = 'closed'; this.onconnectionstatechange?.() }
  }
  globalThis.window = { isSecureContext: true, RTCPeerConnection: Peer }
  globalThis.RTCPeerConnection = Peer
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: permission || (async () => stream) } } })
  globalThis.Audio = class { constructor() { player = this } async play() { if (blockedPlayback) throw new Error('blocked') } pause() { this.paused = true } load() {} removeAttribute() {} }
  const http = { defaults: { baseURL: '/api' }, post: async (path, body, options) => {
    calls.push({ path, body, options })
    if (path.endsWith('/sessions')) return create ? create() : { data: { id: 'owned-session', sdp: 'v=0 answer', expiresAt: Date.now() + 600000 } }
    if (path.endsWith('/feedback')) return { data: { evaluation: null, transcript: [], incomplete: true } }
    if (path.endsWith('/heartbeat') && heartbeat) return heartbeat()
    if (path.endsWith('/end') && end) return end()
    return { data: {} }
  } }
  return { session: new RealtimeInterview(http), calls, sent, track, stream, get peer() { return peer }, get player() { return player } }
}
test('leaving during local offer creation never sends a billable start request', async () => {
  let finishOffer
  const h = harness({ offer: () => new Promise(resolve => { finishOffer = resolve }) })
  const starting = h.session.start(setup, 'marin')
  await Promise.resolve()
  assert.ok(finishOffer)
  h.session.dispose()
  finishOffer({ type: 'offer', sdp: 'v=0 mock' })
  await starting
  assert.equal(h.calls.length, 0)
  assert.equal(h.track.stopped, true)
})
test('session start distinguishes network, timeout, proxy, structured quota and provider authentication errors', async () => {
  const cases = [
    [{ code: 'ERR_NETWORK' }, /server is unreachable/],
    [{ code: 'ECONNABORTED' }, /took too long/],
    [{ response: { status: 504, data: 'gateway timeout' } }, /took too long/],
    [{ response: { status: 502, data: 'bad gateway' } }, /server is unreachable/],
    [{ response: { status: 429, data: { code: 'VOICE_USAGE_LIMIT', message: 'Shared budget exhausted.' } } }, /Shared budget exhausted/],
    [{ response: { status: 502, data: { code: 'VOICE_PROVIDER_AUTHENTICATION' } } }, /provider credentials are invalid/],
  ]
  for (const [failure, expected] of cases) {
    const h = harness({ create: async () => { throw { isAxiosError: true, ...failure } } })
    await h.session.start(setup, 'marin')
    assert.match(h.session.getSnapshot().error, expected)
    assert.equal(h.calls[0].options.timeout, 40000)
    assert.equal(h.track.stopped, true)
  }
})

test('an unusable realtime answer gets a connection error and ends the created session', async () => {
  const h = harness({ invalidAnswer: true })
  await h.session.start(setup, 'marin')
  assert.match(h.session.getSnapshot().error, /realtime audio connection could not be established/)
  assert.ok(h.calls.some(call => call.path.endsWith('/owned-session/end')))
})
test('live WebRTC requests the first response once, accepts continuous turns, captions events and releases resources', async () => {
  const h = harness()
  await h.session.start(setup, 'marin')
  assert.deepEqual(h.sent, [{ type: 'response.create' }])
  assert.equal(h.peer.answer.type, 'answer')
  h.session.event({ type: 'output_audio_buffer.started' }); assert.equal(h.session.getSnapshot().phase, 'Speaking')
  h.session.event({ type: 'input_audio_buffer.speech_started' }); assert.equal(h.session.getSnapshot().phase, 'Listening')
  h.session.event({ type: 'response.output_audio_transcript.delta', item_id: 'q', delta: 'How are ' })
  h.session.event({ type: 'response.output_audio_transcript.done', item_id: 'q', transcript: 'How are you?' })
  h.session.event({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'a', transcript: 'Feeling ready.' })
  assert.equal(h.session.getSnapshot().captions.length, 2)
  assert.equal(h.session.getSnapshot().captions[1].text, 'Feeling ready.')
  assert.equal(h.calls.length, 1, 'spoken answers never call a submit endpoint')
  h.session.toggleMic(); assert.equal(h.track.enabled, false)
  h.session.toggleMic(); assert.equal(h.track.enabled, true)
  h.session.toggleSpeaker(); assert.equal(h.player.muted, true)
  await h.session.finish(); await h.session.finish()
  assert.equal(h.track.stopped, true); assert.equal(h.peer.closed, true); assert.equal(h.player.paused, true)
  assert.equal(h.session.getSnapshot().phase, 'Ended')
  assert.equal(h.calls.filter(c => c.path.endsWith('/end')).length, 1)
  await h.session.feedback(); assert.ok(h.calls.at(-1).path.endsWith('/feedback'))
})
test('microphone denial and unsupported browser explain Text Mode fallback without creating a call', async () => {
  const h = harness({ permission: async () => { throw new DOMException('Denied', 'NotAllowedError') } })
  await h.session.start(setup, 'marin'); assert.match(h.session.getSnapshot().error, /permission was denied/); assert.equal(h.calls.length, 0)
  const h2 = harness(); window.isSecureContext = false
  await h2.session.start(setup, 'marin'); assert.match(h2.session.getSnapshot().error, /Text Mode/); assert.equal(h2.calls.length, 0)
})
test('navigation while microphone permission is pending stops late tracks', async () => {
  let resolve
  const h = harness({ permission: () => new Promise(r => { resolve = r }) })
  const starting = h.session.start(setup, 'cedar'); h.session.dispose(); resolve(h.stream); await starting
  assert.equal(h.track.stopped, true); assert.equal(h.calls.length, 0)
})
test('late session creation after End Interview is closed without attaching remote audio', async () => {
  let resolve
  const h = harness({ create: () => new Promise(r => { resolve = r }) })
  const starting = h.session.start(setup, 'marin')
  while (!resolve) await new Promise(r => setTimeout(r, 0))
  await h.session.finish(); resolve({ data: { id: 'late', sdp: 'answer' } }); await starting
  assert.ok(h.calls.some(c => c.path.endsWith('/late/end'))); assert.equal(h.peer.answer, undefined)
})
test('blocked playback is visible and provider error cleans up microphone', async () => {
  const h = harness({ blockedPlayback: true }); await h.session.start(setup, 'marin')
  await h.session.resumePlayback(); assert.equal(h.session.getSnapshot().playbackBlocked, true)
  h.session.event({ type: 'error' }); assert.equal(h.track.stopped, true); assert.equal(h.session.getSnapshot().phase, 'Ended')
})

test('session creation rejection displays Unavailable, retains the safe server reason and releases media', async () => {
  const h = harness({ create: async () => { throw { isAxiosError: true, response: { status: 503, data: { code: 'VOICE_DISABLED', message: 'Live voice is disabled on this server. Text Mode is available.' } } } } })
  await h.session.start(setup, 'marin')
  assert.equal(h.session.getSnapshot().phase, 'Unavailable')
  assert.match(h.session.getSnapshot().error, /disabled on this server/)
  assert.equal(h.track.stopped, true); assert.equal(h.peer.closed, true)
  assert.equal(h.sent.length, 0)
})

test('one-minute warning fires once near expiry and End Interview clears its timer', async t => {
  const h = harness();
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() })
  await h.session.start(setup, 'marin')
  // Stop heartbeat polling in this timer-only unit test without ending media.
  clearInterval(h.session.heartbeat)
  t.mock.timers.tick(539999); assert.equal(h.session.getSnapshot().oneMinuteWarning, false)
  t.mock.timers.tick(1); assert.equal(h.session.getSnapshot().oneMinuteWarning, true)
  assert.equal(h.track.stopped, false)
  await h.session.finish(); assert.equal(h.track.stopped, true)
})
test('five-minute session survives sixty seconds, reports timing and releases resources at expiry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const start = Date.now(), h = harness({ create: async () => ({ data: { id: 'five', sdp: 'v=0 answer', startedAt: start, serverNow: start, durationSeconds: 300, expiresAt: start + 300000 } }) });
  await h.session.start(setup, 'marin', 300); clearInterval(h.session.heartbeat);
  assert.equal(h.calls[0].body.durationSeconds, 300);
  t.mock.timers.tick(61000); assert.equal(h.track.stopped, false); assert.equal(h.session.getSnapshot().now - start, 61000);
  t.mock.timers.tick(179000); assert.equal(h.session.getSnapshot().oneMinuteWarning, true);
  t.mock.timers.tick(60001); assert.equal(h.session.getSnapshot().phase, 'Ended'); assert.equal(h.track.stopped, true);
  assert.equal(h.session.getSnapshot().microphone, 'Released'); assert.equal(h.session.getSnapshot().connection, 'Closed');
  const frozen = h.session.getSnapshot().now; t.mock.timers.tick(5000); assert.equal(h.session.getSnapshot().now, frozen);
});
test('connection recovery reuses the same paid session and a failed recovery cleans up', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  const h = harness(); await h.session.start(setup, 'cedar'); clearInterval(h.session.heartbeat);
  h.peer.connectionState = 'disconnected'; h.peer.onconnectionstatechange(); assert.equal(h.session.getSnapshot().connection, 'Reconnecting');
  t.mock.timers.tick(5000); h.peer.connectionState = 'connected'; h.peer.onconnectionstatechange(); assert.equal(h.session.getSnapshot().connection, 'Connected');
  h.peer.connectionState = 'disconnected'; h.peer.onconnectionstatechange(); t.mock.timers.tick(10001);
  assert.equal(h.track.stopped, true); assert.match(h.session.getSnapshot().error, /reconnection timed out/); assert.equal(h.calls.filter(call => call.path.endsWith('/sessions')).length, 1);
});
test('client orders late transcription before follow-ups, deduplicates text, and exposes transcript failure', async () => {
  const h = harness(); await h.session.start(setup, 'marin');
  h.session.event({ type: 'conversation.item.created', item: { id: 'answer' } }); h.session.event({ type: 'conversation.item.created', item: { id: 'followup' }, previous_item_id: 'answer' });
  h.session.event({ type: 'response.output_audio_transcript.done', item_id: 'followup', transcript: 'What did you learn?' });
  h.session.event({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'answer', transcript: 'I tested my project.' }); h.session.event({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'answer', transcript: 'I tested my project.' });
  assert.deepEqual(h.session.getSnapshot().captions.map(c => c.id), ['answer', 'followup']);
  h.session.event({ type: 'conversation.item.input_audio_transcription.failed' }); assert.match(h.session.getSnapshot().transcriptWarning, /could not be transcribed/); await h.session.finish();
});
test('heartbeat loss ends the session and blocks late microphone changes', async () => {
  const h = harness({ heartbeat: async () => { throw new Error('offline') } }); await h.session.start(setup, 'marin');
  await h.session.poll(); assert.equal(h.track.stopped, true); assert.match(h.session.getSnapshot().error, /interview server was lost/); h.session.toggleMic(); assert.equal(h.session.getSnapshot().microphone, 'Released');
});
test('manual end exposes uncertain provider cleanup without reopening audio', async () => {
  const h = harness({ end: async () => ({ data: { ended: true, reason: 'Connection ended; provider cleanup pending', cleanupPending: true } }) });
  await h.session.start(setup, 'marin'); await h.session.finish();
  assert.equal(h.track.stopped, true); assert.match(h.session.getSnapshot().error, /provider cleanup is pending/);
  assert.match(h.session.getSnapshot().endReason, /cleanup pending/);
});
