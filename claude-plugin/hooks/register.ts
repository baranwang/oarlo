import type { EngineInterface, Register } from 'claude-code'

// Delivers what the Oarlo bridge drops in ~/.oarlo/sessions/<session id>/inbox:
// {"text", "wait"} becomes a prompt shown as the user's own, {"stop": true} ends the
// running turn. A heartbeat file tells the bridge this plugin is live in the session.
//
// hooks.json: PermissionRequest waits for the phone up to a day. Claude draws its own dialog
// alongside and takes whichever answer comes first; at the timeout it kills the hook and the
// dialog stays, so a short one (it was 600 s) dropped questions off the phone while the desktop
// still waited.
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

// The id we hold can be stale (a queued notification can take the turn over); the
// rejection names the running turn, so try that one.
async function abort($: EngineInterface, turnId: string): Promise<string> {
  try {
    await $.turn.abort({ turnId })
    return 'stopped'
  } catch (e) {
    for (const other of String(e).match(ID) ?? []) {
      if (other === turnId) continue
      try {
        await $.turn.abort({ turnId: other })
        return 'stopped'
      } catch {}
    }
    return `failed: ${String(e)}`
  }
}

export const register: Register = on => {
  let turnId: string | undefined
  let busy = false
  let ticks = 0

  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) turnId = e.turnId
    return next(e)
  })
  on('turn.complete', ($, e, next) => {
    if (e.agentId === undefined && e.turnId === turnId) turnId = undefined
    return next(e)
  })

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const base = (await $.env.get('OARLO_HOME')) ?? `${await $.env.get('HOME')}/.oarlo`
    $.clock.every(500, async () => {
      if (busy) return
      busy = true
      try {
        // No bridge running: leave no files behind.
        if (!(await $.fs.exists(`${base}/bridge.sock`))) return
        const dir = `${base}/sessions/${await $.session.id()}`
        if (ticks++ % 10 === 0) await $.fs.write(`${dir}/plugin`, String(await $.clock.now()))
        const inbox = `${dir}/inbox`
        if (!(await $.fs.exists(inbox))) return
        const names = (await $.fs.list(inbox))
          .filter(f => f.kind === 'file' && f.name.endsWith('.json'))
          .map(f => f.name)
          .sort()
        for (const name of names) {
          const path = `${inbox}/${name}`
          const msg = JSON.parse(await $.fs.read(path))
          // shortcut: removed before submitting, so a refused submit loses the message; add an ack file if that bites.
          await $.fs.remove(path)
          if (msg.stop === true) {
            // The outcome goes to a file the bridge reports back.
            let outcome = 'no running turn'
            if (turnId !== undefined) outcome = await abort($, turnId)
            await $.fs.write(`${dir}/stop-result`, outcome)
          } else if (typeof msg.text === 'string' && msg.text.trim() !== '') {
            // Not awaited: with wait it resolves only once the turn starts.
            void Promise.resolve($.prompt.submit({ text: msg.text, asUser: true, wait: msg.wait === true })).catch(() => {})
          }
        }
      } catch {
        // A bad file or a vanished folder must not stop the loop.
      } finally {
        busy = false
      }
    })
    return result
  })
}
