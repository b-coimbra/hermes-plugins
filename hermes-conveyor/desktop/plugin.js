/**
 * Conveyor for the Hermes desktop app.
 *
 * A "Conveyor" page in the sidebar with one button per flow. Clicking a button
 * sends `/conveyor <request>` to the focused chat, where the conveyor skill runs
 * it. The skill stays the only source of the flow rules; this plugin only
 * builds the request text.
 *
 * Layout follows the Conveyor diagram: six steps in a lane, read-only helpers
 * below, global rules at the bottom. Colours come from the theme where possible.
 */

import { ROUTES_AREA, SIDEBAR_NAV_AREA, host, useValue } from '@hermes/plugin-sdk'
import { useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'conveyor'

const KEY_RE = /^[A-Za-z]{2,}-\d+$/
const PR_URL_RE = /github\.com\/[^/]+\/[^/]+\/pull\/\d+/
const PR_NUM_RE = /^#?\d+$/

// `{t}` is replaced with the target typed above. Actions without `{t}` need no target.
const STEPS = [
  {
    tag: 'No code',
    title: '1 · Refinement',
    color: '#7c3aed',
    body: 'Read the card, check if it is already fixed, map the repos. Writes the analysis to Jira.',
    actions: [{ label: 'Refine', req: 'refine {t}' }],
  },
  {
    tag: 'Code',
    title: '2 · Dev',
    color: '#2563eb',
    body: 'Branch from main, minimal change, lint, build and tests as CI. Leaves changes uncommitted.',
    actions: [{ label: 'Implement', req: 'implement {t}' }],
  },
  {
    tag: 'Ship',
    title: '3 · PR',
    color: '#0f9d8a',
    body: 'Commit and open the PR into main. Jira comment, then Aguardando Code Review.',
    actions: [
      { label: 'Open PR', req: 'open PR {t}' },
      { label: 'Open PR + dev', req: 'open PR {t} dev' },
      { label: 'Open PR + hom', req: 'open PR {t} hom' },
      { label: 'Open PR + all', req: 'open PR {t} all' },
    ],
  },
  {
    tag: 'Gate',
    title: '4 · Review',
    color: '#c27803',
    body: 'Diff by file class. Posts only Blocker and Major findings that pass the Tech Lead filter.',
    actions: [
      { label: 'Review PR', req: 'review PR {t}' },
      { label: 'Address review', req: 'address-review {t}' },
    ],
  },
  {
    tag: 'Validate',
    title: '5 · QA',
    color: '#4f46e5',
    body: 'Acceptance criteria on the deploy environment, with an MP4 recording attached to Jira.',
    actions: [{ label: 'QA', req: 'test {t}' }],
  },
  {
    tag: 'Stop here',
    title: '6 · Hand-off',
    color: '#6b7280',
    body: 'Report the state. Aguardando Testes only when you ask. Production is never the agent.',
    actions: [{ label: 'Move to code review', req: 'move {t} to code review', write: true }],
  },
]

const HELPERS = [
  { tag: 'Read-only · inside refinement', title: 'Verify', body: 'Checks each claim against the code, cites file:line.', actions: [{ label: 'Verify', req: 'verify {t}' }] },
  { tag: 'Read-only', title: 'Estimate', body: 'Story points, anchored on scored POC cards. Writes nothing.', actions: [{ label: 'Estimate', req: 'estimate {t}' }] },
  { tag: 'Sub-step of dev', title: 'Check', body: 'Self-review of the current branch, no new code.', actions: [{ label: 'Check branch', req: 'check' }] },
  { tag: 'Slack', title: 'Notify', body: 'Posts the PR list to #notificações-poc in a fixed format.', actions: [{ label: 'Notify', req: 'notify {t}', write: true }] },
]

const RULES = [
  'Writes only to MedCof-Tech repos on the writable list.',
  'Never push to dev, hom or main. PRs only. Branches flow main → hom → dev.',
  'Never move a card to production. Aguardando Testes only on explicit ask.',
  'A "don\'t move the card" or "don\'t post" in your request overrides every Jira and Slack step.',
  'Repo AGENTS.md, CLAUDE.md and .cursor/rules beat the skill.',
  'Technical decisions go to the developer. Product decisions go to the PO.',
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
  rules: { margin: 0, paddingLeft: '18px', lineHeight: 1.7, fontSize: '12px', color: 'var(--ui-text-tertiary)' },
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
    title: `/conveyor ${action.req}`,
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
        setError('Enter a Jira key (POC-123), a PR URL, or a PR number.')
        return
      }
      text = action.req.replace('{t}', t)
    }
    setError('')
    sendToChat(`/conveyor ${text}`)
  }

  return jsxs('div', {
    style: S.page,
    children: [
      jsxs('div', {
        children: [
          jsx('h1', { style: S.title, children: 'Conveyor' }),
          jsx('div', { style: S.sub, children: 'One request, one flow, each with defined exits.' }),
        ],
      }),

      jsxs('div', {
        children: [
          jsx('div', { style: S.label, children: 'Target' }),
          jsx('input', {
            value: target,
            placeholder: 'POC-1203, a PR URL, or a PR number',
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

      jsxs('div', {
        children: [
          jsx('div', { style: S.label, children: 'Global rules' }),
          jsx('ul', { style: S.rules, children: RULES.map(r => jsx('li', { key: r, children: r })) }),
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
