/**
 * Conveyor for the Hermes desktop app.
 *
 * A "Conveyor" page in the sidebar with one button per flow. Clicking a button
 * sends `/conveyor <request>` to the focused chat, where a `conveyor` skill runs
 * it. The skill is the only source of the flow rules; this plugin only builds
 * the request text.
 *
 * Layout: six steps in a lane, read-only helpers below. Colours come from the
 * theme where possible.
 */

import { ROUTES_AREA, SIDEBAR_NAV_AREA, host, useValue } from '@hermes/plugin-sdk'
import { useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'conveyor'
const COMMAND = '/conveyor'

const KEY_RE = /^[A-Za-z][A-Za-z0-9]+-\d+$/
const PR_URL_RE = /github\.com\/[^/]+\/[^/]+\/pull\/\d+/
const PR_NUM_RE = /^#?\d+$/

// `{t}` is replaced with the target typed above. Actions without `{t}` need no target.
// `write: true` marks actions that change external state (tickets, PRs, chat).
const STEPS = [
  {
    tag: 'No code',
    title: '1 · Refine',
    color: '#7c3aed',
    body: 'Analyse a ticket: is it already done, which repos are affected, what is still open. No code changes.',
    actions: [{ label: 'Refine', req: 'refine {t}' }],
  },
  {
    tag: 'Code',
    title: '2 · Implement',
    color: '#2563eb',
    body: 'Make the change on a feature branch and run the checks. Leaves changes uncommitted.',
    actions: [{ label: 'Implement', req: 'implement {t}' }],
  },
  {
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
    tag: 'Validate',
    title: '5 · QA',
    color: '#4f46e5',
    body: 'Check the acceptance criteria in a running environment and record the evidence.',
    actions: [{ label: 'QA', req: 'test {t}' }],
  },
  {
    tag: 'Stop here',
    title: '6 · Hand-off',
    color: '#6b7280',
    body: 'Report the state. Moving the ticket to review is a write action.',
    actions: [{ label: 'Move to code review', req: 'move {t} to code review', write: true }],
  },
]

const HELPERS = [
  { tag: 'Read-only', title: 'Verify', body: 'Checks each claim in a draft against the code, citing file and line.', actions: [{ label: 'Verify', req: 'verify {t}' }] },
  { tag: 'Read-only', title: 'Estimate', body: 'Suggests story points. Writes nothing.', actions: [{ label: 'Estimate', req: 'estimate {t}' }] },
  { tag: 'Sub-step of implement', title: 'Check', body: 'Self-review of the current branch. No new code.', actions: [{ label: 'Check branch', req: 'check' }] },
  { tag: 'Chat', title: 'Notify', body: 'Posts the PR list to the team channel.', actions: [{ label: 'Notify', req: 'notify {t}', write: true }] },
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
  tag: { fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' },
  cardTitle: { fontSize: '14px', fontWeight: 650, color: 'var(--ui-text-primary, inherit)' },
  body: { fontSize: '12px', lineHeight: 1.45, color: 'var(--ui-text-tertiary)' },
  btn: { width: '100%', textAlign: 'left', padding: '6px 9px', borderRadius: '6px', border: '1px solid var(--ui-stroke-secondary)', background: 'transparent', color: 'inherit', fontSize: '12px', cursor: 'pointer' },
  btnWrite: { borderStyle: 'dashed' },
  status: { fontSize: '12px', color: 'var(--ui-text-tertiary)' },
}

function validTarget(t) {
  return KEY_RE.test(t) || PR_URL_RE.test(t) || PR_NUM_RE.test(t)
}

// Sends the request into the focused chat, where the agent runs the conveyor skill.
async function sendToChat(text) {
  const sid = host.state.focusedSessionId.get()
  if (!sid) {
    host.notify({ kind: 'error', message: 'Open a chat first. Flows run in the focused chat.' })
    return
  }
  try {
    await host.request('prompt.submit', { session_id: sid, text })
    host.notify({ kind: 'info', message: `Sent: ${text}` })
  } catch (err) {
    host.notify({ kind: 'error', message: `Could not send: ${err?.message ?? err}` })
  }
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

function Card({ tag, title, body, color, dashed, actions, onRun }) {
  return jsxs('div', {
    style: { ...S.card, ...(dashed ? S.cardDashed : {}), borderLeft: `3px solid ${color}` },
    children: [
      jsx('div', { style: { ...S.tag, color }, children: tag }),
      jsx('div', { style: S.cardTitle, children: title }),
      jsx('div', { style: S.body, children: body }),
      jsx('div', {
        style: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: 'auto' },
        children: actions.map(a => jsx(ActionButton, { key: a.label, action: a, color, onRun })),
      }),
    ],
  })
}

function ConveyorPage() {
  const [target, setTarget] = useState('')
  const [error, setError] = useState('')
  const focused = useValue(host.state.focusedSessionId)

  const run = action => {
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
    sendToChat(`${COMMAND} ${text}`)
  }

  return jsxs('div', {
    style: S.page,
    children: [
      jsxs('div', {
        children: [
          jsx('h1', { style: S.title, children: 'Conveyor' }),
          jsx('div', { style: S.sub, children: 'One request, one flow, each with defined exits. Dashed buttons change external state.' }),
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
          jsx('div', {
            style: S.lane,
            children: STEPS.map(step => jsx(Card, { key: step.title, ...step, onRun: run })),
          }),
        ],
      }),

      jsxs('div', {
        children: [
          jsx('div', { style: S.label, children: 'Read-only helpers and sub-steps' }),
          jsx('div', {
            style: S.lane,
            children: HELPERS.map(h => jsx(Card, { key: h.title, ...h, color: '#64748b', dashed: true, onRun: run })),
          }),
        ],
      }),
    ],
  })
}

export default {
  id: ID,
  name: 'Conveyor',
  register(ctx) {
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
