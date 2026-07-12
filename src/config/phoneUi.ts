// Phone-side configuration page (plain DOM, always rendered on the phone
// screen). The glasses UI is the product; this exists for setup, quick-reply
// editing, and long-form compose fallback.

import { fetchViewer, fetchTeams } from '../linear/api'
import { setLinearApiKey } from '../linear/gql'
import { getConfig, saveConfig, type AppConfig } from './store'
import { state } from '../state/appState'
import { queueSend } from '../linear/sendQueue'
import { targetFor } from '../ui/screens/replyMenu'

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  children: Array<Node | string> = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') node.textContent = v
    else node.setAttribute(k, v)
  }
  node.append(...children)
  return node
}

const styles = `
  .al { max-width: 640px; margin: 0 auto; padding: 20px; }
  .al h1 { font-size: 20px; margin: 0 0 4px; }
  .al .sub { color: #909096; font-size: 13px; margin-bottom: 20px; }
  .al section { background: #26262a; border-radius: 12px; padding: 16px; margin-bottom: 14px; }
  .al h2 { font-size: 14px; margin: 0 0 10px; color: #c8c8cf; }
  .al label { display: block; font-size: 12px; color: #909096; margin: 10px 0 4px; }
  .al input[type=text], .al input[type=password], .al select, .al textarea {
    width: 100%; box-sizing: border-box; background: #1a1a1e; color: #e5e5e5;
    border: 1px solid #3a3a40; border-radius: 8px; padding: 10px; font-size: 14px;
  }
  .al button { background: #4c6ef5; color: white; border: 0; border-radius: 8px;
    padding: 9px 14px; font-size: 13px; margin-top: 10px; margin-right: 8px; }
  .al button.ghost { background: #3a3a40; }
  .al .ok { color: #69db7c; font-size: 13px; margin-left: 8px; }
  .al .err { color: #ff8787; font-size: 13px; margin-left: 8px; }
  .al .qr { display: flex; gap: 6px; margin-bottom: 6px; }
  .al .qr input { flex: 1; }
  .al .qr button { margin: 0; padding: 8px 10px; }
  .al .row { display: flex; align-items: center; gap: 8px; margin: 8px 0; }
  .al .row label { margin: 0; }
`

export function mountPhoneUi(root: HTMLElement, opts: { glassesActive: boolean }): void {
  const cfg = getConfig()
  root.innerHTML = ''
  root.append(el('style', { text: styles }))

  const wrap = el('div', { class: 'al' })
  wrap.append(
    el('h1', { text: 'AgentLens' }),
    el('div', {
      class: 'sub',
      text: opts.glassesActive
        ? 'Glasses UI active — this page is for configuration.'
        : 'Glasses not detected — configure below, then open the app from your G2.',
    }),
  )

  // ── Linear ──
  const linearKey = el('input', { type: 'password', placeholder: 'lin_api_…', value: cfg.linearApiKey })
  const linearStatus = el('span')
  const teamSelect = el('select')
  teamSelect.append(el('option', { value: '', text: 'All teams' }))
  if (cfg.teamId) teamSelect.append(el('option', { value: cfg.teamId, text: `(saved) ${cfg.teamId}`, selected: '' }))

  const testLinear = el('button', { text: 'Save & test' })
  testLinear.onclick = async () => {
    linearStatus.className = 'ok'
    linearStatus.textContent = '…'
    setLinearApiKey(linearKey.value)
    await saveConfig({ linearApiKey: linearKey.value.trim() })
    try {
      const viewer = await fetchViewer()
      state.viewerName = viewer.name
      linearStatus.className = 'ok'
      linearStatus.textContent = `Connected as ${viewer.name}`
      const teams = await fetchTeams()
      teamSelect.innerHTML = ''
      teamSelect.append(el('option', { value: '', text: 'All teams' }))
      for (const t of teams) {
        const opt = el('option', { value: t.id, text: `${t.key} — ${t.name}` })
        if (t.id === getConfig().teamId) opt.selected = true
        teamSelect.append(opt)
      }
    } catch (err) {
      linearStatus.className = 'err'
      linearStatus.textContent = (err as Error).message
    }
  }
  teamSelect.onchange = () => void saveConfig({ teamId: teamSelect.value })

  wrap.append(
    el('section', {}, [
      el('h2', { text: 'Linear' }),
      el('label', { text: 'Personal API key (Settings → Security & Access → API keys)' }),
      linearKey,
      el('div', {}, [testLinear, linearStatus]),
      el('label', { text: 'Team filter for the inbox' }),
      teamSelect,
    ]),
  )

  // ── Speech to text ──
  const sttKey = el('input', { type: 'password', placeholder: 'Deepgram API key', value: cfg.sttApiKey })
  const sttStatus = el('span')
  const saveStt = el('button', { text: 'Save' })
  saveStt.onclick = async () => {
    await saveConfig({ sttApiKey: sttKey.value.trim() })
    sttStatus.className = 'ok'
    sttStatus.textContent = 'Saved'
  }
  wrap.append(
    el('section', {}, [
      el('h2', { text: 'Voice dictation (Deepgram)' }),
      el('label', { text: 'API key — console.deepgram.com, free tier is plenty' }),
      sttKey,
      el('div', {}, [saveStt, sttStatus]),
    ]),
  )

  // ── Quick replies ──
  const quickSection = el('section', {}, [el('h2', { text: 'Quick replies' })])
  const quickList = el('div')
  quickSection.append(quickList)

  function renderQuick(): void {
    quickList.innerHTML = ''
    const replies = getConfig().quickReplies
    replies.forEach((q, i) => {
      const input = el('input', { type: 'text', value: q })
      input.onchange = async () => {
        const next = [...getConfig().quickReplies]
        next[i] = input.value
        await saveConfig({ quickReplies: next.filter(x => x.trim()) })
        renderQuick()
      }
      const del = el('button', { class: 'ghost', text: '✕' })
      del.onclick = async () => {
        const next = getConfig().quickReplies.filter((_, j) => j !== i)
        await saveConfig({ quickReplies: next })
        renderQuick()
      }
      quickList.append(el('div', { class: 'qr' }, [input, del]))
    })
    const add = el('button', { text: '+ Add quick reply' })
    add.onclick = async () => {
      await saveConfig({ quickReplies: [...getConfig().quickReplies, 'New reply'] })
      renderQuick()
    }
    quickList.append(add)
  }
  renderQuick()
  wrap.append(quickSection)

  // ── Behavior toggles ──
  const thoughts = el('input', { type: 'checkbox' })
  thoughts.checked = cfg.showThoughts
  thoughts.onchange = () => void saveConfig({ showThoughts: thoughts.checked })
  const battery = el('input', { type: 'checkbox' })
  battery.checked = cfg.pollProfile === 'battery-saver'
  battery.onchange = () =>
    void saveConfig({ pollProfile: battery.checked ? 'battery-saver' : 'normal' } as Partial<AppConfig>)
  wrap.append(
    el('section', {}, [
      el('h2', { text: 'Behavior' }),
      el('div', { class: 'row' }, [thoughts, el('label', { text: 'Show agent thinking in threads' })]),
      el('div', { class: 'row' }, [battery, el('label', { text: 'Battery saver (slower refresh)' })]),
    ]),
  )

  // ── Compose fallback ──
  const composeSection = el('section', {}, [el('h2', { text: 'Compose to agent (long replies)' })])
  const composeTarget = el('select')
  const composeText = el('textarea', { rows: '4', placeholder: 'Type a long reply here, send into the selected agent thread…' })
  const composeSend = el('button', { text: 'Send to thread' })
  const composeStatus = el('span')

  function renderComposeTargets(): void {
    composeTarget.innerHTML = ''
    const threads = [...state.threads.values()]
    if (threads.length === 0) {
      composeTarget.append(el('option', { value: '', text: 'Open a thread on the glasses first' }))
    }
    for (const t of threads) {
      const label = `${t.session.issue?.identifier ?? '?'} · ${t.session.appUser.displayName ?? t.session.appUser.name}`
      composeTarget.append(el('option', { value: t.session.id, text: label }))
    }
  }
  renderComposeTargets()
  window.addEventListener('agentlens:compose', ev => {
    renderComposeTargets()
    const id = (ev as CustomEvent<{ sessionId: string }>).detail?.sessionId
    if (id) composeTarget.value = id
    composeText.focus()
  })

  composeSend.onclick = () => {
    const sessionId = composeTarget.value
    const body = composeText.value.trim()
    const thread = state.threads.get(sessionId)
    const target = targetFor(sessionId)
    if (!sessionId || !body || !thread || !target) {
      composeStatus.className = 'err'
      composeStatus.textContent = 'Pick a thread and write something'
      return
    }
    queueSend(thread.session, target, body, () => {})
    composeText.value = ''
    composeStatus.className = 'ok'
    composeStatus.textContent = 'Sent'
  }
  composeSection.append(composeTarget, composeText, el('div', {}, [composeSend, composeStatus]))
  wrap.append(composeSection)

  root.append(wrap)
}
