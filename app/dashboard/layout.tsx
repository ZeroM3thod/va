'use client'
import { useEffect, useRef, useState, createContext, useContext } from 'react'
import { createClient } from '@/lib/supabase'
import { useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'

// ── Shared context so pages can open the deposit/withdraw modals ────────────
type DashCtx = {
  openDeposit: () => void
  openWithdraw: () => void
  balance: number
  refreshBalance: () => void
}
export const DashboardContext = createContext<DashCtx>({
  openDeposit: () => {},
  openWithdraw: () => {},
  balance: 0,
  refreshBalance: () => {},
})
export const useDashboardCtx = () => useContext(DashboardContext)

// ── Types ────────────────────────────────────────────────────────────────────
type Profile = { full_name: string; balance: number }
type ActiveSeason = { number: number; name: string; projected_roi_min: number; projected_roi_max: number; pool_filled_pct: number; entry_deadline: string | null; duration_days: number }

// ── Helper: get user initials ─────────────────────────────────────────────────
function initials(name: string) {
  return name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = createClient()
  const router   = useRouter()
  const pathname = usePathname()
  const bgRef    = useRef<HTMLCanvasElement>(null)
  const cfRef    = useRef<HTMLCanvasElement>(null)

  const [profile,      setProfile]      = useState<Profile | null>(null)
  const [activeSeason, setActiveSeason] = useState<ActiveSeason | null>(null)
  const [balance,      setBalance]      = useState(0)
  const [sidebarOpen,  setSidebarOpen]  = useState(false)
  const [depositOpen,  setDepositOpen]  = useState(false)
  const [withdrawOpen, setWithdrawOpen] = useState(false)
  const [toast,        setToast]        = useState({ show: false, msg: '' })
  const [depAmt,       setDepAmt]       = useState('')
  const [depNet,       setDepNet]       = useState('TRC-20 (TRON)')
  const [wdAmt,        setWdAmt]        = useState('')
  const [wdAddr,       setWdAddr]       = useState('')
  const [wdNet,        setWdNet]        = useState('TRC-20 (TRON)')
  const [userId,       setUserId]       = useState<string | null>(null)

  // ── Fetch data ──────────────────────────────────────────────────────────────
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) { router.push('/auth/signin'); return }
      setUserId(user.id)
      supabase.from('profiles')
        .select('full_name, balance')
        .eq('id', user.id).single()
        .then(({ data }) => { if (data) { setProfile(data); setBalance(data.balance || 0) } })
      supabase.from('seasons')
        .select('number, name, projected_roi_min, projected_roi_max, pool_filled_pct, entry_deadline, duration_days')
        .eq('status', 'active').limit(1)
        .then(({ data }) => { if (data?.[0]) setActiveSeason(data[0]) })
    })
  }, [])

  const refreshBalance = () => {
    if (!userId) return
    supabase.from('profiles').select('balance').eq('id', userId).single()
      .then(({ data }) => { if (data) setBalance(data.balance || 0) })
  }

  // ── Canvas BG animation ──────────────────────────────────────────────────────
  useEffect(() => {
    const cvs = bgRef.current; if (!cvs) return
    const cx = cvs.getContext('2d')!
    let BW = 0, BH = 0, candles: any[] = [], waves: any[] = [], T = 0, aId = 0
    const setup = () => {
      BW = cvs.width = window.innerWidth; BH = cvs.height = window.innerHeight
      const n = Math.max(8, Math.floor(BW / 52))
      candles = Array.from({ length: n }, (_, i) => ({
        x: (i/n)*BW + Math.random()*30, y: BH*.28 + Math.random()*BH*.5,
        w: 10+Math.random()*7, h: 18+Math.random()*58, up: Math.random()>.42,
        spd: .18+Math.random()*.35, phase: Math.random()*Math.PI*2, wick: 7+Math.random()*18,
      }))
      waves = Array.from({ length: 4 }, (_, i) => ({
        pts: Array.from({ length: Math.ceil(BW/38)+2 }, (_, j) => ({ x: j*38, y: BH*(.18+i*.17)+Math.random()*55 })),
        spd: .12+i*.04, phase: i*1.1, amp: 16+i*7,
      }))
    }
    const draw = () => {
      cx.clearRect(0, 0, BW, BH); T += .011
      waves.forEach((w: any, i: number) => {
        cx.beginPath()
        w.pts.forEach((p: any, j: number) => {
          const y = p.y + Math.sin(T*w.spd + j*.28 + w.phase)*w.amp
          j === 0 ? cx.moveTo(p.x, y) : cx.lineTo(p.x, y)
        })
        cx.strokeStyle = i%2===0 ? 'rgba(74,103,65,0.9)' : 'rgba(184,147,90,0.7)'
        cx.lineWidth = .9; cx.stroke()
      })
      candles.forEach((c: any) => {
        const bob = Math.sin(T*c.spd + c.phase)*7, x = c.x, y = c.y+bob
        cx.strokeStyle = 'rgba(28,28,28,0.9)'; cx.lineWidth = .9
        cx.beginPath(); cx.moveTo(x+c.w/2, y-c.wick); cx.lineTo(x+c.w/2, y+c.h+c.wick); cx.stroke()
        cx.fillStyle = c.up ? 'rgba(74,103,65,0.85)' : 'rgba(184,147,90,0.8)'
        cx.fillRect(x, y, c.w, c.h)
        cx.strokeStyle = c.up ? 'rgba(74,103,65,1)' : 'rgba(184,147,90,1)'; cx.lineWidth = .6
        cx.strokeRect(x, y, c.w, c.h)
      })
      aId = requestAnimationFrame(draw)
    }
    window.addEventListener('resize', setup); setup(); draw()
    return () => { window.removeEventListener('resize', setup); cancelAnimationFrame(aId) }
  }, [])

  // ── Toast ────────────────────────────────────────────────────────────────────
  const showToast = (msg: string) => {
    setToast({ show: true, msg })
    setTimeout(() => setToast({ show: false, msg: '' }), 3200)
  }

  // ── Confetti ─────────────────────────────────────────────────────────────────
  const launchConfetti = () => {
    const cfc = cfRef.current; if (!cfc) return
    const cfx = cfc.getContext('2d')!
    cfc.width = window.innerWidth; cfc.height = window.innerHeight
    const cols = ['#1c1c1c','#f6f1e9','#b8935a','#d4aa72','#4a6741','#6a8c60','#ede7da']
    let cfp: any[] = Array.from({ length: 100 }, () => ({
      x: Math.random()*cfc.width, y: -10-Math.random()*150,
      r: 2+Math.random()*5, dx: (Math.random()-.5)*3.5, dy: 2+Math.random()*4.5,
      rot: Math.random()*Math.PI*2, drot: (Math.random()-.5)*.15,
      color: cols[Math.floor(Math.random()*cols.length)], life: 0, max: 110+Math.random()*45,
    }))
    const loop = () => {
      cfx.clearRect(0, 0, cfc.width, cfc.height)
      cfp.forEach((p: any) => {
        p.x+=p.dx; p.y+=p.dy; p.rot+=p.drot; p.life++
        cfx.save(); cfx.translate(p.x, p.y); cfx.rotate(p.rot)
        cfx.fillStyle = p.color; cfx.globalAlpha = Math.max(0, 1-p.life/p.max)
        cfx.fillRect(-p.r, -p.r, p.r*2, p.r*1.4); cfx.restore()
      })
      cfp = cfp.filter((p: any) => p.life < p.max && p.y < cfc.height+25)
      if (cfp.length) requestAnimationFrame(loop)
      else cfx.clearRect(0, 0, cfc.width, cfc.height)
    }
    loop()
  }

  // ── Transaction handlers ──────────────────────────────────────────────────────
  const processDeposit = async () => {
    const amt = parseFloat(depAmt) || 0
    if (amt < 100) { showToast('Minimum deposit is $100'); return }
    if (!userId) return
    const newBal = balance + amt
    const { error } = await supabase.from('profiles').update({ balance: newBal }).eq('id', userId)
    if (error) { showToast('Error processing deposit'); return }
    setBalance(newBal)
    setDepositOpen(false); setDepAmt('')
    showToast(`Deposit of $${amt.toLocaleString()} confirmed`); launchConfetti()
  }

  const processWithdraw = async () => {
    const amt = parseFloat(wdAmt) || 0
    if (amt <= 0 || amt > balance) { showToast('Invalid withdrawal amount'); return }
    if (!wdAddr.trim()) { showToast('Please enter a wallet address'); return }
    if (!userId) return
    const newBal = balance - amt
    const { error } = await supabase.from('profiles').update({ balance: newBal }).eq('id', userId)
    if (error) { showToast('Error processing withdrawal'); return }
    setBalance(newBal)
    setWithdrawOpen(false); setWdAmt(''); setWdAddr('')
    showToast(`Withdrawal of $${amt.toLocaleString()} processed`); launchConfetti()
  }

  // ── Sign out ──────────────────────────────────────────────────────────────────
  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.push('/auth/signin')
  }

  // ── Days until entry close ────────────────────────────────────────────────────
  const daysToEntryClose = activeSeason?.entry_deadline
    ? Math.max(0, Math.ceil((new Date(activeSeason.entry_deadline).getTime() - Date.now()) / 86400000))
    : null

  const isActive = (href: string) => pathname === href

  return (
    <>
      <style>{`
        :root{--ink:#1c1c1c;--cream:#f6f1e9;--parchment:#ede7da;--gold:#b8935a;--gold-l:#d4aa72;--sage:#4a6741;--sage-l:#6a8c60;--mist:#8e9b8a;--charcoal:#2e2e2e;--surface:#faf7f2;--border:rgba(184,147,90,0.18);--border-s:rgba(184,147,90,0.28);--txt2:#6b6459;--txt3:#9c9186;--r:4px;--r-lg:12px}
        *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
        html{-webkit-font-smoothing:antialiased;scroll-behavior:smooth;font-size:16px}
        body{font-family:'DM Sans',sans-serif;background:var(--cream);color:var(--ink);overflow-x:hidden;min-height:100vh}
        ::-webkit-scrollbar{width:4px}::-webkit-scrollbar-track{background:var(--parchment)}::-webkit-scrollbar-thumb{background:var(--gold);border-radius:10px}
        body::before{content:'';position:fixed;inset:0;background-image:url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.03'/%3E%3C/svg%3E");pointer-events:none;z-index:0;opacity:.45}
        #bg{position:fixed;inset:0;z-index:0;pointer-events:none;opacity:.055}
        #cf-canvas{position:fixed;inset:0;z-index:2000;pointer-events:none}
        .layout{display:flex;min-height:100vh;position:relative;z-index:1}
        .sidebar{width:220px;flex-shrink:0;background:rgba(246,241,233,0.92);backdrop-filter:blur(16px);border-right:1px solid var(--border);display:flex;flex-direction:column;padding:28px 0 24px;position:fixed;top:0;left:0;bottom:0;z-index:200;transition:transform .3s ease}
        .sidebar-logo{padding:0 22px 28px;border-bottom:1px solid var(--border)}
        .logo-mark{width:30px;height:30px;background:var(--ink);border-radius:var(--r);display:inline-flex;align-items:center;justify-content:center;position:relative;overflow:hidden;flex-shrink:0;vertical-align:middle}
        .logo-mark::after{content:'';position:absolute;bottom:6px;left:50%;transform:translateX(-50%);width:12px;height:1.5px;background:var(--gold);border-radius:2px;box-shadow:0 -4px 0 var(--gold-l),0 -9px 0 var(--cream)}
        .logo-text{font-family:'Cormorant Garamond',serif;font-size:1.3rem;font-weight:600;color:var(--ink);letter-spacing:.05em;vertical-align:middle;margin-left:9px}
        .logo-text span{color:var(--gold)}
        .sidebar-nav{flex:1;padding:20px 0;display:flex;flex-direction:column;gap:2px}
        .nav-item{display:flex;align-items:center;gap:11px;padding:11px 22px;cursor:pointer;font-size:.79rem;font-weight:400;letter-spacing:.04em;color:var(--txt2);transition:all .2s;position:relative;border:none;background:none;text-align:left;width:100%;font-family:'DM Sans',sans-serif;text-decoration:none}
        .nav-item::before{content:'';position:absolute;left:0;top:50%;transform:translateY(-50%);width:2px;height:0;background:var(--gold);border-radius:0 2px 2px 0;transition:height .25s}
        .nav-item:hover{color:var(--ink);background:rgba(184,147,90,0.06)}
        .nav-item.active{color:var(--ink);background:rgba(184,147,90,0.08)}
        .nav-item.active::before{height:20px}
        .nav-item svg{width:16px;height:16px;flex-shrink:0;opacity:.7}
        .nav-item.active svg,.nav-item:hover svg{opacity:1}
        .sidebar-footer{padding:20px 22px 0;border-top:1px solid var(--border)}
        .user-row{display:flex;align-items:center;gap:10px}
        .avatar{width:34px;height:34px;border-radius:50%;background:var(--parchment);border:1.5px solid var(--border-s);display:flex;align-items:center;justify-content:center;font-family:'Cormorant Garamond',serif;font-size:.95rem;font-weight:600;color:var(--gold);flex-shrink:0}
        .user-name{font-size:.8rem;font-weight:500;color:var(--ink)}
        .user-tag{font-size:.68rem;color:var(--txt3);letter-spacing:.04em}
        .sign-out-btn{margin-top:12px;width:100%;padding:8px 0;background:none;border:1px solid var(--border);border-radius:var(--r);font-size:.68rem;letter-spacing:.1em;text-transform:uppercase;color:var(--txt3);cursor:pointer;font-family:'DM Sans',sans-serif;transition:all .2s}
        .sign-out-btn:hover{border-color:rgba(155,58,58,.4);color:#c97070}
        .main{flex:1;margin-left:220px;padding:32px 28px 100px;max-width:100%}
        .topbar{display:none;align-items:center;justify-content:space-between;padding:14px 18px;background:rgba(246,241,233,0.92);backdrop-filter:blur(16px);border-bottom:1px solid var(--border);position:sticky;top:0;z-index:100}
        .hamburger{display:flex;flex-direction:column;gap:4.5px;cursor:pointer;padding:4px;background:none;border:none}
        .hamburger span{display:block;width:20px;height:1.5px;background:var(--ink);transition:all .3s}
        .card{background:rgba(250,247,242,0.8);backdrop-filter:blur(12px);border:1px solid var(--border);border-radius:var(--r-lg);position:relative;overflow:hidden}
        .card::before{content:'';position:absolute;inset:0;background:radial-gradient(circle at 90% 10%,rgba(184,147,90,0.04),transparent 60%);pointer-events:none}
        .card-hover{transition:all .3s}
        .card-hover:hover{border-color:var(--border-s);box-shadow:0 4px 24px rgba(184,147,90,0.08);transform:translateY(-1px)}
        .card.card-hover::after{content:'';position:absolute;left:0;top:0;bottom:0;width:2px;background:var(--gold);transform:scaleY(0);transform-origin:bottom;transition:transform .3s ease}
        .card.card-hover:hover::after{transform:scaleY(1)}
        .label{font-size:.68rem;letter-spacing:.18em;text-transform:uppercase;color:var(--gold);display:block;margin-bottom:6px}
        .section-title{font-family:'Cormorant Garamond',serif;font-size:clamp(1.3rem,3vw,1.7rem);font-weight:400;color:var(--ink);line-height:1.2}
        .balance-hero{background:var(--ink);border-radius:var(--r-lg);border:1px solid rgba(184,147,90,0.2);padding:32px 28px;position:relative;overflow:hidden;box-shadow:0 4px 40px rgba(28,28,28,0.12)}
        .balance-hero::before{content:'';position:absolute;width:320px;height:320px;border-radius:50%;background:radial-gradient(circle,rgba(184,147,90,0.08),transparent 70%);top:-120px;right:-80px;pointer-events:none}
        .balance-hero::after{content:'';position:absolute;width:200px;height:200px;border-radius:50%;background:radial-gradient(circle,rgba(74,103,65,0.06),transparent 70%);bottom:-60px;left:-40px;pointer-events:none}
        .balance-label{font-size:.68rem;letter-spacing:.18em;text-transform:uppercase;color:rgba(246,241,233,0.4)}
        .balance-num{font-family:'Cormorant Garamond',serif;font-weight:300;font-size:clamp(2.4rem,7vw,3.8rem);line-height:1;background:linear-gradient(135deg,#f6f1e9,#d4aa72,#f6f1e9);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;filter:drop-shadow(0 0 16px rgba(212,170,114,0.35))}
        .balance-sub{font-size:.8rem;color:rgba(246,241,233,0.45);font-weight:300}
        .live-pill{display:inline-flex;align-items:center;gap:7px;background:rgba(74,103,65,0.15);border:1px solid rgba(106,140,96,0.3);border-radius:100px;padding:4px 12px;font-size:.68rem;letter-spacing:.08em;text-transform:uppercase;color:#6a8c60}
        .live-dot{width:6px;height:6px;border-radius:50%;background:#6a8c60;animation:livePulse 1.8s ease-in-out infinite}
        @keyframes livePulse{0%,100%{opacity:1}50%{opacity:.35}}
        .prog-track{background:rgba(246,241,233,0.08);border-radius:100px;height:4px;overflow:hidden}
        .prog-fill{height:100%;border-radius:100px;background:linear-gradient(90deg,var(--gold),var(--gold-l));transition:width 1.6s ease}
        .stat-num{font-family:'Cormorant Garamond',serif;font-size:1.9rem;font-weight:400;color:var(--ink);line-height:1}
        .stat-up{color:var(--sage)}.stat-gold{color:var(--gold)}
        .tag{display:inline-block;padding:2px 9px;border-radius:100px;font-size:.65rem;letter-spacing:.06em}
        .tag-sage{background:rgba(74,103,65,0.1);border:1px solid rgba(74,103,65,0.22);color:var(--sage)}
        .tag-gold{background:rgba(184,147,90,0.1);border:1px solid rgba(184,147,90,0.22);color:var(--gold)}
        .tag-ink{background:rgba(28,28,28,0.07);border:1px solid rgba(28,28,28,0.12);color:var(--charcoal)}
        .tag-live{background:rgba(74,103,65,0.12);border:1px solid rgba(106,140,96,0.3);color:var(--sage)}
        .chart-wrap{position:relative;height:170px}
        @media(min-width:768px){.chart-wrap{height:210px}}
        .btn{padding:13px 24px;font-family:'DM Sans',sans-serif;font-size:.78rem;letter-spacing:.1em;text-transform:uppercase;border-radius:var(--r);cursor:pointer;transition:all .25s;display:inline-flex;align-items:center;justify-content:center;gap:8px;position:relative;overflow:hidden}
        .btn-dark{background:var(--ink);color:var(--cream);border:1px solid var(--ink)}
        .btn-dark::after{content:'';position:absolute;inset:0;background:var(--gold);transform:scaleX(0);transform-origin:left;transition:transform .3s ease;z-index:0}
        .btn-dark:hover{border-color:var(--gold);color:var(--cream)}.btn-dark:hover::after{transform:scaleX(1)}
        .btn-dark span{position:relative;z-index:1}.btn-dark:active{transform:scale(.97)}
        .btn-outline{background:transparent;color:var(--ink);border:1px solid rgba(28,28,28,0.22)}
        .btn-outline:hover{border-color:var(--gold);color:var(--gold)}.btn-outline:active{transform:scale(.97)}
        .modal-overlay{position:fixed;inset:0;z-index:1000;background:rgba(28,28,28,0.65);backdrop-filter:blur(8px);display:flex;align-items:flex-end;justify-content:center;opacity:0;pointer-events:none;transition:opacity .3s ease;padding:0}
        @media(min-width:600px){.modal-overlay{align-items:center;padding:20px}}
        .modal-overlay.open{opacity:1;pointer-events:all}
        .modal-sheet{background:var(--cream);border:1px solid var(--border);border-radius:16px 16px 0 0;width:100%;max-width:440px;padding:32px 24px 40px;transform:translateY(100%);transition:transform .35s cubic-bezier(.16,1,.3,1);position:relative}
        @media(min-width:600px){.modal-sheet{border-radius:12px;transform:translateY(20px) scale(.97)}}
        .modal-overlay.open .modal-sheet{transform:translateY(0)}
        @media(min-width:600px){.modal-overlay.open .modal-sheet{transform:none}}
        .modal-handle{width:36px;height:3px;background:var(--border-s);border-radius:100px;margin:0 auto 24px}
        .modal-input{width:100%;padding:12px 14px;background:var(--surface);border:1px solid var(--border);border-radius:var(--r);color:var(--ink);font-family:'DM Sans',sans-serif;font-size:.88rem;outline:none;transition:border-color .2s}
        .modal-input:focus{border-color:var(--gold)}.modal-input::placeholder{color:var(--txt3)}
        .modal-select{-webkit-appearance:none;appearance:none;cursor:pointer}
        .season-row{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;background:rgba(250,247,242,0.7);border:1px solid var(--border);border-radius:var(--r-lg);transition:all .25s;cursor:default}
        .season-row:hover{border-color:var(--border-s);background:var(--surface)}
        .season-badge{width:34px;height:34px;border-radius:var(--r);display:flex;align-items:center;justify-content:center;font-family:'Cormorant Garamond',serif;font-size:.85rem;font-weight:600;flex-shrink:0}
        .ref-code{background:var(--parchment);border:1px solid var(--border-s);border-radius:var(--r);padding:11px 16px;font-family:'DM Sans',sans-serif;font-size:.83rem;color:var(--gold);letter-spacing:.06em;font-weight:500;flex:1}
        .copy-btn{padding:11px 18px;background:var(--ink);color:var(--cream);border:1px solid var(--ink);border-radius:var(--r);font-size:.72rem;letter-spacing:.1em;text-transform:uppercase;cursor:pointer;font-family:'DM Sans',sans-serif;transition:background .2s;white-space:nowrap}
        .copy-btn:hover{background:var(--gold)}
        .bottom-nav{display:none;position:fixed;bottom:0;left:0;right:0;z-index:200;background:rgba(246,241,233,0.95);backdrop-filter:blur(20px);border-top:1px solid var(--border);padding:8px 0 max(8px,env(safe-area-inset-bottom))}
        .bottom-nav-inner{display:flex;justify-content:space-around}
        .bnav-item{display:flex;flex-direction:column;align-items:center;gap:3px;font-size:.58rem;letter-spacing:.08em;text-transform:uppercase;color:var(--txt3);cursor:pointer;padding:4px 10px;border:none;background:none;font-family:'DM Sans',sans-serif;transition:color .2s;-webkit-tap-highlight-color:transparent}
        .bnav-item.active{color:var(--gold)}.bnav-item svg{width:19px;height:19px}
        .bnav-center{width:44px;height:44px;background:var(--ink);border-radius:12px;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 16px rgba(28,28,28,0.2);margin-bottom:-4px}
        #toast{position:fixed;top:18px;left:50%;transform:translateX(-50%) translateY(-70px);background:var(--ink);border:1px solid rgba(184,147,90,0.3);border-radius:var(--r);padding:11px 22px;z-index:3000;font-size:.78rem;letter-spacing:.04em;color:var(--cream);transition:transform .4s cubic-bezier(.16,1,.3,1);white-space:nowrap;box-shadow:0 4px 20px rgba(28,28,28,0.2)}
        #toast.show{transform:translateX(-50%) translateY(0)}
        .sidebar-overlay{display:none;position:fixed;inset:0;background:rgba(28,28,28,0.5);z-index:199;backdrop-filter:blur(4px)}
        .sidebar-overlay.open{display:block}
        .reveal{opacity:0;transform:translateY(14px);transition:all .55s ease}.reveal.show{opacity:1;transform:none}
        .divider{width:100%;height:1px;background:var(--border);margin:0}
        .chart-tab{padding:5px 12px;font-size:.68rem;letter-spacing:.08em;text-transform:uppercase;background:transparent;border:1px solid var(--border);color:var(--txt2);border-radius:var(--r);cursor:pointer;font-family:'DM Sans',sans-serif;transition:all .2s}
        .chart-tab:hover,.chart-tab.active{background:var(--ink);border-color:var(--ink);color:var(--cream)}
        @media(max-width:900px){.layout{display:block}.sidebar{transform:translateX(-100%)}.sidebar.open{transform:translateX(0)}.main{margin-left:0!important;padding:20px 16px 96px;width:100%}.topbar{display:flex}.bottom-nav{display:block}.grid-4{grid-template-columns:1fr 1fr!important}}
        @media(max-width:700px){#mid-grid{grid-template-columns:1fr!important}}
        @media(max-width:500px){.grid-4{grid-template-columns:1fr 1fr!important}.grid-2{grid-template-columns:1fr!important}.balance-num{font-size:2.6rem!important}}
        @media(max-width:420px){.grid-4{grid-template-columns:1fr!important}.grid-2{grid-template-columns:1fr!important}.btn{width:100%}.ref-head-grid{grid-template-columns:1fr!important}.ref-copy-row{flex-direction:column}.ref-copy-row .copy-btn{width:100%}.ref-stats-grid{grid-template-columns:1fr!important}#toast{max-width:calc(100vw - 24px);text-align:center;white-space:normal}}
        @media(max-width:520px){.section-title{font-size:1.05rem}.balance-hero{padding:22px 18px}.balance-sub{line-height:1.5}.chart-tab{padding:6px 10px}.modal-sheet{padding:26px 18px 34px}}
        @media(min-width:901px){.topbar{display:none}}
      `}</style>

      <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,300;0,400;0,500;0,600;1,300;1,400;1,500&family=DM+Sans:wght@300;400;500&display=swap" rel="stylesheet" />

      <canvas id="bg" ref={bgRef} />
      <canvas id="cf-canvas" ref={cfRef} />
      <div id="toast" className={toast.show ? 'show' : ''}>✓&nbsp;&nbsp;{toast.msg}</div>
      <div
        className={`sidebar-overlay${sidebarOpen ? ' open' : ''}`}
        onClick={() => setSidebarOpen(false)}
      />

      <DashboardContext.Provider value={{ openDeposit: () => setDepositOpen(true), openWithdraw: () => setWithdrawOpen(true), balance, refreshBalance }}>
        <div className="layout">

          {/* ─── SIDEBAR ─── */}
          <aside className={`sidebar${sidebarOpen ? ' open' : ''}`} id="sidebar">
            <div className="sidebar-logo">
              <Link href="/" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center' }}>
                <div className="logo-mark" />
                <span className="logo-text" style={{ marginLeft: 9 }}>Vault<span>X</span></span>
              </Link>
            </div>

            <nav className="sidebar-nav">
              <Link href="/dashboard" className={`nav-item${isActive('/dashboard') ? ' active' : ''}`} onClick={() => setSidebarOpen(false)}>
                <svg fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
                Dashboard
              </Link>
              <Link href="/dashboard/seasons" className={`nav-item${isActive('/dashboard/seasons') ? ' active' : ''}`} onClick={() => setSidebarOpen(false)}>
                <svg fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 24 24"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
                Seasons
              </Link>
              <button className="nav-item" onClick={() => { setDepositOpen(true); setSidebarOpen(false) }}>
                <svg fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
                Deposit
              </button>
              <button className="nav-item" onClick={() => { setWithdrawOpen(true); setSidebarOpen(false) }}>
                <svg fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
                Withdraw
              </button>
              <Link href="/dashboard/referral" className={`nav-item${isActive('/dashboard/referral') ? ' active' : ''}`} onClick={() => setSidebarOpen(false)}>
                <svg fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>
                Referral
              </Link>
              <Link href="/dashboard/support" className={`nav-item${isActive('/dashboard/support') ? ' active' : ''}`} onClick={() => setSidebarOpen(false)}>
                <svg fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                Support
              </Link>
            </nav>

            <div className="sidebar-footer">
              <div className="user-row">
                <div className="avatar">{profile ? initials(profile.full_name) : '…'}</div>
                <div>
                  <div className="user-name">{profile ? profile.full_name.split(' ')[0] + ' ' + (profile.full_name.split(' ')[1]?.[0] || '') + '.' : '—'}</div>
                  <div className="user-tag">{activeSeason ? `Season ${activeSeason.number} Investor` : 'Investor'}</div>
                </div>
              </div>
              <button className="sign-out-btn" onClick={handleSignOut}>Sign Out</button>
            </div>
          </aside>

          {/* ─── TOPBAR (mobile) ─── */}
          <div className="topbar">
            <button className="hamburger" onClick={() => setSidebarOpen(true)}>
              <span /><span /><span />
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <div className="logo-mark" style={{ width: 26, height: 26 }} />
              <span className="logo-text" style={{ fontSize: '1.15rem' }}>Vault<span>X</span></span>
            </div>
            <div className="avatar" style={{ width: 32, height: 32, fontSize: '.8rem' }}>
              {profile ? initials(profile.full_name) : '…'}
            </div>
          </div>

          {/* ─── MAIN ─── */}
          <main className="main">{children}</main>
        </div>

        {/* ─── BOTTOM NAV (mobile) ─── */}
        <nav className="bottom-nav">
          <div className="bottom-nav-inner">
            <Link href="/dashboard" className={`bnav-item${isActive('/dashboard') ? ' active' : ''}`}>
              <svg fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
              Home
            </Link>
            <Link href="/dashboard/seasons" className={`bnav-item${isActive('/dashboard/seasons') ? ' active' : ''}`}>
              <svg fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 24 24"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
              Seasons
            </Link>
            <button className="bnav-item" onClick={() => setDepositOpen(true)} style={{ flexDirection: 'column', alignItems: 'center' }}>
              <div className="bnav-center">
                <svg width="20" height="20" fill="none" stroke="var(--cream)" strokeWidth="2.2" viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              </div>
              <span style={{ marginTop: 2 }}>Add</span>
            </button>
            <Link href="/dashboard/referral" className={`bnav-item${isActive('/dashboard/referral') ? ' active' : ''}`}>
              <svg fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/></svg>
              Refer
            </Link>
            <Link href="/dashboard/support" className={`bnav-item${isActive('/dashboard/support') ? ' active' : ''}`}>
              <svg fill="none" stroke="currentColor" strokeWidth="1.6" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
              Profile
            </Link>
          </div>
        </nav>

        {/* ─── DEPOSIT MODAL ─── */}
        {depositOpen && (
          <div className="modal-overlay open" onClick={(e) => { if (e.currentTarget === e.target) setDepositOpen(false) }}>
            <div className="modal-sheet">
              <div className="modal-handle" />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 22 }}>
                <div>
                  <span className="label">Add Funds</span>
                  <div style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: '1.5rem', fontWeight: 400, color: 'var(--ink)' }}>Deposit USDT</div>
                </div>
                <button onClick={() => setDepositOpen(false)} style={{ width: 30, height: 30, background: 'var(--parchment)', border: '1px solid var(--border)', borderRadius: 'var(--r)', cursor: 'pointer', color: 'var(--txt2)', fontSize: '1rem', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all .2s' }}>✕</button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 7, marginBottom: 16 }}>
                {[100, 500, 1000, 5000].map(v => (
                  <button key={v} onClick={() => setDepAmt(String(v))} style={{ padding: '9px 0', background: depAmt === String(v) ? 'var(--ink)' : 'var(--parchment)', border: '1px solid var(--border)', borderRadius: 'var(--r)', fontSize: '.78rem', color: depAmt === String(v) ? 'var(--cream)' : 'var(--gold)', cursor: 'pointer', fontFamily: "'DM Sans',sans-serif", transition: 'all .2s' }}>
                    ${v >= 1000 ? v/1000+'K' : v}
                  </button>
                ))}
              </div>
              <div style={{ marginBottom: 13 }}>
                <label style={{ fontSize: '.68rem', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--txt2)', display: 'block', marginBottom: 6 }}>Amount (USDT)</label>
                <input value={depAmt} onChange={e => setDepAmt(e.target.value)} type="number" className="modal-input" placeholder="Minimum $100" />
              </div>
              <div style={{ marginBottom: 13 }}>
                <label style={{ fontSize: '.68rem', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--txt2)', display: 'block', marginBottom: 6 }}>Network</label>
                <select value={depNet} onChange={e => setDepNet(e.target.value)} className="modal-input modal-select">
                  <option>TRC-20 (TRON)</option>
                  <option>ERC-20 (Ethereum)</option>
                  <option>BEP-20 (BSC)</option>
                </select>
              </div>
              {activeSeason && (
                <div style={{ background: 'rgba(74,103,65,0.06)', border: '1px solid rgba(74,103,65,0.18)', borderRadius: 'var(--r)', padding: '12px 14px', marginBottom: 20 }}>
                  <div style={{ fontSize: '.75rem', color: 'var(--sage)', lineHeight: 1.6 }}>Funds are locked for Season {activeSeason.number} ({activeSeason.duration_days} days). Projected return: {activeSeason.projected_roi_min}–{activeSeason.projected_roi_max}% ROI</div>
                </div>
              )}
              <button className="btn btn-dark" style={{ width: '100%', padding: 14 }} onClick={processDeposit}><span>Confirm Deposit</span></button>
            </div>
          </div>
        )}

        {/* ─── WITHDRAW MODAL ─── */}
        {withdrawOpen && (
          <div className="modal-overlay open" onClick={(e) => { if (e.currentTarget === e.target) setWithdrawOpen(false) }}>
            <div className="modal-sheet">
              <div className="modal-handle" />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 22 }}>
                <div>
                  <span className="label">Cash Out</span>
                  <div style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: '1.5rem', fontWeight: 400, color: 'var(--ink)' }}>Withdraw USDT</div>
                </div>
                <button onClick={() => setWithdrawOpen(false)} style={{ width: 30, height: 30, background: 'var(--parchment)', border: '1px solid var(--border)', borderRadius: 'var(--r)', cursor: 'pointer', color: 'var(--txt2)', fontSize: '1rem', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all .2s' }}>✕</button>
              </div>
              <div style={{ background: 'var(--parchment)', border: '1px solid var(--border)', borderRadius: 'var(--r)', padding: '14px 16px', marginBottom: 16 }}>
                <div style={{ fontSize: '.68rem', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--txt3)', marginBottom: 4 }}>Available</div>
                <div style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: '2rem', fontWeight: 400, color: 'var(--sage)' }}>${balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
              </div>
              <div style={{ marginBottom: 13 }}>
                <label style={{ fontSize: '.68rem', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--txt2)', display: 'block', marginBottom: 6 }}>Amount</label>
                <input value={wdAmt} onChange={e => setWdAmt(e.target.value)} type="number" className="modal-input" placeholder={`Max $${balance.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`} />
              </div>
              <div style={{ marginBottom: 13 }}>
                <label style={{ fontSize: '.68rem', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--txt2)', display: 'block', marginBottom: 6 }}>Wallet Address</label>
                <input value={wdAddr} onChange={e => setWdAddr(e.target.value)} type="text" className="modal-input" placeholder="TRX / ETH address" />
              </div>
              <div style={{ marginBottom: 13 }}>
                <label style={{ fontSize: '.68rem', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--txt2)', display: 'block', marginBottom: 6 }}>Network</label>
                <select value={wdNet} onChange={e => setWdNet(e.target.value)} className="modal-input modal-select">
                  <option>TRC-20 (TRON)</option>
                  <option>ERC-20 (Ethereum)</option>
                </select>
              </div>
              <div style={{ background: 'rgba(184,147,90,0.06)', border: '1px solid rgba(184,147,90,0.18)', borderRadius: 'var(--r)', padding: '12px 14px', marginBottom: 20 }}>
                <div style={{ fontSize: '.75rem', color: 'var(--gold)', lineHeight: 1.6 }}>Your referrer automatically receives 5% commission on this withdrawal.</div>
              </div>
              <button className="btn btn-dark" style={{ width: '100%', padding: 14 }} onClick={processWithdraw}><span>Confirm Withdrawal</span></button>
            </div>
          </div>
        )}
      </DashboardContext.Provider>
    </>
  )
}