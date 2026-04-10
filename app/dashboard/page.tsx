'use client'
import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase'
import { useRouter } from 'next/navigation'
import { useDashboardCtx } from './layout'

// ── Types ─────────────────────────────────────────────────────────────────────
type Profile = {
  id: string
  full_name: string
  balance: number
  my_referral_code: string | null
  referred_by: string | null
}
type Season = {
  id: string
  number: number
  name: string
  start_date: string
  end_date: string
  entry_deadline: string | null
  duration_days: number
  projected_roi_min: number
  projected_roi_max: number
  pool_cap: number
  pool_filled_pct: number
  status: string
  final_roi: number | null
}
type Investment = {
  id: string
  season_id: string
  amount: number
  profit: number
  roi_pct: number | null
  status: string
  created_at: string
  seasons: Season
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function getGreeting() {
  const h = new Date().getHours()
  if (h >= 5  && h < 12) return 'Good morning,'
  if (h >= 12 && h < 18) return 'Good afternoon,'
  if (h >= 18 && h < 22) return 'Good evening,'
  return 'Good night,'
}

function fmt(n: number, decimals = 2) {
  return n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

function daysBetween(a: string, b: string) {
  return Math.ceil((new Date(b).getTime() - new Date(a).getTime()) / 86400000)
}

// ── Component ─────────────────────────────────────────────────────────────────
export default function DashboardPage() {
  const supabase  = createClient()
  const router    = useRouter()
  const chartRef  = useRef<HTMLCanvasElement>(null)
  const chartInst = useRef<any>(null)
  const { openDeposit, openWithdraw, balance } = useDashboardCtx()

  const [profile,        setProfile]        = useState<Profile | null>(null)
  const [activeSeason,   setActiveSeason]   = useState<Season | null>(null)
  const [userInvestment, setUserInvestment] = useState<Investment | null>(null) // active season investment
  const [investments,    setInvestments]    = useState<Investment[]>([])        // all user investments
  const [refCount,       setRefCount]       = useState(0)
  const [refEarned,      setRefEarned]      = useState(0)
  const [chartMode,      setChartMode]      = useState<'roi'|'usdt'>('roi')
  const [progWidth,      setProgWidth]      = useState('0%')
  const [loading,        setLoading]        = useState(true)
  const [toast,          setToast]          = useState({ show: false, msg: '' })

  const showToast = (msg: string) => {
    setToast({ show: true, msg })
    setTimeout(() => setToast({ show: false, msg: '' }), 3000)
  }

  // ── Load all data ────────────────────────────────────────────────────────────
  useEffect(() => {
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/auth/signin'); return }

      // Profile
      const { data: prof } = await supabase
        .from('profiles').select('id, full_name, balance, my_referral_code, referred_by')
        .eq('id', user.id).single()
      if (prof) setProfile(prof)

      // Active season
      const { data: seasons } = await supabase
        .from('seasons').select('*').eq('status', 'active').limit(1)
      const active = seasons?.[0] as Season | undefined
      if (active) setActiveSeason(active)

      // All user investments joined with season data
      const { data: invs } = await supabase
        .from('investments')
        .select('*, seasons(*)')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true })
      const investList = (invs || []) as Investment[]
      setInvestments(investList)

      // Find active season investment
      if (active) {
        const activeInv = investList.find(i => i.season_id === active.id) || null
        setUserInvestment(activeInv)
      }

      // Referral count
      const { count } = await supabase
        .from('profiles').select('id', { count: 'exact', head: true })
        .eq('referred_by', user.id)
      setRefCount(count || 0)

      // Referral earned
      const { data: earnings } = await supabase
        .from('referral_earnings').select('amount').eq('referrer_id', user.id)
      setRefEarned((earnings || []).reduce((s, e) => s + (e.amount || 0), 0))

      setLoading(false)
    }
    load()
  }, [])

  // ── Progress bar animation ───────────────────────────────────────────────────
  useEffect(() => {
    if (!activeSeason || !userInvestment) return
    const today     = new Date().toISOString().slice(0, 10)
    const elapsed   = Math.max(0, daysBetween(activeSeason.start_date, today))
    const pct       = Math.min(100, (elapsed / activeSeason.duration_days) * 100)
    setTimeout(() => setProgWidth(pct.toFixed(1) + '%'), 400)
  }, [activeSeason, userInvestment])

  // ── Build chart data from investments ────────────────────────────────────────
  const buildChartData = () => {
    const completed = investments.filter(i => i.status === 'completed' && i.roi_pct !== null)
    const active    = investments.find(i => i.status === 'active')

    const labels: string[] = []
    const roiData: number[] = []
    const usdtData: number[] = []

    completed.forEach(i => {
      labels.push(`S${i.seasons.number}`)
      roiData.push(Number(i.roi_pct))
      usdtData.push(Number(i.profit))
    })

    if (active && activeSeason) {
      const today   = new Date().toISOString().slice(0, 10)
      const elapsed = Math.max(1, daysBetween(activeSeason.start_date, today))
      const estRoi  = ((activeSeason.projected_roi_min + activeSeason.projected_roi_max) / 2) * (elapsed / activeSeason.duration_days)
      const estUsdt = active.amount * estRoi / 100
      labels.push(`S${activeSeason.number} est`)
      roiData.push(parseFloat(estRoi.toFixed(1)))
      usdtData.push(parseFloat(estUsdt.toFixed(2)))
    }

    return {
      roi:  { labels, data: roiData },
      usdt: { labels, data: usdtData },
    }
  }

  // ── Chart.js ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (loading) return
    if (typeof window === 'undefined') return

    const init = async () => {
      const { Chart } = await import('chart.js/auto')
      const ctx = chartRef.current; if (!ctx) return
      if (chartInst.current) { chartInst.current.destroy(); chartInst.current = null }

      const cd = buildChartData()
      const d  = cd[chartMode]

      const makeGrad = (c1: string, c2: string) => {
        const g = ctx.getContext('2d')!.createLinearGradient(0, 0, 0, 200)
        g.addColorStop(0, c1); g.addColorStop(1, c2); return g
      }

      chartInst.current = new Chart(ctx, {
        type: 'line',
        data: {
          labels: d.labels,
          datasets: [{
            data: d.data, fill: true, tension: .4,
            borderColor: chartMode === 'roi' ? '#4a6741' : '#b8935a',
            borderWidth: 2,
            pointBackgroundColor: chartMode === 'roi' ? '#4a6741' : '#b8935a',
            pointBorderColor: '#faf7f2', pointBorderWidth: 2,
            pointRadius: 5, pointHoverRadius: 7,
            backgroundColor: chartMode === 'roi'
              ? makeGrad('rgba(74,103,65,0.15)', 'rgba(74,103,65,0)')
              : makeGrad('rgba(184,147,90,0.14)', 'rgba(184,147,90,0)'),
          }],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: 'rgba(28,28,28,0.92)',
              borderColor: 'rgba(184,147,90,0.3)', borderWidth: 1,
              titleColor: '#d4aa72', bodyColor: '#f6f1e9',
              titleFont: { family: 'DM Sans', size: 11, weight: '500' },
              bodyFont: { family: 'DM Sans', size: 12 }, padding: 12,
              callbacks: { label: (ctx: any) => chartMode === 'roi' ? `  ROI: +${ctx.raw}%` : `  Profit: +$${ctx.raw.toLocaleString()}` },
            },
          },
          scales: {
            x: { grid: { color: 'rgba(184,147,90,0.06)' }, ticks: { color: '#9c9186', font: { family: 'DM Sans', size: 10 } } },
            y: { grid: { color: 'rgba(184,147,90,0.06)' }, ticks: { color: '#9c9186', font: { family: 'DM Sans', size: 10 }, callback: (v: any) => chartMode === 'roi' ? v + '%' : '$' + v } },
          },
          interaction: { intersect: false, mode: 'index' },
        },
      })
    }
    init()
  }, [loading, chartMode])

  // ── Derived values ────────────────────────────────────────────────────────────
  const firstName    = profile?.full_name.split(' ')[0] || '—'
  const totalInvested = investments.reduce((s, i) => s + Number(i.amount), 0)
  const totalProfit   = investments.reduce((s, i) => s + Number(i.profit), 0)
  const completedInvs = investments.filter(i => i.status === 'completed' && i.roi_pct !== null)
  const avgROI        = completedInvs.length
    ? completedInvs.reduce((s, i) => s + Number(i.roi_pct), 0) / completedInvs.length
    : 0

  // Active season day calculation
  const todayStr   = new Date().toISOString().slice(0, 10)
  const currentDay = activeSeason
    ? Math.max(1, Math.min(activeSeason.duration_days, daysBetween(activeSeason.start_date, todayStr) + 1))
    : 0

  // Days until entry closes
  const daysToClose = activeSeason?.entry_deadline
    ? Math.max(0, Math.ceil((new Date(activeSeason.entry_deadline).getTime() - Date.now()) / 86400000))
    : null

  // Best season stats
  const bestInv      = completedInvs.length
    ? completedInvs.reduce((best, i) => Number(i.roi_pct) > Number(best.roi_pct) ? i : best, completedInvs[0])
    : null

  // Referral code copy
  const copyRef = () => {
    const code = profile?.my_referral_code || ''
    if (!code) return
    navigator.clipboard?.writeText(code).catch(() => {})
    showToast('Referral code copied')
  }

  // Reveal animation on mount
  useEffect(() => {
    if (loading) return
    const obs = new IntersectionObserver(entries => {
      entries.forEach(e => { if (e.isIntersecting) { (e.target as HTMLElement).classList.add('show'); obs.unobserve(e.target) } })
    }, { threshold: .12 })
    document.querySelectorAll('.reveal').forEach(el => obs.observe(el))
    return () => obs.disconnect()
  }, [loading])

  // Keyboard escape closes modals (handled in layout already, but ESC for toast)
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setToast({ show: false, msg: '' }) }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  if (loading) {
    return (
      <div style={{ maxWidth: 900, margin: '0 auto', paddingTop: 60, textAlign: 'center' }}>
        <div style={{ display: 'inline-block', width: 28, height: 28, border: '2px solid var(--border)', borderTopColor: 'var(--gold)', borderRadius: '50%', animation: 'spin .7s linear infinite' }} />
        <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      </div>
    )
  }

  return (
    <>
      {/* Toast (page-level, e.g. for referral copy) */}
      {toast.show && (
        <div style={{ position: 'fixed', top: 18, left: '50%', transform: 'translateX(-50%)', background: 'var(--ink)', border: '1px solid rgba(184,147,90,0.3)', borderRadius: 4, padding: '11px 22px', zIndex: 3001, fontSize: '.78rem', letterSpacing: '.04em', color: 'var(--cream)', whiteSpace: 'nowrap', boxShadow: '0 4px 20px rgba(28,28,28,0.2)' }}>
          ✓&nbsp;&nbsp;{toast.msg}
        </div>
      )}

      <div style={{ maxWidth: 900, margin: '0 auto' }}>

        {/* ── PAGE HEADER ──────────────────────────────────────────────────────── */}
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, marginBottom: 28 }} className="reveal">
          <div>
            <span className="label">Overview</span>
            <h1 style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: 'clamp(1.6rem,4vw,2.2rem)', fontWeight: 400, color: 'var(--ink)', lineHeight: 1.15 }}>
              {getGreeting()}<br /><em style={{ fontStyle: 'italic', color: 'var(--gold)' }}>{firstName}</em>
            </h1>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {activeSeason ? (
              <div className="live-pill">
                <div className="live-dot" />
                Season {activeSeason.number} Live
              </div>
            ) : (
              <div style={{ fontSize: '.72rem', color: 'var(--txt3)', letterSpacing: '.08em', textTransform: 'uppercase' }}>No Active Season</div>
            )}
          </div>
        </div>

        {/* ── BALANCE HERO ─────────────────────────────────────────────────────── */}
        <div className="balance-hero reveal" style={{ marginBottom: 20, transitionDelay: '.06s' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, position: 'relative', zIndex: 1 }}>
            <div>
              <div className="balance-label" style={{ marginBottom: 8 }}>Total Portfolio · USDT</div>
              <div className="balance-num">${fmt(balance)}</div>
              <div className="balance-sub" style={{ marginTop: 8 }}>
                {totalProfit > 0 && <><span style={{ color: '#6a8c60' }}>↑ +${fmt(totalProfit)}</span>&nbsp;·&nbsp; all-time profit &nbsp;·&nbsp;</>}
                {avgROI > 0 && <span style={{ color: 'var(--gold-l)' }}>{completedInvs.length > 0 ? `+${fmt(avgROI)}% avg ROI` : ''}</span>}
                {totalProfit === 0 && avgROI === 0 && <span>No completed seasons yet</span>}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              {activeSeason && userInvestment ? (
                <>
                  <div className="balance-label" style={{ marginBottom: 6 }}>Season {activeSeason.number}</div>
                  <div style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: '1.9rem', fontWeight: 300, color: 'rgba(246,241,233,0.85)' }}>Day {currentDay}</div>
                  <div className="balance-sub">of {activeSeason.duration_days} days</div>
                </>
              ) : activeSeason && !userInvestment ? (
                <>
                  <div className="balance-label" style={{ marginBottom: 6 }}>Season {activeSeason.number}</div>
                  <div style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: '1.4rem', fontWeight: 300, color: 'rgba(246,241,233,0.6)' }}>Not Joined</div>
                  <div className="balance-sub">entry open</div>
                </>
              ) : (
                <>
                  <div className="balance-label" style={{ marginBottom: 6 }}>Season</div>
                  <div style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: '1.4rem', fontWeight: 300, color: 'rgba(246,241,233,0.6)' }}>—</div>
                  <div className="balance-sub">no active season</div>
                </>
              )}
            </div>
          </div>

          {/* Season progress — only if user joined active season */}
          {activeSeason && userInvestment && (
            <div style={{ marginTop: 24, position: 'relative', zIndex: 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.7rem', color: 'rgba(246,241,233,0.35)', letterSpacing: '.06em', textTransform: 'uppercase', marginBottom: 8 }}>
                <span>Season Progress</span>
                <span style={{ color: 'var(--gold-l)' }}>{progWidth}</span>
              </div>
              <div className="prog-track">
                <div className="prog-fill" style={{ width: progWidth }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.68rem', color: 'rgba(246,241,233,0.25)', marginTop: 6 }}>
                <span>Entry ${fmt(userInvestment.amount)}</span>
                <span>Target +{activeSeason.projected_roi_min}–{activeSeason.projected_roi_max}%</span>
              </div>
            </div>
          )}
        </div>

        {/* ── STAT CARDS ───────────────────────────────────────────────────────── */}
        <div className="grid-4 reveal" style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 10, marginBottom: 20, transitionDelay: '.1s' }}>

          {/* Invested */}
          <div className="card card-hover" style={{ padding: '18px 16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <div style={{ width: 26, height: 26, background: 'rgba(184,147,90,0.1)', borderRadius: 'var(--r)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="13" height="13" fill="none" stroke="var(--gold)" strokeWidth="1.8" viewBox="0 0 24 24"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 00-4 0v2"/></svg>
              </div>
              <span style={{ fontSize: '.67rem', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--txt2)' }}>Invested</span>
            </div>
            <div className="stat-num stat-gold">${totalInvested >= 1000 ? fmt(totalInvested / 1000, 1) + 'K' : fmt(totalInvested, 0)}</div>
            <div style={{ fontSize: '.7rem', color: 'var(--txt3)', marginTop: 5 }}>all seasons</div>
          </div>

          {/* Withdrawable */}
          <div className="card card-hover" style={{ padding: '18px 16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <div style={{ width: 26, height: 26, background: 'rgba(74,103,65,0.1)', borderRadius: 'var(--r)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="13" height="13" fill="none" stroke="var(--sage)" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg>
              </div>
              <span style={{ fontSize: '.67rem', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--txt2)' }}>Withdrawable</span>
            </div>
            <div className="stat-num stat-up">${balance >= 1000 ? fmt(balance / 1000, 1) + 'K' : fmt(balance, 0)}</div>
            <div style={{ fontSize: '.7rem', color: 'var(--txt3)', marginTop: 5 }}>available now</div>
          </div>

          {/* Total Profits */}
          <div className="card card-hover" style={{ padding: '18px 16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <div style={{ width: 26, height: 26, background: 'rgba(74,103,65,0.08)', borderRadius: 'var(--r)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="13" height="13" fill="none" stroke="var(--sage-l)" strokeWidth="1.8" viewBox="0 0 24 24"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>
              </div>
              <span style={{ fontSize: '.67rem', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--txt2)' }}>Total Profits</span>
            </div>
            <div className="stat-num stat-up">{totalProfit > 0 ? '+$' + fmt(totalProfit, 0) : '$0'}</div>
            <div style={{ fontSize: '.7rem', color: 'var(--txt3)', marginTop: 5 }}>all time</div>
          </div>

          {/* Avg ROI */}
          <div className="card card-hover" style={{ padding: '18px 16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              <div style={{ width: 26, height: 26, background: 'rgba(184,147,90,0.08)', borderRadius: 'var(--r)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="13" height="13" fill="none" stroke="var(--gold)" strokeWidth="1.8" viewBox="0 0 24 24"><line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/></svg>
              </div>
              <span style={{ fontSize: '.67rem', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--txt2)' }}>Avg ROI</span>
            </div>
            <div className="stat-num stat-gold">{avgROI > 0 ? '+' + fmt(avgROI, 1) + '%' : '—'}</div>
            <div style={{ fontSize: '.7rem', color: 'var(--txt3)', marginTop: 5 }}>{completedInvs.length} season{completedInvs.length !== 1 ? 's' : ''}</div>
          </div>
        </div>

        {/* ── ACTION BUTTONS ───────────────────────────────────────────────────── */}
        <div className="grid-2 reveal" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 20, transitionDelay: '.13s' }}>
          <button className="btn btn-dark" onClick={openDeposit}><span>+ Deposit</span></button>
          <button className="btn btn-outline" onClick={openWithdraw}>Withdraw →</button>
        </div>

        {/* ── CHART + SEASONS ──────────────────────────────────────────────────── */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 20 }} className="reveal" id="mid-grid">

          {/* Performance Chart */}
          <div className="card" style={{ padding: '22px 20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
              <div>
                <span className="label">Performance</span>
                <div className="section-title" style={{ fontSize: '1.1rem' }}>Profit Trend</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className={`chart-tab${chartMode === 'roi' ? ' active' : ''}`} onClick={() => setChartMode('roi')}>ROI%</button>
                <button className={`chart-tab${chartMode === 'usdt' ? ' active' : ''}`} onClick={() => setChartMode('usdt')}>USDT</button>
              </div>
            </div>
            <div className="chart-wrap">
              {investments.length === 0 ? (
                <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--txt3)', fontSize: '.8rem' }}>No investment history yet</div>
              ) : (
                <canvas ref={chartRef} id="profitChart" />
              )}
            </div>
            <div className="divider" style={{ margin: '16px 0 14px' }} />
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: '.67rem', textTransform: 'uppercase', letterSpacing: '.1em', color: 'var(--txt3)' }}>Best</div>
                <div style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: '1.1rem', fontWeight: 500, color: 'var(--sage)' }}>
                  {bestInv ? `S${bestInv.seasons.number} +${fmt(Number(bestInv.roi_pct), 1)}%` : '—'}
                </div>
              </div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: '.67rem', textTransform: 'uppercase', letterSpacing: '.1em', color: 'var(--txt3)' }}>Avg</div>
                <div style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: '1.1rem', fontWeight: 500, color: 'var(--gold)' }}>{avgROI > 0 ? '+' + fmt(avgROI, 1) + '%' : '—'}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '.67rem', textTransform: 'uppercase', letterSpacing: '.1em', color: 'var(--txt3)' }}>Seasons</div>
                <div style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: '1.1rem', fontWeight: 500, color: 'var(--ink)' }}>{investments.length}</div>
              </div>
            </div>
          </div>

          {/* Season History */}
          <div className="card" style={{ padding: '22px 20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
              <div>
                <span className="label">History</span>
                <div className="section-title" style={{ fontSize: '1.1rem' }}>Seasons</div>
              </div>
              <button
                onClick={() => router.push('/dashboard/seasons')}
                style={{ fontSize: '.68rem', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--gold)', background: 'none', border: 'none', cursor: 'pointer' }}
              >All →</button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {investments.length === 0 ? (
                <div style={{ padding: '20px 0', textAlign: 'center', color: 'var(--txt3)', fontSize: '.8rem' }}>
                  You haven&apos;t joined any seasons yet
                </div>
              ) : (
                investments.slice(-4).reverse().map((inv) => {
                  const s = inv.seasons
                  const isActiveInv = inv.status === 'active'
                  const badgeColors = isActiveInv
                    ? { bg: 'rgba(184,147,90,0.12)', border: 'rgba(184,147,90,0.35)', color: 'var(--gold)' }
                    : { bg: 'rgba(74,103,65,0.1)', border: 'rgba(74,103,65,0.2)', color: 'var(--sage)' }

                  return (
                    <div
                      key={inv.id}
                      className="season-row"
                      style={isActiveInv ? { borderColor: 'rgba(184,147,90,0.25)', background: 'rgba(184,147,90,0.04)' } : {}}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
                        <div
                          className="season-badge"
                          style={{ background: badgeColors.bg, border: `1px solid ${badgeColors.border}`, color: badgeColors.color, position: 'relative' }}
                        >
                          S{s.number}
                          {isActiveInv && <div className="live-dot" style={{ position: 'absolute', top: -3, right: -3, width: 6, height: 6 }} />}
                        </div>
                        <div>
                          <div style={{ fontSize: '.82rem', fontWeight: 500, color: 'var(--ink)' }}>{s.name}</div>
                          <div style={{ fontSize: '.68rem', color: 'var(--txt3)' }}>
                            {isActiveInv
                              ? `Day ${currentDay} / ${s.duration_days}`
                              : `${new Date(s.start_date).toLocaleDateString('en-US', { month: 'short', year: '2-digit' })}–${new Date(s.end_date).toLocaleDateString('en-US', { month: 'short', year: '2-digit' })}`
                            }
                          </div>
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: '1.1rem', fontWeight: 500, color: isActiveInv ? 'var(--gold-l)' : 'var(--sage)' }}>
                          {isActiveInv
                            ? `${s.projected_roi_min}–${s.projected_roi_max}%`
                            : `+${fmt(Number(inv.roi_pct), 1)}%`
                          }
                        </div>
                        <div className={`tag ${isActiveInv ? 'tag-live' : 'tag-sage'}`} style={{ marginTop: 3 }}>
                          {isActiveInv ? 'Active' : 'Done'}
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>

        {/* ── REFERRAL CARD ────────────────────────────────────────────────────── */}
        <div className="card reveal ref-card" style={{ padding: '24px 22px', marginBottom: 20, transitionDelay: '.18s' }}>
          <div className="ref-head-grid" style={{ display: 'grid', gridTemplateColumns: '1fr auto', alignItems: 'start', gap: 16, marginBottom: 20 }}>
            <div>
              <span className="label">Passive Income</span>
              <div className="section-title">Referral Programme</div>
              <div style={{ fontSize: '.82rem', color: 'var(--txt2)', marginTop: 6, lineHeight: 1.7, fontWeight: 300 }}>Earn 5% commission on every withdrawal made by your referred investors — automatically credited to your wallet.</div>
            </div>
            <div style={{ width: 44, height: 44, background: 'var(--ink)', borderRadius: 'var(--r)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <svg width="20" height="20" fill="none" stroke="var(--gold)" strokeWidth="1.6" viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>
            </div>
          </div>

          <div className="ref-copy-row" style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
            <div className="ref-code">{profile?.my_referral_code || '—'}</div>
            <button className="copy-btn" onClick={copyRef}>Copy</button>
          </div>

          <div className="ref-stats-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 2 }}>
            <div style={{ background: 'var(--parchment)', border: '1px solid var(--border)', padding: '14px 16px', borderRadius: 'var(--r)' }}>
              <div style={{ fontSize: '.67rem', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--txt3)', marginBottom: 6 }}>Referrals</div>
              <div style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: '1.6rem', fontWeight: 400, color: 'var(--ink)' }}>{refCount}</div>
            </div>
            <div style={{ background: 'var(--parchment)', border: '1px solid var(--border)', padding: '14px 16px', borderRadius: 'var(--r)' }}>
              <div style={{ fontSize: '.67rem', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--txt3)', marginBottom: 6 }}>Earned</div>
              <div style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: '1.6rem', fontWeight: 400, color: 'var(--sage)' }}>${fmt(refEarned)}</div>
            </div>
            <div style={{ background: 'var(--parchment)', border: '1px solid var(--border)', padding: '14px 16px', borderRadius: 'var(--r)' }}>
              <div style={{ fontSize: '.67rem', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--txt3)', marginBottom: 6 }}>Rate</div>
              <div style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: '1.6rem', fontWeight: 400, color: 'var(--gold)' }}>5%</div>
            </div>
          </div>
        </div>

        {/* ── ACTIVE SEASON NOTICE STRIP ───────────────────────────────────────── */}
        {activeSeason && (
          <div
            style={{ background: 'var(--ink)', borderRadius: 'var(--r-lg)', padding: '18px 22px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}
            className="reveal"
          >
            <div>
              <div style={{ fontSize: '.68rem', letterSpacing: '.16em', textTransform: 'uppercase', color: 'rgba(246,241,233,0.35)', marginBottom: 5 }}>
                Season {activeSeason.number} · {daysToClose !== null && daysToClose > 0 ? 'Entry Closing' : 'In Progress'}
              </div>
              <div style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: '1.15rem', fontWeight: 400, color: 'var(--cream)' }}>
                {daysToClose !== null && daysToClose > 0
                  ? `${daysToClose} day${daysToClose !== 1 ? 's' : ''} remain to join Season ${activeSeason.number}. Pool at ${activeSeason.pool_filled_pct}% capacity.`
                  : `Season ${activeSeason.number} is active — Day ${currentDay} of ${activeSeason.duration_days}. Pool at ${activeSeason.pool_filled_pct}% capacity.`
                }
              </div>
            </div>
            <button
              className="btn btn-dark"
              style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
              onClick={() => router.push('/dashboard/seasons')}
            >
              <span>Invest Now</span>
            </button>
          </div>
        )}
      </div>
    </>
  )
}