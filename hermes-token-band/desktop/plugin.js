/**
 * Token Optimizer band for the Hermes desktop app.
 *
 * A port of the band the Claude desktop app shows above the prompt: Clawd, the
 * quality grade, context fill, the cache clock, one sentence with at most one
 * button, and the dashboard link. It docks under the conversation.
 *
 * Numbers come from this plugin's backend (dashboard/plugin_api.py in
 * ~/.hermes/plugins/token-optimizer-band, which reads the token-optimizer
 * engine) and from the live usage the app already streams for the focused chat.
 */

import { atom, haptic, host, Tip, useQuery, useValue } from '@hermes/plugin-sdk'
import { useEffect, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'token-optimizer-band'
const POLL_MS = 15 * 1000
const FRESH_ARM_MS = 6000
const DASHBOARD_TIMEOUT_MS = 330 * 1000

// Status tones, as the Claude band draws them.
const TONE = { good: '#2f9e55', caution: '#c98a1b', bad: '#d6453d', cold: '#4f8fd0' }

// Set in register(); the backend namespace for this plugin.
let rest = null

// The band's pane is registered and disposed as the user opens and closes it.
// The choice is saved in ctx.storage, so a closed band stays closed on restart.
let CTX = null
let paneDispose = null
const hiddenAtom = atom(false)

function paneContribution() {
  return {
    id: 'band',
    area: 'panes',
    title: 'token optimizer',
    data: {
      placement: 'bottom',
      dock: { pane: 'workspace', pos: 'bottom' },
      height: '84px',
    },
    render: () => jsx(Band, {}),
  }
}

function showBand() {
  if (!CTX) return
  if (paneDispose) paneDispose()
  paneDispose = CTX.register(paneContribution())
  hiddenAtom.set(false)
  CTX.storage.set('hidden', false)
}

function hideBand() {
  if (paneDispose) {
    paneDispose()
    paneDispose = null
  }
  hiddenAtom.set(true)
  if (CTX) CTX.storage.set('hidden', true)
}

// Status-bar toggle: always visible, so a closed band can be brought back.
function BandToggle() {
  const hidden = useValue(hiddenAtom)
  return jsx(Tip, {
    label: hidden ? 'Show the Token Optimizer band' : 'Hide the Token Optimizer band',
    children: jsxs('button', {
      type: 'button',
      onClick: () => (hidden ? showBand() : hideBand()),
      style: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '0 6px',
        border: 'none',
        background: 'transparent',
        color: 'var(--ui-text-tertiary)',
        fontSize: 11,
        cursor: 'pointer',
      },
      children: [
        jsx('span', {
          style: {
            display: 'inline-block',
            width: 6,
            height: 6,
            borderRadius: 3,
            background: hidden ? 'var(--ui-stroke-secondary)' : TONE.good,
          },
        }),
        'Token Optimizer',
      ],
    }),
  })
}

function gradeTone(grade) {
  if (grade === 'S' || grade === 'A') return TONE.good
  if (grade === 'B') return TONE.caution
  if (grade === 'C' || grade === 'D' || grade === 'F') return TONE.bad
  return null
}

function durationLabel(seconds) {
  if (seconds == null || Number.isNaN(seconds)) return '?'
  if (seconds >= 3600) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
  if (seconds >= 60) return `${Math.floor(seconds / 60)}m`
  return `${Math.max(0, Math.floor(seconds))}s`
}

// Clawd, on the 18 x 14 grid the Claude band uses. A still frame: the pose
// follows the session's mood (calm, worried, panic) through its sweat drop.
function Clawd({ mood }) {
  const skin = '#d97757'
  const eye = '#2a1a12'
  const spark = '#7d8590'
  const px = (x, y, w, h, fill) => jsx('rect', { x, y, width: w, height: h, fill })
  const drop = mood === 'panic' ? px(17, 3, 1, 2, TONE.cold) : mood === 'worried' ? px(0, 3, 1, 2, TONE.cold) : null
  return jsxs('svg', {
    width: 36,
    height: 28,
    viewBox: '0 0 18 14',
    shapeRendering: 'crispEdges',
    role: 'img',
    'aria-label': 'Clawd',
    style: { flex: '0 0 auto' },
    children: [
      px(2, 0, 1, 1, spark), px(1, 1, 1, 1, spark), px(3, 1, 1, 1, spark),
      px(15, 0, 1, 1, spark), px(14, 1, 1, 1, spark), px(16, 1, 1, 1, spark),
      px(0, 6, 2, 2, skin), px(16, 6, 2, 2, skin),
      px(2, 4, 14, 6, skin),
      px(5, 5, 1, 2, eye), px(12, 5, 1, 2, eye),
      px(3, 10, 1, 3, skin), px(6, 10, 1, 3, skin), px(11, 10, 1, 3, skin), px(14, 10, 1, 3, skin),
      drop,
    ],
  })
}

// A 20px ring: solid arc for a measured fraction, dashed when cold (the Claude mark).
function Ring({ fraction, color, dashed }) {
  const c = 2 * Math.PI * 7
  const pct = Math.max(0, Math.min(1, fraction || 0))
  return jsxs('svg', {
    width: 20,
    height: 20,
    viewBox: '0 0 20 20',
    style: { flex: '0 0 auto' },
    children: [
      jsx('circle', {
        cx: 10,
        cy: 10,
        r: 7,
        fill: 'none',
        strokeWidth: 3.2,
        style: { stroke: dashed ? color : 'var(--ui-stroke-secondary)' },
        strokeDasharray: dashed ? '2.2 2.2' : undefined,
      }),
      !dashed && pct > 0
        ? jsx('circle', {
            cx: 10,
            cy: 10,
            r: 7,
            fill: 'none',
            strokeWidth: 3.2,
            strokeLinecap: 'round',
            style: { stroke: color },
            strokeDasharray: `${(c * pct).toFixed(1)} ${c.toFixed(1)}`,
            transform: 'rotate(-90 10 10)',
          })
        : null,
    ],
  })
}

function GradeBadge({ grade }) {
  const tone = gradeTone(grade)
  return jsx('span', {
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: 20,
      height: 20,
      borderRadius: 5,
      fontSize: 11.5,
      fontWeight: 700,
      color: '#ffffff',
      background: tone || 'var(--ui-stroke-secondary)',
    },
    children: grade || '?',
  })
}

function Mark({ tip, children }) {
  return jsx(Tip, {
    label: tip,
    children: jsxs('span', {
      style: { display: 'inline-flex', alignItems: 'center', gap: 6 },
      children,
    }),
  })
}

function Band() {
  const sid = useValue(host.state.focusedStoredSessionId) || ''
  const usage = useValue(host.state.focusedUsage)
  const [now, setNow] = useState(() => Date.now() / 1000)
  const [busy, setBusy] = useState('')
  const [armed, setArmed] = useState(false)

  // The cache clock counts down between polls.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() / 1000), 1000)
    return () => clearInterval(timer)
  }, [])

  // Live context from the app's own usage stream. The query key moves in
  // 0.5% steps so a streaming turn does not refetch on every token.
  const used = usage && usage.context_used != null ? Number(usage.context_used) : null
  const max = usage && usage.context_max != null ? Number(usage.context_max) : null
  const haveLive = used != null && max > 0
  const bucket = haveLive ? Math.round((used / max) * 200) : null
  const liveParams = haveLive ? `&context_tokens=${Math.round(used)}&context_window=${Math.round(max)}` : ''

  const q = useQuery({
    queryKey: [ID, sid, bucket],
    enabled: Boolean(sid),
    queryFn: () => rest(`/status?session_id=${encodeURIComponent(sid)}${liveParams}`),
    refetchInterval: POLL_MS,
    staleTime: 5000,
  })

  const data = q.data && q.data.ok ? q.data : null
  // A thrown request means the backend is not mounted (plugin not enabled).
  // A reply with ok: false carries the engine's own reason.
  const backendOff = Boolean(q.isError)
  const refusal = q.data && q.data.ok === false ? String(q.data.error || 'unavailable') : ''

  const grade = data && data.quality ? data.quality.grade : '?'
  const livePct = haveLive ? (used / max) * 100 : data && data.context ? data.context.percent : null
  const secondsLeft =
    data && data.cache && data.cache.secondsLeft != null && data.generated_at
      ? data.cache.secondsLeft - (now - data.generated_at)
      : null
  const cacheState = secondsLeft == null ? 'unknown' : secondsLeft <= 0 ? 'cold' : secondsLeft <= 300 ? 'warning' : 'warm'
  const lifetime = data && data.cache && data.cache.lifetime ? data.cache.lifetime : 3600
  const mood = grade === 'F' || (livePct ?? 0) >= 95 ? 'panic' : grade === 'D' || (livePct ?? 0) >= 85 ? 'worried' : 'calm'

  let sentence
  if (data) sentence = data.sentence
  else if (backendOff) sentence = 'Token Optimizer backend is off. Run: hermes plugins enable token-optimizer-band'
  else if (refusal) sentence = `Token Optimizer: ${refusal}`
  else if (sid) sentence = 'Waiting for the first reply.'
  else sentence = 'No session yet.'
  const action = data ? data.action : null

  // host.composer.submit returns false when no visible composer answers for
  // this session; say so instead of doing nothing.
  const sendToChat = (text, failMessage) => {
    const sent = host.composer.submit(sid, text)
    if (!sent) host.notify({ kind: 'error', message: failMessage })
    return sent
  }
  const cleanUp = () => {
    haptic('tap')
    sendToChat('/compress here', 'Open this chat to clean up its context.')
  }
  // Start fresh takes two clicks, as in the Claude band. /new starts a session;
  // the token-optimizer checkpoints the old one on reset.
  const startFresh = () => {
    if (!armed) {
      setArmed(true)
      setTimeout(() => setArmed(false), FRESH_ARM_MS)
      return
    }
    setArmed(false)
    haptic('tap')
    sendToChat('/new --yes', 'Open this chat to start fresh.')
  }
  const openDashboard = () => {
    if (busy) return
    setBusy('dashboard')
    rest('/dashboard', { method: 'POST', body: { session_id: sid }, timeoutMs: DASHBOARD_TIMEOUT_MS })
      .then(r => host.notify({
        kind: r && r.ok ? 'info' : 'error',
        message: r && r.ok ? 'Token Optimizer dashboard opened.' : `Could not open the dashboard: ${r && r.error ? r.error : 'unknown error'}`,
      }))
      .catch(err => host.notify({ kind: 'error', message: `Could not open the dashboard: ${err && err.message ? err.message : err}` }))
      .finally(() => setBusy(''))
  }

  // Both buttons are always there, as in the Claude band. The sentence's
  // suggested action (action) is the one drawn as the primary button.
  const cleanButton = jsx(Button, {
    label: 'Clean up',
    onClick: cleanUp,
    disabled: !sid,
    emphasis: action === 'cleanup',
  })
  const freshButton = jsx(Button, {
    label: armed ? 'Confirm start fresh' : 'Start fresh',
    onClick: startFresh,
    disabled: !sid,
    emphasis: action === 'fresh' || armed,
  })
  const actionButton = jsxs('span', {
    style: { display: 'inline-flex', gap: 6 },
    children: [cleanButton, freshButton],
  })

  const startedAt = data && data.started_at ? data.started_at : null
  const sessionMinutes = startedAt ? Math.floor((now - startedAt) / 60) : null
  const drag = data && data.quality && data.quality.drag ? data.quality.drag.label : null
  const qualityTip = data
    ? [
        sessionMinutes != null ? `Session ${sessionMinutes} min` : null,
        `${data.quality.toolCalls} tool calls`,
        `${data.quality.compactions} compactions`,
        drag ? `Biggest drag: ${drag}` : null,
      ].filter(Boolean).join(' · ')
    : 'Quality grade from the token-optimizer'

  const ctxPctLabel = livePct == null ? '–' : `${Math.round(livePct)}%`
  const ctxTip = data && data.context && data.context.window
    ? `${Math.round(data.context.tokens || 0).toLocaleString()} of ${Math.round(data.context.window).toLocaleString()} tokens`
    : 'Context fill'

  const cacheColor = cacheState === 'cold' ? TONE.cold : cacheState === 'warning' ? TONE.caution : cacheState === 'warm' ? TONE.good : 'var(--ui-stroke-secondary)'
  const cacheWord = cacheState === 'cold' ? 'cold' : cacheState === 'unknown' ? '?' : durationLabel(secondsLeft)
  const cacheTip = data && data.cache && data.cache.measured
    ? `Prompt cache, ${Math.round(lifetime / 60)} min lifetime (measured). ${data.cache.tokensAtStake ? `Next message re-reads ~${data.cache.tokensAtStake.toLocaleString()} tokens at full price if it lapses.` : ''}`
    : `Prompt cache, estimated ${Math.round(lifetime / 60)} min lifetime from the last reply.`

  const topRow = jsxs('div', {
    style: { display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 },
    children: [
      jsx(Clawd, { mood }),
      jsx('span', { style: { fontWeight: 600, whiteSpace: 'nowrap' }, children: 'Token Optimizer' }),
      jsx('span', {
        style: { color: 'var(--ui-text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 },
        children: sentence,
      }),
      jsx('span', { style: { flex: '1 1 auto' } }),
      actionButton,
      jsx('button', {
        type: 'button',
        'aria-label': 'Close the Token Optimizer band',
        title: 'Close (reopen from the status bar)',
        onClick: hideBand,
        style: {
          border: 'none',
          background: 'transparent',
          color: 'var(--ui-text-tertiary)',
          fontSize: 16,
          lineHeight: 1,
          padding: '0 4px',
          cursor: 'pointer',
        },
        children: '×',
      }),
    ],
  })

  const statusRow = jsxs('div', {
    style: { display: 'flex', alignItems: 'center', gap: 16, color: 'var(--ui-text-tertiary)', fontSize: 12 },
    children: [
      jsx(Mark, {
        tip: qualityTip,
        children: [
          jsx(GradeBadge, { grade }),
          jsxs('span', { children: [jsx('b', { style: { color: 'var(--ui-text-primary)' }, children: data && data.quality.score != null ? String(Math.round(data.quality.score)) : '–' }), ' quality'] }),
        ],
      }),
      jsx(Mark, {
        tip: ctxTip,
        children: [
          jsx(Ring, { fraction: livePct == null ? 0 : livePct / 100, color: livePct != null && livePct >= 85 ? TONE.bad : livePct != null && livePct >= 70 ? TONE.caution : TONE.good }),
          jsxs('span', { children: [jsx('b', { style: { color: 'var(--ui-text-primary)' }, children: ctxPctLabel }), ' context'] }),
        ],
      }),
      jsx(Mark, {
        tip: cacheTip,
        children: [
          jsx(Ring, {
            fraction: cacheState === 'warm' || cacheState === 'warning' ? secondsLeft / lifetime : 0,
            color: cacheColor,
            dashed: cacheState === 'cold',
          }),
          cacheState === 'cold'
            ? jsxs('span', { children: [jsx('b', { style: { color: 'var(--ui-text-primary)' }, children: 'cold' }), ' cache'] })
            : jsxs('span', {
                children: [
                  jsx('b', { style: { color: 'var(--ui-text-primary)' }, children: cacheWord }),
                  cacheState === 'unknown' ? ' cache' : ' left',
                ],
              }),
        ],
      }),
      jsx('span', { style: { flex: '1 1 auto' } }),
      jsx(Button, {
        label: busy ? 'Opening the dashboard…' : 'Dashboard ↗',
        onClick: openDashboard,
        disabled: Boolean(busy) || !sid,
        plain: true,
      }),
    ],
  })

  return jsxs('div', {
    style: { display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 6, height: '100%', padding: '0 14px', fontSize: 13, boxSizing: 'border-box' },
    children: [topRow, statusRow],
  })
}

function Button({ label, onClick, disabled, emphasis, plain }) {
  return jsx('button', {
    type: 'button',
    disabled,
    onClick,
    style: {
      border: plain ? 'none' : '1px solid var(--ui-stroke-secondary)',
      background: emphasis ? 'var(--ui-text-primary)' : 'transparent',
      color: emphasis ? 'var(--ui-surface, var(--ui-bg, inherit))' : 'var(--ui-text-secondary)',
      borderRadius: 6,
      padding: plain ? '0 2px' : '2px 9px',
      fontSize: 12,
      cursor: disabled ? 'default' : 'pointer',
      opacity: disabled ? 0.6 : 1,
      whiteSpace: 'nowrap',
    },
    children: label,
  })
}

export default {
  id: ID,
  name: 'Token Optimizer Band',
  register(ctx) {
    rest = ctx.rest
    CTX = ctx
    const hidden = Boolean(ctx.storage.get('hidden', false))
    hiddenAtom.set(hidden)
    if (!hidden) {
      paneDispose = ctx.register(paneContribution())
    }
    ctx.register({
      id: 'toggle',
      area: 'statusBar.right',
      order: 126,
      render: () => jsx(BandToggle, {}),
    })
  },
}
