/**
 * Claude plan-usage chip for the Hermes desktop status bar.
 *
 * Reads the focused chat's account usage via the gateway RPC
 * `session.account_usage` (same data as `/usage`). The chip shows the
 * session and weekly USED percent. Clicking it opens a panel laid out like
 * Claude's "Plan usage limits": one row per limit with its reset time and a
 * progress bar. Hidden when the route does not report plan limits.
 */

import { haptic, host, Popover, PopoverContent, PopoverTrigger, useQuery, useValue } from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'hermes-claude-usage-statusbar' // must match the install folder name
const POLL_MS = 5 * 60 * 1000 // each poll spawns a short Claude Code probe; keep it slow
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// "(2026-12-08 03:00 -03)" -> "03:00 AM" and the weekday of that calendar date.
function resetParts(text) {
  const m = /\(\s*(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})/.exec(text)
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const hh = Number(m[4])
  const mm = m[5]
  const time = `${hh % 12 || 12}:${mm} ${hh < 12 ? 'AM' : 'PM'}`
  const weekday = WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]
  return { time, weekday }
}

// Lines look like "Current session: 37% remaining (63% used) • resets in 3h 27m (2026-12-02 18:00 -03)".
// Store USED percent (matches Claude's bars) and a reset label in Claude's wording.
function parseLimits(lines) {
  const out = {}
  for (const line of lines) {
    const text = String(line)
    const m = /(current session|current week)\D*?(\d+(?:\.\d+)?)\s*%\s*(remaining|used)/i.exec(text)
    if (!m) continue
    const value = Number(m[2])
    const used = Math.round(/used/i.test(m[3]) ? value : 100 - value)
    const isSession = /session/i.test(m[1])
    const rp = resetParts(text)
    let reset = null
    if (rp) reset = isSession ? `Resets at ${rp.time}` : `Resets ${rp.weekday} ${rp.time}`
    out[isSession ? 'session' : 'week'] = { used, reset }
  }
  return out
}

function LimitRow({ title, used, reset }) {
  const pct = Math.min(100, Math.max(0, used))
  return jsxs('div', {
    className: 'flex flex-col gap-1.5',
    children: [
      jsxs('div', {
        className: 'flex items-baseline justify-between gap-3',
        children: [
          jsx('span', { className: 'text-[0.8125rem] text-(--ui-text-primary)', children: title }),
          jsxs('span', {
            className: 'flex items-baseline gap-2 whitespace-nowrap text-[0.75rem] text-(--ui-text-tertiary)',
            children: [
              reset ? jsx('span', { children: reset }) : null,
              jsx('span', { className: 'font-medium text-(--ui-text-primary)', children: `${used}%` })
            ]
          })
        ]
      }),
      jsx('div', {
        className: 'h-1 w-full overflow-hidden rounded-full bg-(--ui-stroke-secondary)',
        children: jsx('div', {
          className: 'h-full rounded-full',
          style: { width: `${pct}%`, background: usageColor(pct) }
        })
      })
    ]
  })
}

// Color follows the used share: the accent below WARN_FROM, then a blend from
// yellow (at WARN_FROM) to red (at 100%).
const WARN_FROM = 70
const WARN_RGB = [245, 197, 66]
const CRIT_RGB = [229, 72, 77]

function usageColor(pct) {
  const used = Math.min(100, Math.max(0, pct))
  if (used < WARN_FROM) return 'var(--ui-accent)'
  const t = (used - WARN_FROM) / (100 - WARN_FROM)
  const [r, g, b] = WARN_RGB.map((v, i) => Math.round(v + (CRIT_RGB[i] - v) * t))
  return `rgb(${r}, ${g}, ${b})`
}

// A small ring that fills clockwise with the used share, like Claude's own usage indicator.
const RING_R = 6
const RING_C = 2 * Math.PI * RING_R

function UsageRing({ pct }) {
  const used = Math.min(100, Math.max(0, pct))
  return jsxs('svg', {
    width: 16,
    height: 16,
    viewBox: '0 0 16 16',
    'aria-hidden': 'true',
    children: [
      jsx('circle', {
        cx: 8, cy: 8, r: RING_R, fill: 'none', strokeWidth: 2.5,
        style: { stroke: 'var(--ui-stroke-secondary)' }
      }),
      // No fill arc at 0%: a round cap would otherwise draw a dot.
      used > 0
        ? jsx('circle', {
            cx: 8, cy: 8, r: RING_R, fill: 'none', strokeWidth: 2.5,
            strokeLinecap: 'round',
            strokeDasharray: `${(RING_C * used) / 100} ${RING_C}`,
            transform: 'rotate(-90 8 8)',
            style: { stroke: usageColor(used) }
          })
        : null
    ]
  })
}

function UsageChip() {
  const sid = useValue(host.state.focusedSessionId)

  const q = useQuery({
    queryKey: [ID, sid],
    enabled: Boolean(sid),
    queryFn: () => host.request('session.account_usage', { session_id: sid }),
    refetchInterval: POLL_MS,
    staleTime: 60 * 1000
  })

  const lines = q.data && Array.isArray(q.data.lines) ? q.data.lines : []
  const lim = parseLimits(lines)
  if (!lim.session && !lim.week) return null

  // The ring shows the limit closest to full (the higher used %).
  const ringPct = Math.max(lim.session ? lim.session.used : 0, lim.week ? lim.week.used : 0)
  const label = [
    lim.session ? `5-hour ${lim.session.used}% used` : null,
    lim.week ? `weekly ${lim.week.used}% used` : null
  ].filter(Boolean).join(' · ')

  const extra = lines.find(l => /extra usage/i.test(String(l))) || null
  const updated = q.dataUpdatedAt
    ? new Date(q.dataUpdatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : null

  const trigger = jsx(PopoverTrigger, {
    asChild: true,
    children: jsx('button', {
      type: 'button',
      className: 'flex h-full items-center px-1.5 hover:opacity-80',
      title: label,
      'aria-label': `Claude usage: ${label}`,
      onClick: () => haptic('tap'),
      children: jsx(UsageRing, { pct: ringPct })
    })
  })

  const panel = jsxs(PopoverContent, {
    align: 'end',
    side: 'top',
    className: 'w-[300px] p-4',
    children: [
      jsx('div', {
        className: 'mb-3 text-[0.8125rem] text-(--ui-text-tertiary)',
        children: 'Plan usage limits'
      }),
      jsxs('div', {
        className: 'flex flex-col gap-4',
        children: [
          lim.session ? jsx(LimitRow, { title: '5-hour limit', used: lim.session.used, reset: lim.session.reset }) : null,
          lim.week ? jsx(LimitRow, { title: 'Weekly · all models', used: lim.week.used, reset: lim.week.reset }) : null
        ]
      }),
      extra ? jsx('div', { className: 'mt-3 text-[0.75rem] text-(--ui-text-tertiary)', children: extra }) : null,
      updated ? jsx('div', { className: 'mt-3 text-[0.6875rem] text-(--ui-text-quaternary)', children: `Updated ${updated}` }) : null
    ]
  })

  return jsxs(Popover, {
    onOpenChange: open => {
      if (open) q.refetch()
    },
    children: [trigger, panel]
  })
}

export default {
  id: ID, // must match the folder name
  name: 'Hermes Claude Usage Statusbar',
  register(ctx) {
    ctx.register({
      id: 'chip',
      area: 'statusBar.right',
      order: 125,
      render: () => jsx(UsageChip, {})
    })
  }
}
