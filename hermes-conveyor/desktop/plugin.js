/**
 * Conveyor for the Hermes desktop app.
 *
 * A "Conveyor" page in the sidebar. Each tab is one run: a ticket or PR, bound
 * to its own chat. Flow buttons send `/conveyor <request>` to that tab's chat,
 * where a `conveyor` skill runs it. The skill is the only source of the flow
 * rules; this plugin only builds the request text and routes it.
 *
 * Tabs for a teammate's PR are read-only in the page: only review, verify and
 * estimate are offered there. The review request also asks the skill not to post
 * comments. Whether the skill honours that is up to the skill.
 *
 * Each step has a gear to pick the model (and reasoning level) it runs on. The
 * choice applies to that one request via `prompt.submit`'s `model_override`, so
 * the chat's own model does not change.
 */

import { Codicon, ROUTES_AREA, SIDEBAR_NAV_AREA, host, useValue } from '@hermes/plugin-sdk'
import { useEffect, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'conveyor'
const COMMAND = '/conveyor'
const STORAGE_PREFIX = 'step:'
const REASONING_LEVELS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']

const KEY_RE = /^[A-Za-z][A-Za-z0-9]+-\d+$/
const PR_URL_RE = /github\.com\/[^/]+\/[^/]+\/pull\/(\d+)/
const PR_NUM_RE = /^#?(\d+)$/

// `{t}` is replaced with the tab's target. `write: true` marks actions that change
// external state. `reviewOk` keeps an action on teammate-PR tabs; `reviewReq`
// replaces `req` there. `key` is the storage id of the step's model setting.
const STEPS = [
  {
    key: 'refine',
    tag: 'No code',
    title: '1 · Refine',
    color: '#7c3aed',
    body: 'Analyse a ticket: is it already done, which repos are affected, what is still open. No code changes.',
    actions: [{ label: 'Refine', req: 'refine {t}' }],
  },
  {
    key: 'implement',
    tag: 'Code',
    title: '2 · Implement',
    color: '#2563eb',
    body: 'Make the change on a feature branch and run the checks. Leaves changes uncommitted.',
    actions: [{ label: 'Implement', req: 'implement {t}' }],
  },
  {
    key: 'open-pr',
    tag: 'Ship',
    title: '3 · Open PR',
    color: '#0f9d8a',
    body: 'Commit and open the pull request. The extra options also open PRs for deploy branches.',
    actions: [
      { label: 'Open PR', req: 'open PR {t}', write: true },
      { label: 'Open PR + dev', req: 'open PR {t} dev', write: true },
      { label: 'Open PR + hom', req: 'open PR {t} hom', write: true },
      { label: 'Open PR + all', req: 'open PR {t} all', write: true },
    ],
  },
  {
    key: 'review',
    tag: 'Gate',
    title: '4 · Review',
    color: '#c27803',
    body: 'Review a PR by severity. Post only the blocking findings. Address review fixes the findings.',
    actions: [
      { label: 'Review PR', req: 'review PR {t}', reviewReq: 'review PR {t}, do not post comments', write: true, reviewOk: true },
      { label: 'Address review', req: 'address-review {t}', write: true },
    ],
  },
  {
    key: 'qa',
    tag: 'Validate',
    title: '5 · QA',
    color: '#4f46e5',
    body: 'Check the acceptance criteria in a running environment and record the evidence.',
    actions: [{ label: 'QA', req: 'test {t}' }],
  },
  {
    key: 'hand-off',
    tag: 'Stop here',
    title: '6 · Hand-off',
    color: '#6b7280',
    body: 'Report the state. Moving the ticket to review is a write action.',
    actions: [{ label: 'Move to code review', req: 'move {t} to code review', write: true }],
  },
]

const HELPERS = [
  { key: 'verify', tag: 'Read-only', title: 'Verify', body: 'Checks each claim in a draft against the code, citing file and line.', actions: [{ label: 'Verify', req: 'verify {t}', reviewOk: true }] },
  { key: 'estimate', tag: 'Read-only', title: 'Estimate', body: 'Suggests story points. Writes nothing.', actions: [{ label: 'Estimate', req: 'estimate {t}', reviewOk: true }] },
  { key: 'check', tag: 'Sub-step of implement', title: 'Check', body: 'Self-review of the current branch. No new code.', actions: [{ label: 'Check branch', req: 'check' }] },
  { key: 'notify', tag: 'Chat', title: 'Notify', body: 'Posts the PR list to the team channel.', actions: [{ label: 'Notify', req: 'notify {t}', write: true }] },
]

const S = {
  page: { display: 'flex', flexDirection: 'column', gap: '18px', padding: '20px 24px', fontSize: '13px', color: 'var(--ui-text-secondary)', overflowY: 'auto', height: '100%', boxSizing: 'border-box' },
  title: { fontSize: '20px', fontWeight: 700, color: 'var(--ui-text-primary, inherit)', margin: 0 },
  sub: { color: 'var(--ui-text-tertiary)', marginTop: '4px' },
  label: { fontSize: '11px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ui-text-tertiary)', margin: '0 0 8px' },
  input: { width: '260px', maxWidth: '100%', padding: '6px 9px', borderRadius: '6px', border: '1px solid var(--ui-stroke-secondary)', background: 'transparent', color: 'inherit', fontSize: '13px', outline: 'none' },
  error: { color: '#d6453d', fontSize: '12px' },
  lane: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' },
  card: { display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', borderRadius: '8px', border: '1px solid var(--ui-stroke-secondary)', background: 'rgba(255,255,255,0.025)' },
  cardDashed: { borderStyle: 'dashed' },
  head: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' },
  tag: { fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' },
  gear: { background: 'transparent', border: 'none', color: 'var(--ui-text-tertiary)', cursor: 'pointer', padding: '2px 4px', borderRadius: '4px', lineHeight: 0 },
  cardTitle: { fontSize: '14px', fontWeight: 650, color: 'var(--ui-text-primary, inherit)' },
  body: { fontSize: '12px', lineHeight: 1.45, color: 'var(--ui-text-tertiary)' },
  runsOn: { fontSize: '11px', color: 'var(--ui-text-tertiary)', fontVariantNumeric: 'tabular-nums' },
  btn: { width: '100%', textAlign: 'left', padding: '6px 9px', borderRadius: '6px', border: '1px solid var(--ui-stroke-secondary)', background: 'transparent', color: 'inherit', fontSize: '12px', cursor: 'pointer' },
  btnInline: { width: 'auto', textAlign: 'center', padding: '5px 10px', borderRadius: '6px', border: '1px solid var(--ui-stroke-secondary)', background: 'transparent', color: 'inherit', fontSize: '12px', cursor: 'pointer' },
  btnWrite: { borderStyle: 'dashed' },
  select: { width: '100%', padding: '5px 7px', borderRadius: '6px', border: '1px solid var(--ui-stroke-secondary)', background: 'transparent', color: 'inherit', fontSize: '12px', colorScheme: 'dark' },
  fieldLabel: { fontSize: '11px', color: 'var(--ui-text-tertiary)', marginBottom: '3px' },
  status: { fontSize: '12px', color: 'var(--ui-text-tertiary)' },
  tabBar: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' },
  tab: { display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 6px 4px 10px', borderRadius: '6px', border: '1px solid var(--ui-stroke-secondary)', background: 'transparent' },
  tabActive: { borderColor: 'var(--ui-accent, #2563eb)', color: 'var(--ui-text-primary, inherit)' },
  tabLabel: { background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '12px', padding: 0, display: 'flex', alignItems: 'center', gap: '6px' },
  tabClose: { background: 'transparent', border: 'none', color: 'var(--ui-text-tertiary)', cursor: 'pointer', padding: '2px', lineHeight: 0, borderRadius: '4px' },
  tabAdd: { padding: '4px 10px', borderRadius: '6px', border: '1px dashed var(--ui-stroke-secondary)', background: 'transparent', color: 'var(--ui-text-tertiary)', cursor: 'pointer', fontSize: '12px' },
  badge: { fontSize: '10px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '1px 5px', borderRadius: '4px', border: '1px solid var(--ui-stroke-secondary)', color: 'var(--ui-text-tertiary)' },
  tabHead: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', padding: '10px 12px', borderRadius: '8px', border: '1px solid var(--ui-stroke-secondary)' },
  addForm: { display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '8px', padding: '10px 12px', borderRadius: '8px', border: '1px solid var(--ui-stroke-secondary)' },
}

// Running state: the card and the tab pulse while the tab's chat is mid-turn.
const CSS = `
@keyframes conveyor-pulse {
  0%, 100% { box-shadow: 0 0 0 0 var(--conveyor-glow); }
  50% { box-shadow: 0 0 14px 2px var(--conveyor-glow); }
}
.conveyor-running {
  outline: 1px solid var(--conveyor-glow);
  outline-offset: 2px;
  animation: conveyor-pulse 1.6s ease-in-out infinite;
}
@keyframes conveyor-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
.conveyor-running-dot {
  display: inline-block; width: 7px; height: 7px; border-radius: 50%;
  background: #22c55e; animation: conveyor-blink 1.2s ease-in-out infinite;
}
@media (prefers-reduced-motion: reduce) {
  .conveyor-running, .conveyor-running-dot { animation: none; }
}
`

function validTarget(t) {
  return KEY_RE.test(t) || PR_URL_RE.test(t) || PR_NUM_RE.test(t)
}

// Short display name for a tab: the key, or "PR #n" for a PR link or number.
function tabLabel(target) {
  const url = target.match(PR_URL_RE)
  if (url) return `PR #${url[1]}`
  const num = target.match(PR_NUM_RE)
  if (num) return `PR #${num[1]}`
  return target
}

// Module-level handle to the plugin's storage, set in register().
let CTX = null

function loadConfig(key) {
  return CTX ? CTX.storage.get(STORAGE_PREFIX + key, {}) : {}
}

function saveConfig(key, cfg) {
  if (CTX) CTX.storage.set(STORAGE_PREFIX + key, cfg)
}

function runsOnText(cfg) {
  if (!cfg || !cfg.model) return "Runs on the chat's model"
  return cfg.reasoning ? `${cfg.model} · ${cfg.reasoning}` : cfg.model
}

// Steps and helpers offered for a tab. A teammate-PR tab keeps only review-safe actions.
function visibleSteps(list, kind) {
  return list
    .map(s => ({ ...s, actions: kind === 'review' ? s.actions.filter(a => a.reviewOk) : s.actions }))
    .filter(s => s.actions.length > 0)
}

// Creates the tab's chat on first use. The chat is titled with the target and
// opens in the tab's working directory when one was given.
async function createChat(tab) {
  const params = { title: tab.kind === 'review' ? `Review · ${tab.target}` : `Conveyor · ${tab.target}` }
  if (tab.cwd) {
    params.cwd = tab.cwd
    params.cwd_explicit = true
  }
  const res = await host.request('session.create', params)
  return { ...tab, sessionId: res.session_id, storedId: res.stored_session_id }
}

// Sends the request into the tab's chat. A configured model applies to this
// request only (`model_override`); the chat's own model is left alone.
async function sendToChat(sessionId, text, cfg) {
  const params = { session_id: sessionId, text }
  if (cfg && cfg.model) {
    params.model_override = {
      model: cfg.model,
      ...(cfg.provider ? { provider: cfg.provider } : {}),
      ...(cfg.reasoning ? { reasoning: cfg.reasoning } : {}),
    }
  }
  await host.request('prompt.submit', params)
  host.notify({ kind: 'info', message: `Sent: ${text} (${runsOnText(cfg)})` })
}

// Provider and model inventory, fetched when the first settings panel opens.
function useProviders(enabled) {
  const [state, setState] = useState({ providers: [], error: '', loading: false, done: false })
  useEffect(() => {
    if (!enabled || state.done || state.loading) return
    setState(s => ({ ...s, loading: true, error: '' }))
    host.request('model.options', {})
      .then(res => setState({ providers: res?.providers ?? [], error: '', loading: false, done: true }))
      .catch(err => setState({ providers: [], error: String(err?.message ?? err), loading: false, done: true }))
  }, [enabled])
  return state
}

function Field({ label, children }) {
  return jsxs('div', {
    style: { display: 'flex', flexDirection: 'column' },
    children: [jsx('div', { style: S.fieldLabel, children: label }), children],
  })
}

function ModelSettings({ cfg, onChange, providers, loading, error, color }) {
  const models = providers.find(p => p.slug === cfg.provider)?.models ?? []
  return jsxs('div', {
    style: { display: 'flex', flexDirection: 'column', gap: '8px', borderTop: `1px solid ${color}`, paddingTop: '8px' },
    children: [
      error ? jsx('div', { style: S.error, children: error }) : null,
      loading ? jsx('div', { style: S.status, children: 'Loading models…' }) : null,
      jsx(Field, {
        label: 'Provider',
        children: jsxs('select', {
          value: cfg.provider ?? '',
          style: S.select,
          onChange: e => onChange({ ...cfg, provider: e.target.value || undefined, model: undefined }),
          children: [
            jsx('option', { value: '', children: "Chat's provider" }),
            ...providers.map(p => jsx('option', { key: p.slug, value: p.slug, children: p.name || p.slug })),
          ],
        }),
      }),
      jsx(Field, {
        label: 'Model',
        children: jsxs('select', {
          value: cfg.model ?? '',
          style: S.select,
          onChange: e => onChange({ ...cfg, model: e.target.value || undefined }),
          children: [
            jsx('option', { value: '', children: "Chat's model" }),
            ...(cfg.model && !models.includes(cfg.model) ? [jsx('option', { key: 'current', value: cfg.model, children: cfg.model })] : []),
            ...models.map(m => jsx('option', { key: m, value: m, children: m })),
          ],
        }),
      }),
      jsx(Field, {
        label: 'Reasoning',
        children: jsxs('select', {
          value: cfg.reasoning ?? '',
          style: S.select,
          onChange: e => onChange({ ...cfg, reasoning: e.target.value || undefined }),
          children: [
            jsx('option', { value: '', children: 'Default' }),
            ...REASONING_LEVELS.map(l => jsx('option', { key: l, value: l, children: l })),
          ],
        }),
      }),
    ],
  })
}

function ActionButton({ action, color, onRun }) {
  return jsx('button', {
    type: 'button',
    title: `${COMMAND} ${action.req}`,
    onClick: () => onRun(action),
    style: { ...S.btn, ...(action.write ? S.btnWrite : {}), borderColor: action.write ? color : undefined },
    children: action.label,
  })
}

function Card({ step, cfg, open, onToggle, onConfig, providersState, onRun, dashed, running }) {
  const { tag, title, body, color, actions } = step
  return jsxs('div', {
    className: running ? 'conveyor-running' : undefined,
    style: {
      ...S.card,
      ...(dashed ? S.cardDashed : {}),
      borderLeft: `3px solid ${color}`,
      '--conveyor-glow': `${color}99`,
    },
    children: [
      jsxs('div', {
        style: S.head,
        children: [
          jsx('div', { style: { ...S.tag, color }, children: tag }),
          jsx('button', {
            type: 'button',
            title: 'Model for this step',
            'aria-label': 'Model for this step',
            onClick: onToggle,
            style: { ...S.gear, color: open ? color : undefined },
            children: jsx(Codicon, { name: 'settings-gear', size: '0.9rem' }),
          }),
        ],
      }),
      jsx('div', { style: S.cardTitle, children: title }),
      jsx('div', { style: S.body, children: body }),
      jsx('div', { style: S.runsOn, children: runsOnText(cfg) }),
      open
        ? jsxs('div', {
            style: { display: 'flex', flexDirection: 'column', gap: '8px' },
            children: [
              jsx(ModelSettings, {
                cfg,
                onChange: onConfig,
                providers: providersState.providers,
                loading: providersState.loading,
                error: providersState.error,
                color,
              }),
              jsx('button', { type: 'button', onClick: onToggle, style: S.btn, children: 'Done' }),
            ],
          })
        : jsx('div', {
            style: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: 'auto' },
            children: actions.map(a => jsx(ActionButton, { key: a.label, action: a, color, onRun: act => onRun(act, step.key) })),
          }),
    ],
  })
}

function TabBar({ tabs, activeId, busy, onSelect, onClose, onChat, onAdd, adding }) {
  return jsxs('div', {
    style: S.tabBar,
    children: [
      ...tabs.map(t => {
        const running = !!(t.sessionId && busy[t.sessionId])
        return jsxs('div', {
          key: t.id,
          style: { ...S.tab, ...(t.id === activeId ? S.tabActive : {}) },
          children: [
            jsxs('button', {
              type: 'button',
              onClick: () => onSelect(t.id),
              style: S.tabLabel,
              children: [
                running ? jsx('span', { className: 'conveyor-running-dot', title: 'Running' }) : null,
                t.label,
                t.kind === 'review' ? jsx('span', { style: S.badge, children: 'review' }) : null,
              ],
            }),
            t.storedId
              ? jsx('button', {
                  type: 'button',
                  title: "Go to this tab's chat",
                  'aria-label': 'Go to chat',
                  onClick: () => onChat(t),
                  style: S.tabClose,
                  children: jsx(Codicon, { name: 'comment-discussion', size: '0.8rem' }),
                })
              : null,
            jsx('button', {
              type: 'button',
              title: 'Close tab (the chat is kept)',
              'aria-label': 'Close tab',
              onClick: () => onClose(t.id),
              style: S.tabClose,
              children: jsx(Codicon, { name: 'close', size: '0.75rem' }),
            }),
          ],
        })
      }),
      adding ? null : jsx('button', { type: 'button', onClick: onAdd, style: S.tabAdd, children: '+ Tab' }),
    ],
  })
}

function AddTabForm({ onSubmit, onCancel }) {
  const [target, setTarget] = useState('')
  const [kind, setKind] = useState('mine')
  const [cwd, setCwd] = useState('')
  const [error, setError] = useState('')

  const submit = () => {
    const t = target.trim()
    if (!validTarget(t)) {
      setError('Enter a ticket key (ABC-123), a PR URL, or a PR number.')
      return
    }
    onSubmit({ target: t, kind, cwd: cwd.trim() })
  }

  return jsxs('div', {
    style: S.addForm,
    children: [
      jsx(Field, {
        label: 'Ticket or PR',
        children: jsx('input', {
          value: target,
          placeholder: 'ABC-123 or PR URL',
          onChange: e => setTarget(e.target.value),
          style: S.input,
        }),
      }),
      jsx(Field, {
        label: 'Type',
        children: jsxs('select', {
          value: kind,
          onChange: e => setKind(e.target.value),
          style: { ...S.select, width: '200px' },
          children: [
            jsx('option', { value: 'mine', children: 'My work' }),
            jsx('option', { value: 'review', children: "Teammate's PR (read-only)" }),
          ],
        }),
      }),
      jsx(Field, {
        label: 'Working directory (optional)',
        children: jsx('input', {
          value: cwd,
          placeholder: '~/dev/repo.worktrees/ABC-123',
          onChange: e => setCwd(e.target.value),
          style: { ...S.input, width: '300px' },
        }),
      }),
      jsx('button', { type: 'button', onClick: submit, style: S.btnInline, children: 'Add tab' }),
      jsx('button', { type: 'button', onClick: onCancel, style: S.btnInline, children: 'Cancel' }),
      error ? jsx('div', { style: { ...S.error, width: '100%' }, children: error }) : null,
    ],
  })
}

function TabHeader({ tab, running, onOpenChat, onNewChat }) {
  const status = running
    ? `Running: ${tab.lastLabel ?? 'flow'}…`
    : tab.sessionId ? 'Chat ready.' : 'Creating chat…'
  return jsxs('div', {
    style: { ...S.tabHead, borderLeft: `3px solid ${tab.kind === 'review' ? '#c27803' : '#2563eb'}` },
    children: [
      jsx('strong', { style: { color: 'var(--ui-text-primary, inherit)' }, children: tab.target }),
      tab.kind === 'review' ? jsx('span', { style: S.badge, children: 'read-only' }) : null,
      jsx('span', { style: S.status, children: status }),
      tab.cwd ? jsx('span', { style: S.status, children: tab.cwd }) : null,
      jsx('span', { style: { flex: 1 } }),
      tab.storedId ? jsx('button', { type: 'button', onClick: onOpenChat, style: S.btnInline, children: 'Open chat' }) : null,
      tab.sessionId ? jsx('button', { type: 'button', onClick: onNewChat, title: 'Start a new chat for this tab', style: S.btnInline, children: 'New chat' }) : null,
    ],
  })
}

function ConveyorPage() {
  const [tabs, setTabs] = useState(() => (CTX ? CTX.storage.get('tabs', []) : []))
  const [activeId, setActiveId] = useState(() => (CTX ? CTX.storage.get('activeTab', null) : null))
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [openKey, setOpenKey] = useState(null)
  const [configs, setConfigs] = useState(() => {
    const out = {}
    for (const s of [...STEPS, ...HELPERS]) out[s.key] = loadConfig(s.key)
    return out
  })
  const providersState = useProviders(openKey !== null)
  const busy = useValue(host.state.busyBySession) ?? {}

  // Persist tabs and the active tab whenever they change.
  useEffect(() => { if (CTX) CTX.storage.set('tabs', tabs) }, [tabs])
  useEffect(() => { if (CTX) CTX.storage.set('activeTab', activeId) }, [activeId])

  const active = tabs.find(t => t.id === activeId) ?? null

  const updateTab = next => setTabs(prev => prev.map(t => (t.id === next.id ? next : t)))

  const updateConfig = (key, next) => {
    setConfigs(prev => ({ ...prev, [key]: next }))
    saveConfig(key, next)
  }

  // A new tab gets its chat right away, so "Go to chat" works before the first flow.
  const addTab = async ({ target, kind, cwd }) => {
    const tab = { id: String(Date.now()), label: tabLabel(target), target, kind, cwd: cwd || undefined }
    setTabs(prev => [...prev, tab])
    setActiveId(tab.id)
    setAdding(false)
    setError('')
    try {
      updateTab(await createChat(tab))
    } catch (err) {
      setError(`Tab added, but its chat could not be created: ${err?.message ?? err}. The first flow will try again.`)
    }
  }

  const closeTab = id => {
    const rest = tabs.filter(t => t.id !== id)
    setTabs(rest)
    if (activeId === id) setActiveId(rest[0]?.id ?? null)
  }

  const runFlow = async (tab, text, cfg) => {
    try {
      let live = tab
      if (!tab.sessionId) {
        live = await createChat(tab)
        updateTab(live)
      }
      await sendToChat(live.sessionId, text, cfg)
    } catch (err) {
      host.notify({ kind: 'error', message: `Could not send: ${err?.message ?? err}. If you deleted this chat, use New chat on the tab.` })
    }
  }

  const run = (tab, action, stepKey) => {
    if (tab.kind === 'review' && !action.reviewOk) return
    const base = tab.kind === 'review' && action.reviewReq ? action.reviewReq : action.req
    const text = `${COMMAND} ${base.replace('{t}', tab.target)}`
    setError('')
    const next = { ...tab, lastStep: stepKey, lastLabel: action.label }
    updateTab(next)
    runFlow(next, text, configs[stepKey])
  }

  const openChat = tab => host.navigate('/' + encodeURIComponent(tab.storedId))
  const goToChat = tab => openChat(tab)
  const newChat = tab => updateTab({ ...tab, sessionId: undefined, storedId: undefined })

  const cardFor = (tab, step, dashed) => jsx(Card, {
    key: step.key,
    running: !!(tab.sessionId && busy[tab.sessionId] && tab.lastStep === step.key),
    step,
    cfg: configs[step.key] ?? {},
    open: openKey === step.key,
    onToggle: () => setOpenKey(prev => (prev === step.key ? null : step.key)),
    onConfig: next => updateConfig(step.key, next),
    providersState,
    onRun: (action, stepKey) => run(tab, action, stepKey),
    dashed,
  })

  return jsxs('div', {
    style: S.page,
    children: [
      jsx('style', { children: CSS }),
      jsxs('div', {
        children: [
          jsx('h1', { style: S.title, children: 'Conveyor' }),
          jsx('div', { style: S.sub, children: 'One tab per ticket or PR, each with its own chat. Dashed buttons change external state. The gear sets the model for that step.' }),
        ],
      }),

      jsx(TabBar, {
        tabs,
        activeId,
        busy,
        onChat: goToChat,
        onSelect: setActiveId,
        onClose: closeTab,
        onAdd: () => setAdding(true),
        adding,
      }),

      adding ? jsx(AddTabForm, { onSubmit: addTab, onCancel: () => setAdding(false) }) : null,

      error ? jsx('div', { style: S.error, children: error }) : null,

      active
        ? jsxs('div', {
            style: { display: 'flex', flexDirection: 'column', gap: '18px' },
            children: [
              jsx(TabHeader, {
                tab: active,
                running: !!(active.sessionId && busy[active.sessionId]),
                onOpenChat: () => openChat(active),
                onNewChat: () => newChat(active),
              }),
              jsxs('div', {
                children: [
                  jsx('div', { style: S.label, children: 'Main path' }),
                  jsx('div', { style: S.lane, children: visibleSteps(STEPS, active.kind).map(s => cardFor(active, s, false)) }),
                ],
              }),
              jsxs('div', {
                children: [
                  jsx('div', { style: S.label, children: 'Read-only helpers and sub-steps' }),
                  jsx('div', { style: S.lane, children: visibleSteps(HELPERS, active.kind).map(h => cardFor(active, { ...h, color: '#64748b' }, true)) }),
                ],
              }),
            ],
          })
        : jsx('div', { style: S.status, children: 'No tabs yet. Add one for a ticket you work on, or a teammate\'s PR.' }),
    ],
  })
}

export default {
  id: ID,
  name: 'Conveyor',
  register(ctx) {
    CTX = ctx
    ctx.register({
      id: 'page',
      area: ROUTES_AREA,
      title: 'Conveyor',
      data: { path: '/conveyor' },
      render: () => jsx(ConveyorPage, {}),
    })
    ctx.register({
      id: 'nav',
      area: SIDEBAR_NAV_AREA,
      data: { path: '/conveyor', label: 'Conveyor', codicon: 'project' },
    })
  },
}
