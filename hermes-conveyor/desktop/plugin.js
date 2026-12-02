/**
 * Conveyor for the Hermes desktop app.
 *
 * A "Conveyor" page in the sidebar with one button per flow. Clicking a button
 * sends `/conveyor <request>` to the focused chat, where a `conveyor` skill runs
 * it. The skill is the only source of the flow rules; this plugin only builds
 * the request text.
 *
 * Each step has a gear to pick the model (and reasoning level) it runs on. The
 * choice applies to that one request via `prompt.submit`'s `model_override`, so
 * the chat's own model does not change.
 *
 * Layout: six steps in a lane, read-only helpers below. Colours come from the
 * theme where possible.
 */

import { Codicon, ROUTES_AREA, SIDEBAR_NAV_AREA, host, useValue } from '@hermes/plugin-sdk'
import { useEffect, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'conveyor'
const COMMAND = '/conveyor'
const STORAGE_PREFIX = 'step:'
const REASONING_LEVELS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']

const KEY_RE = /^[A-Za-z][A-Za-z0-9]+-\d+$/
const PR_URL_RE = /github\.com\/[^/]+\/[^/]+\/pull\/\d+/
const PR_NUM_RE = /^#?\d+$/

// `{t}` is replaced with the target typed above. Actions without `{t}` need no target.
// `write: true` marks actions that change external state (tickets, PRs, chat).
// `key` is the storage id of the step's model setting; keep it stable.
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
      { label: 'Review PR', req: 'review PR {t}', write: true },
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
  { key: 'verify', tag: 'Read-only', title: 'Verify', body: 'Checks each claim in a draft against the code, citing file and line.', actions: [{ label: 'Verify', req: 'verify {t}' }] },
  { key: 'estimate', tag: 'Read-only', title: 'Estimate', body: 'Suggests story points. Writes nothing.', actions: [{ label: 'Estimate', req: 'estimate {t}' }] },
  { key: 'check', tag: 'Sub-step of implement', title: 'Check', body: 'Self-review of the current branch. No new code.', actions: [{ label: 'Check branch', req: 'check' }] },
  { key: 'notify', tag: 'Chat', title: 'Notify', body: 'Posts the PR list to the team channel.', actions: [{ label: 'Notify', req: 'notify {t}', write: true }] },
]

const S = {
  page: { display: 'flex', flexDirection: 'column', gap: '18px', padding: '20px 24px', fontSize: '13px', color: 'var(--ui-text-secondary)', overflowY: 'auto', height: '100%', boxSizing: 'border-box' },
  title: { fontSize: '20px', fontWeight: 700, color: 'var(--ui-text-primary, inherit)', margin: 0 },
  sub: { color: 'var(--ui-text-tertiary)', marginTop: '4px' },
  label: { fontSize: '11px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ui-text-tertiary)', margin: '0 0 8px' },
  input: { width: '360px', maxWidth: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid var(--ui-stroke-secondary)', background: 'transparent', color: 'inherit', fontSize: '13px', outline: 'none' },
  error: { color: '#d6453d', marginTop: '6px', fontSize: '12px' },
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
  btnWrite: { borderStyle: 'dashed' },
  select: { width: '100%', padding: '5px 7px', borderRadius: '6px', border: '1px solid var(--ui-stroke-secondary)', background: 'transparent', color: 'inherit', fontSize: '12px', colorScheme: 'dark' },
  fieldLabel: { fontSize: '11px', color: 'var(--ui-text-tertiary)', marginBottom: '3px' },
  status: { fontSize: '12px', color: 'var(--ui-text-tertiary)' },
}

function validTarget(t) {
  return KEY_RE.test(t) || PR_URL_RE.test(t) || PR_NUM_RE.test(t)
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

// Sends the request into the focused chat. A configured model applies to this
// request only (`model_override`); the chat's own model is left alone.
async function sendToChat(text, cfg) {
  const sid = host.state.focusedSessionId.get()
  if (!sid) {
    host.notify({ kind: 'error', message: 'Open a chat first. Flows run in the focused chat.' })
    return
  }
  const params = { session_id: sid, text }
  if (cfg && cfg.model) {
    params.model_override = {
      model: cfg.model,
      ...(cfg.provider ? { provider: cfg.provider } : {}),
      ...(cfg.reasoning ? { reasoning: cfg.reasoning } : {}),
    }
  }
  try {
    await host.request('prompt.submit', params)
    host.notify({ kind: 'info', message: `Sent: ${text} (${runsOnText(cfg)})` })
  } catch (err) {
    host.notify({ kind: 'error', message: `Could not send: ${err?.message ?? err}` })
  }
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

function Card({ step, cfg, open, onToggle, onConfig, providersState, onRun, dashed }) {
  const { tag, title, body, color, actions } = step
  return jsxs('div', {
    style: { ...S.card, ...(dashed ? S.cardDashed : {}), borderLeft: `3px solid ${color}` },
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

function ConveyorPage() {
  const [target, setTarget] = useState('')
  const [error, setError] = useState('')
  const [openKey, setOpenKey] = useState(null)
  const [configs, setConfigs] = useState(() => {
    const out = {}
    for (const s of [...STEPS, ...HELPERS]) out[s.key] = loadConfig(s.key)
    return out
  })
  const focused = useValue(host.state.focusedSessionId)
  const providersState = useProviders(openKey !== null)

  const updateConfig = (key, next) => {
    setConfigs(prev => ({ ...prev, [key]: next }))
    saveConfig(key, next)
  }

  const run = (action, stepKey) => {
    let text = action.req
    if (action.req.includes('{t}')) {
      const t = target.trim()
      if (!validTarget(t)) {
        setError('Enter a ticket key (ABC-123), a PR URL, or a PR number.')
        return
      }
      text = action.req.replace('{t}', t)
    }
    setError('')
    sendToChat(`${COMMAND} ${text}`, configs[stepKey])
  }

  const toggle = key => setOpenKey(prev => (prev === key ? null : key))

  const cardFor = (step, dashed) => jsx(Card, {
    key: step.key,
    step,
    cfg: configs[step.key] ?? {},
    open: openKey === step.key,
    onToggle: () => toggle(step.key),
    onConfig: next => updateConfig(step.key, next),
    providersState,
    onRun: run,
    dashed,
  })

  return jsxs('div', {
    style: S.page,
    children: [
      jsxs('div', {
        children: [
          jsx('h1', { style: S.title, children: 'Conveyor' }),
          jsx('div', { style: S.sub, children: 'One request, one flow, each with defined exits. Dashed buttons change external state. The gear sets the model for that step.' }),
        ],
      }),

      jsxs('div', {
        children: [
          jsx('div', { style: S.label, children: 'Target' }),
          jsx('input', {
            value: target,
            placeholder: 'ABC-123, a PR URL, or a PR number',
            onChange: e => setTarget(e.target.value),
            style: S.input,
          }),
          error ? jsx('div', { style: S.error, children: error }) : null,
          jsx('div', {
            style: { ...S.status, marginTop: '6px' },
            children: focused ? 'Flows run in the focused chat.' : 'No chat is focused. Open a chat first.',
          }),
        ],
      }),

      jsxs('div', {
        children: [
          jsx('div', { style: S.label, children: 'Main path' }),
          jsx('div', { style: S.lane, children: STEPS.map(step => cardFor(step, false)) }),
        ],
      }),

      jsxs('div', {
        children: [
          jsx('div', { style: S.label, children: 'Read-only helpers and sub-steps' }),
          jsx('div', { style: S.lane, children: HELPERS.map(h => cardFor({ ...h, color: '#64748b' }, true)) }),
        ],
      }),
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
