import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getStaffSession } from '@/lib/dashboard-staff-session'
import { createClient } from '@/utils/supabase/server'
import { montserrat } from '@/lib/local-montserrat'
import './finance.css'
import SalesNavigation from './SalesNavigation'
import SalesSidebarDropdown from './SalesSidebarDropdown'
import PurchaseSidebarDropdown from './PurchaseSidebarDropdown'
import PurchaseWorkspace from './PurchaseWorkspace'
import SettlementWorkspace from './SettlementWorkspace'
import ReconciliationWorkspace from './ReconciliationWorkspace'
import ExpenseWorkspace from './ExpenseWorkspace'
import PartyLedgerWorkspace from './PartyLedgerWorkspace'
import LedgerWorkspace from './LedgerWorkspace'
import VoucherWorkspace from './VoucherWorkspace'
import ChartOfAccounts, { type FinanceAccount } from './ChartOfAccounts'

export const dynamic = 'force-dynamic'

const groups = [
  {
    title: 'WORKSPACE',
    items: [
      { id: 'overview', name: 'Overview', icon: '01' },
      { id: 'sales', name: 'Sales', icon: '02' },
      { id: 'purchases', name: 'Purchases', icon: '03' },
      { id: 'receivables', name: 'Receivables', icon: '04' },
      { id: 'payables', name: 'Payables', icon: '05' },
      { id: 'bank', name: 'Bank & Cash', icon: '06' },
    ],
  },
  {
    title: 'ACCOUNTING',
    items: [
      { id: 'vouchers', name: 'Vouchers', icon: '07' },
      { id: 'ledger', name: 'General Ledger', icon: '08' },
      { id: 'parties', name: 'Party Management', icon: '09' },
      { id: 'wallets', name: 'Customer Wallets', icon: '10' },
      { id: 'agencies', name: 'Agency Accounts', icon: '11' },
      { id: 'expenses', name: 'Expenses', icon: '12' },
    ],
  },
  {
    title: 'CONTROL & REPORTING',
    items: [
      { id: 'chart', name: 'Chart of Accounts', icon: '13' },
      { id: 'reconciliation', name: 'Reconciliation', icon: '14' },
      { id: 'reports', name: 'Financial Reports', icon: '15' },
      { id: 'audit', name: 'Audit Logs', icon: '16' },
    ],
  },
]

const metrics = [
  { name: 'Total Sales', note: 'Sales revenue', symbol: '↗' },
  { name: 'Total Purchases', note: 'Procurement costs', symbol: '↙' },
  { name: 'Receivables', note: 'Outstanding collections', symbol: '↓' },
  { name: 'Payables', note: 'Outstanding settlements', symbol: '↑' },
]

async function logout() {
  'use server'

  const supabase = await createClient()
  const { error } = await supabase.auth.signOut({ scope: 'local' })

  if (error) {
    throw new Error('Unable to sign out. Please try again.')
  }

  redirect('/admin-login')
}

function FinanceSidebar({
  selected,
  name,
  role,
}: {
  selected: string
  name: string
  role: string
}) {
  return (
    <aside className="fin-sidebar">
      <div className="fin-brand">
        <div className="fin-logo">
          <img src="/logo.png" alt="AIMA CONCERNS" />
        </div>
        <strong>AIMA CONCERNS</strong>
        <small>FINANCE ERP</small>
      </div>

      <nav className="fin-nav">
        {groups.map(group => (
          <div className="fin-group" key={group.title}>
            <div className="fin-group-title">{group.title}</div>

            {group.items.map(item => (
              item.id === 'sales' ? (
    <SalesSidebarDropdown
      key={item.id}
      
    />
  ) : (item.id === 'purchases' ? (
    <PurchaseSidebarDropdown key={item.id} />
  ) : 
    <Link
                key={item.id}
                href={item.id === 'overview'
                  ? '/accounts'
                  : `/accounts?section=${item.id}`}
                className={`fin-nav-link ${
                  selected === item.id ? 'active' : ''
                }`}
                aria-current={selected === item.id ? 'page' : undefined}
              >
                <span className="fin-nav-number">{item.icon}</span>
                {item.name}
              </Link>
  )
            ))}
          </div>
        ))}
      </nav>

      <div className="fin-sidebar-bottom">
        <div className="fin-profile">
          <div className="fin-avatar">
            {name.charAt(0).toUpperCase()}
          </div>
          <div>
            <strong>{name}</strong>
            <small>{role}</small>
          </div>
        </div>

        {role === 'Super Admin' && (
          <Link className="fin-back" href="/admin">
            Return to Super Admin
          </Link>
        )}

        <form action={logout}>
          <button className="fin-logout" type="submit">
            Sign out
          </button>
        </form>
      </div>
    </aside>
  )
}

export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{
      agencyView?: string; walletView?: string; section?: string; salesView?: string; purchaseView?: string; voucherView?: string
      q?: string
      party?: string
      ledgerType?: string
      account?: string
      from?: string
      to?: string
      offset?: string
    }>
}) {
  const { supabase, user, staff } = await getStaffSession()

  if (!user || !staff) redirect('/admin-login')

  if (!['Super Admin', 'Accounts Officer'].includes(staff.role)) {
    redirect('/admin-login')
  }

  const { data: allowed, error } =
    await supabase.rpc('can_access_accounts')

  if (error || allowed !== true) redirect('/admin-login')

  const params = await searchParams
  const modules = groups.flatMap(group => group.items)

  const current = modules.find(
    item => item.id === params.section
  ) || modules[0]

  let chartAccounts: FinanceAccount[] = []
  let chartError = false

  if (current.id === 'chart') {
    const { data, error, count } = await supabase
      .from('finance_chart_of_accounts')
      .select(
        'code,name,category,parent_code,normal_side,is_postable,is_active',
        { count: 'exact' }
      )
      .order('code', { ascending: true })

    if (error || !data || !data.length || count !== data.length) {
      chartError = true
    } else {
      chartAccounts = data as FinanceAccount[]
    }
  }

  const name = staff.full_name || 'Accounts Department'

  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date())

  return (
    <div className={`fin-shell ${montserrat.className}`}>
      <FinanceSidebar
        selected={current.id}
        name={name}
        role={staff.role}
      />

      <main className="fin-main">

        <header className="fin-topbar">
          <div>
            Finance <span>/</span> {current.name}
          </div>
          <div className="fin-date">{date}</div>
        </header>

        <div className="fin-content">

          {current.id === 'overview' ? (
            <>
              <div className="fin-heading">
                <div>
                  <span className="fin-eyebrow">FINANCE WORKSPACE</span>
                  <h1>Financial Overview</h1>
                  <p>Welcome, {name}. Manage your business finances.</p>
                </div>
                <span className="fin-currency">PKR · Base currency</span>
              </div>

              <div className="fin-metrics">
                {metrics.map(metric => (
                  <div className="fin-card fin-metric" key={metric.name}>
                    <div className="fin-metric-top">
                      <span>{metric.name}</span>
                      <span className="fin-symbol">{metric.symbol}</span>
                    </div>
                    <strong>PKR —</strong>
                    <small>{metric.note}</small>
                    <div className="fin-metric-status">Not connected</div>
                  </div>
                ))}
              </div>

              <div className="fin-shortcuts">
                <Link href="/accounts?section=sales" className="fin-shortcut">
                  <div>
                    <small>REVENUE MANAGEMENT</small>
                    <h2>Sales</h2>
                    <p>Invoices, collections and service sales</p>
                  </div>
                  <span>→</span>
                </Link>

                <Link href="/accounts?section=purchases" className="fin-shortcut">
                  <div>
                    <small>PROCUREMENT MANAGEMENT</small>
                    <h2>Purchases</h2>
                    <p>Supplier invoices, inventory and costs</p>
                  </div>
                  <span>→</span>
                </Link>
              </div>

              <div className="fin-panels">
                <section className="fin-card">
                  <div className="fin-card-heading">
                    <h2>Cash Flow Overview</h2>
                    <p>Cash inflows and outflows</p>
                  </div>

                  <div className="fin-chart">
                    <div className="fin-chart-message">
                      Financial data not connected
                    </div>
                  </div>
                </section>

                <section className="fin-card">
                  <div className="fin-card-heading">
                    <h2>Financial Position</h2>
                    <p>Current account balances</p>
                  </div>

                  {['Cash in Hand', 'Bank Balance',
                    'Customer Receivables', 'Supplier Payables',
                    'Net Financial Position'].map(label => (
                    <div className="fin-balance" key={label}>
                      <span>{label}</span>
                      <strong>—</strong>
                    </div>
                  ))}
                </section>
              </div>

              <section className="fin-card fin-transactions">
                <div className="fin-card-heading">
                  <h2>Recent Transactions</h2>
                  <p>Latest financial activity across all services</p>
                </div>

                <div className="fin-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Reference</th>
                        <th>Party</th>
                        <th>Type</th>
                        <th>Debit</th>
                        <th>Credit</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td colSpan={7} className="fin-empty">
                          Awaiting financial ledger integration
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          ) : (
            <>
              <div className="fin-heading">
                <div>
                  <span className="fin-eyebrow">FINANCE WORKSPACE</span>
                  <h1>{current.name}</h1>
                  <p>AIMA CONCERNS · Accounts & Finance</p>
                </div>
                <Link className="fin-currency" href="/accounts">
                  Back to Overview
                </Link>
              </div>

              {current.id === 'agencies' ? <AgencyRegister17O filters={params}/> : current.id === 'wallets' ? <WalletRegister17N filters={params}/> : current.id === 'vouchers' ? (
                <VoucherWorkspace />
              ) : current.id === 'ledger' ? (
                <LedgerWorkspace filters={params} />
              ) : ['receivables','payables','parties'].includes(current.id) ? (
                <PartyLedgerWorkspace filters={params} />
              ) : current.id === 'expenses' ? (
                <ExpenseWorkspace />
              ) : current.id === 'reconciliation' ? (
                <ReconciliationWorkspace />
              ) : current.id === 'bank' ? (
        <SettlementWorkspace view={params.voucherView} />
      ) : current.id === 'purchases' ? (
        <PurchaseWorkspace view={params.purchaseView} />
      ) : current.id === 'sales' ? (
                <SalesNavigation view={params.salesView} />
              ) : current.id === 'chart' ? (
                chartError ? (
                  <section className="fin-card fin-module-empty">
                    <h2>Unable to load accounts</h2>
                    <p>Please contact your administrator.</p>
                  </section>
                ) : (
                  <ChartOfAccounts accounts={chartAccounts} />
                )
              ) : (
              <section className="fin-card fin-module-empty">
                <div className="fin-module-icon">{current.icon}</div>
                <h2>{current.name}</h2>
                <p>
                  This module is awaiting integration with the
                  accounting database.
                </p>
                <span>Under development</span>
              </section>
              )}
            </>
          )}

          <footer className="fin-footer">
            AIMA CONCERNS · Travel & Tours · Est. 1999
          </footer>

        </div>
      </main>
    </div>
  )
}

async function WalletRegister17N({filters}: {filters:{q?:string;offset?:string;walletView?:string}}) {
  const view = filters.walletView === 'history' || filters.walletView === 'pending' ? filters.walletView : 'balances'
  const q = String(filters.q || '').trim().slice(0,100)
  const offset = Math.min(2000000000,Math.max(0,Math.floor(Number(filters.offset)||0)))
  const db = await createClient()
  const {data,error} = await db.rpc('finance_wallet_register_17n',{p_query:q,p_offset:offset,p_view:view})
  const url = (v:string,n=0) => '/accounts?' + new URLSearchParams({section:'wallets',walletView:v,q,offset:String(n)})
  const cell = {padding:'14px 10px',borderBottom:'1px solid #e5edeb',textAlign:'left' as const}
  const link = {padding:'10px 14px',borderRadius:8,textDecoration:'none',fontWeight:600}
  return <section className="fin-card" style={{padding:22,color:'#103c42',fontSize:14}}>
    <nav style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      {[['balances','Balances'],['history','Transactions & receipts'],['pending','Pending top-ups']].map(([id,title])=>
        <Link key={id} href={url(id)} style={{...link,background:view===id?'#103c42':'#eef6f4',color:view===id?'white':'#236861'}}>{title}</Link>)}
    </nav>
    <form action="/accounts" method="get" style={{display:'flex',gap:8,margin:'22px 0',flexWrap:'wrap'}}>
      <input type="hidden" name="section" value="wallets"/><input type="hidden" name="walletView" value={view}/>
      <input key={q} name="q" defaultValue={q} maxLength={100} placeholder="Customer name, code or reference" aria-label="Search wallets" style={{flex:1,minWidth:150,padding:12,border:'1px solid #ccdcd9',borderRadius:8}}/>
      <button style={{...link,background:'#267b72',color:'white',border:0}}>Search</button>
      <Link style={link} href={'/accounts?section=wallets&walletView='+view}>Clear</Link>
    </form>
    {error || !Array.isArray(data?.rows) ? <p role="alert">Wallet data unavailable. Check finance access and the register migration.</p> :
    <><p>{data.total} results · Read only · Pakistan time</p>
    <div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse',fontSize:13}}>
      <thead><tr>{['Customer',view==='balances'?'Updated':'Date',view==='pending'?'Method':'Type',view==='balances'?'Balance (PKR)':'Amount (PKR)',...(view==='history'?['Wallet receipt','Receiving account']:[]),...(view!=='balances'?['Reference']:[])].map(h=><th key={h} style={cell}>{h}</th>)}</tr></thead>
      <tbody>{data.rows.map((r:Record<string,string|null>,i:number)=><tr key={i}>
        <td style={cell}><strong>{r.customer||'Unnamed customer'}</strong><br/>{r.code}</td>
        <td style={cell}>{r.date?new Date(r.date).toLocaleString('en-GB',{timeZone:'Asia/Karachi'}):'—'}</td>
        <td style={cell}>{r.kind}</td><td style={{...cell,textAlign:'right',fontVariantNumeric:'tabular-nums'}}>{r.amount?.replace(/\B(?=(\d{3})+(?!\d))/g,',')}</td>
        {view==='history'&&<><td style={{...cell,overflowWrap:'anywhere'}}>{r.receipt||'—'}</td><td style={cell}>{r.account||'—'}</td></>}
        {view!=='balances'&&<td style={cell}>{r.reference||'—'}</td>}
      </tr>)}</tbody></table></div>
      {!data.rows.length && <p>No matching records.</p>}
      {offset>0&&<Link style={link} href={url(view,Math.max(0,offset-25))}>Previous</Link>}
      {offset+25<data.total&&<Link style={link} href={url(view,offset+25)}>Next</Link>}
    </>}
  </section>
}

async function AgencyRegister17O({filters}: {filters:{q?:string;offset?:string;agencyView?:string}}) {
  const view = filters.agencyView === 'history' || filters.agencyView === 'audit' ? filters.agencyView : 'balances'
  const q = String(filters.q || '').trim().slice(0,100)
  const offset = Math.min(2000000000,Math.max(0,Math.floor(Number(filters.offset)||0)))
  const db = await createClient()
  const {data,error} = await db.rpc('finance_agency_register_17o',{p_query:q,p_offset:offset,p_view:view})
  const url = (v:string,n=0) => '/accounts?' + new URLSearchParams({section:'agencies',agencyView:v,q,offset:String(n)})
  const cell = {padding:'14px 10px',borderBottom:'1px solid #e5edeb',textAlign:'left' as const}
  const link = {padding:'10px 14px',borderRadius:8,textDecoration:'none',fontWeight:600}
  return <section className="fin-card" style={{padding:22,color:'#103c42',fontSize:14}}>
    <nav style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      {[['balances','Balances'],['history','Agency ledger'],['audit','Limit & freeze changes']].map(([id,title])=>
        <Link key={id} href={url(id)} style={{...link,background:view===id?'#103c42':'#eef6f4',color:view===id?'white':'#236861'}}>{title}</Link>)}
    </nav>
    <form action="/accounts" method="get" style={{display:'flex',gap:8,margin:'22px 0',flexWrap:'wrap'}}>
      <input type="hidden" name="section" value="agencies"/><input type="hidden" name="agencyView" value={view}/>
      <input key={q} name="q" defaultValue={q} maxLength={100} placeholder="Agency name, number or reference" aria-label="Search agencies" style={{flex:1,minWidth:150,padding:12,border:'1px solid #ccdcd9',borderRadius:8}}/>
      <button style={{...link,background:'#267b72',color:'white',border:0}}>Search</button>
      <Link style={link} href={'/accounts?section=agencies&agencyView='+view}>Clear</Link>
    </form>
    {error || !Array.isArray(data?.rows) ? <p role="alert">Agency data unavailable. Check finance access and the register migration.</p> :
    <><p>{data.total} results · Read only · Pakistan time</p>
    <div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse',fontSize:13}}>
      <thead><tr>{['Agency',...(view==='balances'?['Status','Currency','Balance','Credit limit','Account']:['Date','Currency',...(view==='history'?['Type','Amount','Balance after','Reference']:['Old limit','New limit','Previously frozen','Now frozen','Reason'])])].map(h=><th key={h} style={cell}>{h}</th>)}</tr></thead>
      <tbody>{data.rows.map((r:{number:string|null;name:string;date:string|null;currency:string|null;cells:(string|null)[]},i:number)=><tr key={i}>
        <td style={cell}><strong>{r.name}</strong><br/>{r.number}</td>
        {view!=='balances'&&<><td style={cell}>{r.date?new Date(r.date).toLocaleString('en-GB',{timeZone:'Asia/Karachi'}):'—'}</td><td style={cell}>{r.currency||'—'}</td></>}
        {r.cells.map((v,j)=><td key={j} style={{...cell,fontVariantNumeric:'tabular-nums'}}>{v===null?'—':(view==='balances'?[2,3]:view==='history'?[1,2]:[0,1]).includes(j)?v.replace(/\B(?=(\d{3})+(?!\d))/g,','):view==='audit'&&(j===2||j===3)?(v==='true'?'Yes':'No'):v}</td>)}
      </tr>)}</tbody></table></div>
      {!data.rows.length && <p>No matching records.</p>}
      {offset>0&&<Link style={link} href={url(view,Math.max(0,offset-25))}>Previous</Link>}
      {offset+25<data.total&&<Link style={link} href={url(view,offset+25)}>Next</Link>}
    </>}
  </section>
}
