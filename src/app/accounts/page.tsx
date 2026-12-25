import PrintFinancialReport from './PrintFinancialReport'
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
      receiptResult?: string; agencyNo?: string; createParty?: string; customerCode?: string; partyCode?: string; linkError?: string; auditKind?: string; report?: string; agencyView?: string; walletView?: string; section?: string; salesView?: string; purchaseView?: string; voucherView?: string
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

              <Overview17R/>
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

              {current.id === 'audit' ? <AuditRegister17Q filters={params}/> : current.id === 'reports' ? <FinancialReports17P filters={params}/> : current.id === 'agencies' ? <AgencyRegister17O filters={params}/> : current.id === 'wallets' ? <WalletRegister17N filters={params}/> : current.id === 'vouchers' ? (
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

async function WalletRegister17N({filters}: {filters:{customerCode?:string;partyCode?:string;linkError?:string;q?:string;offset?:string;walletView?:string}}) {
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
    {view==='balances'&&<PartyLink17S filters={filters}/>}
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

async function AgencyRegister17O({filters}: {filters:{receiptResult?:string;agencyNo?:string;createParty?:string;partyCode?:string;linkError?:string;q?:string;offset?:string;agencyView?:string}}) {
  const view = filters.agencyView==='deposits'?'deposits':filters.agencyView === 'history' || filters.agencyView === 'audit' ? filters.agencyView : 'balances'
  const q = String(filters.q || '').trim().slice(0,100)
  const offset = Math.min(2000000000,Math.max(0,Math.floor(Number(filters.offset)||0)))
  const db = await createClient()
  const {data,error} = view==='deposits'?{data:null,error:null}:await db.rpc('finance_agency_register_17o',{p_query:q,p_offset:offset,p_view:view})
  const url = (v:string,n=0) => '/accounts?' + new URLSearchParams({section:'agencies',agencyView:v,q,offset:String(n)})
  const cell = {padding:'14px 10px',borderBottom:'1px solid #e5edeb',textAlign:'left' as const}
  const link = {padding:'10px 14px',borderRadius:8,textDecoration:'none',fontWeight:600}
  return <section className="fin-card" style={{padding:22,color:'#103c42',fontSize:14}}>
    <nav style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      {[['balances','Balances'],['deposits','Deposit receipts'],['history','Agency ledger'],['audit','Limit & freeze changes']].map(([id,title])=>
        <Link key={id} href={url(id)} style={{...link,background:view===id?'#103c42':'#eef6f4',color:view===id?'white':'#236861'}}>{title}</Link>)}
    </nav>
    {view==='deposits'?<AgencyDeposits17V2 q={q} offset={offset} result={filters.receiptResult}/>:<>
    {view==='balances'&&<AgencyLink17V filters={filters}/>}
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
    </>}
  </section>
}

type FinanceRow17P = {code:number;name:string;category:string;opening:string;debits:string;credits:string;closing_debit:string;closing_credit:string}
function reports17P(rows:FinanceRow17P[]) {
 const zero=BigInt(0)
 const cents=(s:string)=>{
   if(typeof s!=='string'||!/^[-]?\d+(\.\d{1,2}0*)?$/.test(s)) throw Error('Invalid amount')
   const [u,f='']=s.replace('-','').split('.')
   return BigInt(u+(f+'00').slice(0,2))*(s.startsWith('-')?BigInt(-1):BigInt(1))
 }
 const categories=['Assets','Liabilities','Equity','Revenue','Cost of Sales','Operating Expenses','Other Income & Expenses']
 const codes=new Set<number>()
 const accounts=rows.map(r=>{
   const group=categories.indexOf(r.category)
   const [opening,d,c,dr,cr]=[r.opening,r.debits,r.credits,r.closing_debit,r.closing_credit].map(cents)
   if(group<0||!Number.isInteger(r.code)||codes.has(r.code)||[d,c,dr,cr].some(x=>x<zero)||(dr>zero&&cr>zero)||opening+d-c!==dr-cr) throw Error('Invalid ledger row')
   codes.add(r.code)
   return {code:r.code,label:r.code+' · '+r.name,group,opening,d,c,dr,cr,net:dr-cr,change:d-c}
 })
 const sum=(xs:bigint[])=>xs.reduce((a,b)=>a+b,zero)
 const totals=(['opening','d','c','dr','cr'] as const).map(k=>sum(accounts.map(a=>a[k])))
 if(!rows.length||totals[0]!==zero||totals[1]!==totals[2]||totals[3]!==totals[4]) throw Error('Unbalanced ledger')
 const sections=categories.map((name,i)=>{
   const sign=[0,4,5].includes(i)?BigInt(1):BigInt(-1)
   const lines=accounts.filter(a=>a.group===i).map(a=>({code:a.code,label:a.label,value:sign*(i<3?a.net:a.change)}))
   return {name,lines,total:sum(lines.map(a=>a.value))}
 })
 const [assets,liabilities,equity,revenue,cost,expenses,other]=sections.map(s=>s.total)
 const gross=revenue-cost,operating=gross-expenses,profit=operating+other
 const earnings=-sum(accounts.filter(a=>a.group>=3).map(a=>a.net))
 if(assets!==liabilities+equity+earnings) throw Error('Balance sheet mismatch')
 return {accounts,totals,sections,gross,operating,profit,earnings,assets,liabilities,equity}
}

const reportGroups18: [string,number[]][][]=[
 [
  ['Cash and bank balances',[1100,1110]],
  ['Trade receivables',[1200,1210]],
  ['Other receivables',[1600]],
  ['Ticket inventory',[1300]],
  ['Advances and prepayments',[1400,1410]],
  ['Fixed assets, net',[1500,1510]]
 ],
 [
  ['Trade payables',[2100,2110]],
  ['Customer advances and wallets',[2200,2210]],
  ['Travel partner deposits',[2220]],
  ['Refund obligations',[2300]],
  ['Accrued expenses',[2400]],
  ['Taxes payable',[2500]]
 ],
 [
  ['Capital less drawings',[3100,3300]],
  ['Retained earnings',[3200]]
 ],
 [
  ['Air ticket sales',[4100]],
  ['Package sales',[4200,4210,4220]],
  ['Visa and hotel revenue',[4300,4400]],
  ['Commissions and other travel services',[4500,4600]],
  ['Returns and discounts',[4900]]
 ],
 [
  ['Air ticket costs',[5100]],
  ['Package costs',[5200,5210,5220]],
  ['Visa and hotel procurement',[5300,5400]],
  ['Transport and ground services',[5500]],
  ['Seat and inventory losses',[5600]]
 ],
 [
  ['Payroll',[6100]],
  ['Premises and utilities',[6200,6300]],
  ['Marketing',[6400]],
  ['Bank charges',[6500]],
  ['Office and communications',[6600,6700]],
  ['Depreciation',[6800]],
  ['Miscellaneous expenses',[6900]]
 ],
 [
  ['Foreign exchange, net',[7100,7200]],
  ['Other income',[7300]],
  ['Other expenses',[7400]]
 ]
]
function reportBreakdown18(section:ReturnType<typeof reports17P>['sections'][number],index:number){
 const remaining=new Map(section.lines.map(l=>[l.code,l] as const))
 const groups=reportGroups18[index].map(([title,codes])=>{
   const lines=section.lines.filter(l=>codes.includes(l.code)&&remaining.delete(l.code))
   return {title,lines}
 })
 if(remaining.size)groups.push({title:'Additional accounts · '+section.name,lines:Array.from(remaining.values())})
 const result=groups.filter(g=>g.lines.length).map(g=>({...g,total:g.lines.reduce((n,l)=>n+l.value,BigInt(0))}))
 if(result.reduce((n,g)=>n+g.total,BigInt(0))!==section.total)throw Error('Report subtotal mismatch')
 return result
}

async function FinancialReports17P({filters}:{filters:{from?:string;to?:string;report?:string}}) {
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Karachi'}).format(new Date())
 const from=String(filters.from||today.slice(0,8)+'01'),to=String(filters.to||today)
 const chosen=(filters as {breakdown?:string}).breakdown
 const layout=chosen==='summary'||chosen==='activity'?chosen:'detail'
 const view=filters.report==='profit'||filters.report==='sheet'?filters.report:'trial'
 const valid=(s:string)=>/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s
 const render=async()=>{
   if(!valid(from)||!valid(to)||(view!=='sheet'&&from>to)) return <p role="alert">Choose a valid start and end date.</p>
   const db=await createClient()
   const {data,error}=await db.rpc('finance_get_ledger',{p_account:1100,p_from:view==='sheet'?to:from,p_to:to,p_offset:0})
   if(error||!Array.isArray(data?.trial_balance)) return <p role="alert">Could not load the ledger. Check finance access and dates.</p>
   let f:ReturnType<typeof reports17P>
   try{
     if(data.totals?.balanced!==true) throw Error()
     f=reports17P(data.trial_balance)
   }catch{return <p role="alert">Report withheld. Check ledger totals, categories and account balances.</p>}
   const money=(v:bigint)=>{
     const digits=(v<BigInt(0)?-v:v).toString().padStart(3,'0')
     const n=digits.slice(0,-2).replace(/\B(?=(\d{3})+(?!\d))/g,',')+'.'+digits.slice(-2)
     return v<BigInt(0)?'('+n+')':n
   }
   const line=(label:string,values:bigint[],strong=false)=><tr key={label} className={strong?'sum':''}><th scope="row">{label}</th>{values.map((x,i)=><td key={i}>{money(x)}</td>)}</tr>
   const group=(i:number)=>{
     const g=f.sections[i]
     const bands=reportBreakdown18(g,i)
     return [
       <tbody key={'heading-'+i}><tr><th colSpan={2} className="group">{g.name}</th></tr></tbody>,
       ...bands.map(band=>{
         const lines=band.lines.filter(l=>layout!=='activity'||l.value!==BigInt(0))
         if(!lines.length)return null
         return <tbody key={band.title} className="r18">
           <tr className="r18sub"><th scope="row">{band.title}</th><td>{money(band.total)}</td></tr>
           {layout!=='summary'&&lines.map(l=>line(l.label,[l.value]))}
         </tbody>
       }),
       <tbody key={'total-'+i}>{line(i===3?'Net revenue':'Total '+g.name,[g.total],true)}</tbody>
     ]
   }
   return <>
    <PrintFinancialReport landscape={view==='trial'} />
    <h2>{view==='sheet'?'Balance Sheet':view==='trial'?'Trial Balance':'Profit & Loss'}</h2>
    <p>{view==='sheet'?'As at '+to:from+' to '+to} · PKR · Posted journals only</p>
    {view!=='trial'&&<p>{layout==='summary'?'Category totals':layout==='activity'?'Non-zero accounts':'All accounts'} · {layout!=='summary'&&'Indented accounts are included in the bold subtotals.'}</p>}
    <div style={{overflowX:'auto'}}><table>
    {view==='trial'?<>
     <thead><tr>{['Account','Opening (Dr + / Cr −)','Period debit','Period credit','Closing debit','Closing credit'].map(h=><th key={h}>{h}</th>)}</tr></thead>
     <tbody>{f.accounts.map(a=>line(a.label,[a.opening,a.d,a.c,a.dr,a.cr]))}</tbody>
     <tfoot>{line('Total',f.totals,true)}</tfoot>
    </>:view==='profit'?<>
      {group(3)}{group(4)}<tbody>{line('Gross profit',[f.gross],true)}</tbody>
      {group(5)}<tbody>{line('Operating profit',[f.operating],true)}</tbody>
      {group(6)}<tfoot>{line('Net profit / (loss)',[f.profit],true)}</tfoot>
    </>:<>
      {group(0)}{group(1)}{group(2)}
      <tbody>{line('Cumulative earnings outside equity accounts',[f.earnings])}
      {line('Equity including earnings',[f.equity+f.earnings],true)}</tbody>
      <tfoot>{line('Liabilities and equity',[f.liabilities+f.equity+f.earnings],true)}</tfoot>
    </>}
    </table></div>
    <p>Amounts in parentheses are negative. Unposted bookings and wallet activity are excluded.</p>
   </>
 }
 return <section className="fin-card aima17p">
 <style>{`
 .aima17p .r18sub{background:#e3efee;color:#174b50;break-after:avoid}
 .aima17p .r18sub>*{font-weight:700!important;border-top:1px solid #cbdedb}
 .aima17p .r18 tr:not(.r18sub) th{padding-left:32px!important;color:#486069}
 .aima17p .r18 tr:not(.r18sub)>*{font-size:0.94em;padding-block:8px}
 .aima17p .sum>*{font-weight:700!important}
 .aima17p{padding:24px;color:#103c42;font-size:14px}.aima17p form,.aima17p label{display:flex;gap:8px;flex-wrap:wrap;align-items:end}.aima17p label{flex-direction:column;align-items:start}.aima17p form{margin-bottom:26px;gap:14px}.aima17p :is(input,select,button){border:1px solid #cfdfdc;padding:10px;border-radius:8px;background:white;color:#103c42;font:inherit}.aima17p button{background:#14645e;color:white;cursor:pointer}.aima17p table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}.aima17p :is(th,td){padding:12px;text-align:right;border-bottom:1px solid #e3ecea;white-space:nowrap}.aima17p th:first-child{text-align:left;font-weight:500}.aima17p .group,.aima17p thead,.aima17p tfoot tr.sum{background:#103c42;color:white}.aima17p .sum{background:#edf6f3;font-weight:700}.aima17p p{margin:12px 0;color:#526d71}
 `}</style>
 <form action="/accounts" method="get" key={view+from+to+layout}>
 <input type="hidden" name="section" value="reports"/>
 <label>Report<select name="report" defaultValue={view}><option value="trial">Trial Balance</option><option value="profit">Profit &amp; Loss</option><option value="sheet">Balance Sheet</option></select></label>
 <label>Balance Sheet / P&amp;L detail<select name="breakdown" defaultValue={layout}>
 <option value="detail">All accounts</option>
 <option value="activity">Non-zero accounts</option>
 <option value="summary">Category totals only</option>
 </select></label>
 <label>From (period reports)<input type="date" name="from" defaultValue={from} required/></label>
 <label>To / as at<input type="date" name="to" defaultValue={to} required/></label>
 <button type="submit">View report</button>
 </form>
 {await render()}
 </section>
}

async function AuditRegister17Q({filters}:{filters:{auditKind?:string;q?:string;from?:string;to?:string;offset?:string}}) {
 const kinds=['All','Journal','Reversal','Period','Party','Agency','Agency ledger','Top-up']
 const kind=kinds.find(k=>k===filters.auditKind)||'All'
 const q=String(filters.q||'').trim().slice(0,100)
 const from=String(filters.from||''),to=String(filters.to||'')
 const offset=Math.min(1000000,Math.max(0,Math.floor(Number(filters.offset)||0)))
 const url=(n:number)=>'/accounts?'+new URLSearchParams({section:'audit',auditKind:kind,q,from,to,offset:String(n)})
 const db=await createClient()
 const {data,error}=await db.rpc('finance_audit_register_17q',{p_kind:kind,p_query:q,p_from:from||null,p_to:to||null,p_offset:offset})
 type EventRow={dt:string|null;staff_name:string;actor:string|null;kind:string;event_id:string;ref:string|null;action:string;detail:string|null}
 return <section className="fin-card audit17q">
 <style>{`
 .audit17q{padding:24px;color:#103c42;font-size:14px}.audit17q form{display:flex;flex-wrap:wrap;align-items:end;gap:12px;margin-bottom:22px}.audit17q label{display:grid;gap:6px;font-size:12px;font-weight:600}.audit17q :is(input,select,button){font:inherit;border:1px solid #ccdcd9;border-radius:8px;padding:10px;background:white;color:#103c42}.audit17q button{background:#14645e;color:white;cursor:pointer}.audit17q a{padding:10px;color:#14645e;font-weight:600}.audit17q table{width:100%;border-collapse:collapse;min-width:770px}.audit17q :is(th,td){text-align:left;vertical-align:top;padding:14px 10px;border-bottom:1px solid #e1eae7;overflow-wrap:anywhere;max-width:320px}.audit17q th{background:#eef6f4}.audit17q small{display:block;color:#526d71;margin-top:5px}.audit17q p{margin:16px 0}.audit17q summary{cursor:pointer}
 `}</style>
 <form action="/accounts" method="get" key={url(0)}>
 <input type="hidden" name="section" value="audit"/>
 <label>Activity<select name="auditKind" defaultValue={kind}>{kinds.map(k=><option key={k}>{k}</option>)}</select></label>
 <label>Search<input name="q" maxLength={100} defaultValue={q} placeholder="Staff, action or reference"/></label>
 <label>From<input type="date" name="from" defaultValue={from}/></label>
 <label>To<input type="date" name="to" defaultValue={to}/></label>
 <button type="submit">Apply filters</button><Link href="/accounts?section=audit">Clear</Link>
 </form>
 {from&&to&&from>to?<p role="alert">Start date must be on or before the end date.</p>:error||!Array.isArray(data?.rows)?<p role="alert">Audit records could not be loaded. Check finance access and database setup.</p>:<>
 <p>{data.total} recorded events · Pakistan time · Read only</p>
 <div style={{overflowX:'auto'}}><table><thead><tr>{['Date and time','Staff','Activity','Reference','Details'].map(h=><th key={h}>{h}</th>)}</tr></thead>
 <tbody>{data.rows.map((r:EventRow)=><tr key={r.kind+r.event_id}>
 <td>{r.dt?new Date(r.dt).toLocaleString('en-GB',{timeZone:'Asia/Karachi'}):'Unrecorded'}</td>
 <td>{r.staff_name}{r.actor&&r.actor!==r.staff_name&&<details><summary>Staff ID</summary><small>{r.actor}</small></details>}</td>
 <td><strong>{r.action}</strong><small>{r.kind}</small></td>
 <td>{r.ref||'—'}<details><summary>Record ID</summary><small>{r.event_id}</small></details></td>
 <td>{r.detail||'—'}</td></tr>)}</tbody></table></div>
 {!data.rows.length&&<p>No matching activity.</p>}
 {offset>0&&<Link href={url(Math.max(0,offset-30))}>Previous</Link>}
 {offset+30<data.total&&<Link href={url(offset+30)}>Next</Link>}
 <small>Names reflect current profiles. A top-up review and its journal posting are separate events.</small>
 </>}
 </section>
}

async function Overview17R(){
 const db=await createClient()
 const {data:d,error}=await db.rpc('finance_overview_17r')
 if(error||d?.valid!==true||!Array.isArray(d.months)||d.months.length!==6) return <section className="fin-card" role="alert" style={{padding:24}}>Overview unavailable. Check the ledger, finance access and dashboard database function.</section>
 const money=(value:string)=>{
   const [whole,f='']=String(value).split('.')
   return whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+'.'+f.padEnd(2,'0')
 }
 type Month={m:string;incoming:string;outgoing:string;revenue:string;costs:string}
 const series:Month[]=d.months
 const chart=(title:string,a:'incoming'|'revenue',b:'outgoing'|'costs',one:string,two:string)=>{
   const peak=Math.max(1,...series.flatMap(x=>[Math.abs(Number(x[a])),Math.abs(Number(x[b]))]))
   const negative=series.some(x=>Number(x[a])<0||Number(x[b])<0)
   return <section className="fin-card"><h2>{title}</h2>
    <div className="row17"><span>Month</span><strong style={{color:'#17675f'}}>{one}</strong><strong style={{color:'#925909'}}>{two}</strong></div>
    {series.map(x=><div className="row17" key={x.m}>
     <span>{new Date(x.m+'T00:00:00Z').toLocaleDateString('en-GB',{month:'short',year:'2-digit',timeZone:'UTC'})}</span>
     {([a,b] as const).map((k,i)=>{
       const v=Number(x[k]),width=Math.abs(v)/peak*(negative?50:100)
       return <div key={k}>{money(x[k])}<div style={{background:'#eef3f2',height:6,marginTop:5,position:'relative'}}>
        {negative&&<span style={{position:'absolute',left:'50%',height:6,borderLeft:'1px solid #536863'}}/>}
        <div style={{position:'absolute',left:(negative?50-(v<0?width:0):0)+'%',width:width+'%',height:6,background:i?'#c68a31':'#21776d'}}/>
       </div></div>
     })}
    </div>)}
    <small>{a==='incoming'?'Net cash and bank movement per journal. Transfers and opening balances excluded.':'Costs include cost of sales and operating expenses.'}</small>
   </section>
 }
 return <div className="ov17">
 <style>{`
 .ov17{display:grid;gap:18px;min-width:0;color:#103c42;font-size:14px;font-variant-numeric:tabular-nums}
 .ov17 .fin-card{padding:22px;min-width:0;overflow-wrap:anywhere}
 .ov17 a{color:inherit;text-decoration:none}.ov17 a:hover{text-decoration:underline}
 .ov17 .tiles17,.ov17 .panels17{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}
 .ov17 .panels17{grid-template-columns:repeat(2,minmax(0,1fr))}
 .ov17 h2{font-size:17px;margin:0 0 14px}.ov17 .tiles17 strong{display:block;font-size:clamp(18px,1.55vw,26px);margin:14px 0;color:#17675f}
 .ov17 small{color:#526d71;display:block;line-height:1.55;margin-top:10px}
 .ov17 .row17,.ov17 .pair17{display:grid;grid-template-columns:60px 1fr 1fr;gap:10px;border-bottom:1px solid #e6eeed;padding:11px 0;text-align:right;font-size:13px}
 .ov17 .row17>*:first-child,.ov17 .pair17>*:first-child{text-align:left}
 .ov17 .pair17{grid-template-columns:1fr 1fr}
 .ov17 table{width:100%;border-collapse:collapse;min-width:550px}.ov17 :is(th,td){text-align:left;border-bottom:1px solid #e6eeed;padding:12px 6px}.ov17 :is(th,td):last-child{text-align:right}
 @media(max-width:1100px){.ov17 .tiles17{grid-template-columns:repeat(2,minmax(0,1fr))}.ov17 .panels17{grid-template-columns:minmax(0,1fr)}}
 @media(max-width:540px){.ov17 .tiles17{grid-template-columns:minmax(0,1fr)}.ov17 .fin-card{padding:14px}}
 `}</style>
 <div>Posted journals through {d.asof} · Pakistan time · PKR</div>
 {d.count===0&&<div className="fin-card">No posted journals through this date. Opening balances and unposted bookings are excluded until posted.</div>}
 <div className="tiles17">
 {([['Net sales','sales','sales'],['Net purchases','purchases','purchases'],['Receivables','ar','receivables'],['Payables','ap','payables']] as const).map(([title,k,path],i)=>
 <Link className="fin-card" key={k} href={'/accounts?section='+path}>{title}<strong>{money(d[k])}</strong><small>{i<2?'Month to date · after returns':'Net ledger balance'}</small></Link>)}
 </div>
 <div className="panels17">{chart('Cash flow','incoming','outgoing','In','Out')}{chart('Revenue and costs','revenue','costs','Revenue','Costs')}</div>
 <div className="panels17">
 <section className="fin-card"><h2>Ledger balances</h2>
 {([['Cash in hand','cash','bank'],['Bank accounts','bank','bank'],['Customer wallet liability','wallet','wallets']] as const).map(([title,k,path])=>
 <Link key={k} className="pair17" href={'/accounts?section='+path}><span>{title}</span><strong>{money(d[k])}</strong></Link>)}
 <small>Wallet liability is the posted balance of account 2210. Historical wallet balances may differ.</small></section>
 <section className="fin-card"><h2><Link href="/accounts?section=agencies">Agency accounts →</Link></h2>
 {d.agencies.map((r:{currency:string;accounts:number;balance:string})=><div className="pair17" key={r.currency}><span>{r.accounts} accounts · {r.currency}</span><strong>{r.balance==null?'Unavailable':money(r.balance)}</strong></div>)}
 {!d.agencies.length&&<p>No agency accounts recorded.</p>}
 <small>Current agency balances by currency, including frozen accounts. Separate from posted ledger totals.</small></section>
 </div>
 <section className="fin-card"><h2>Recent postings</h2>
 {d.recent.length?<div style={{overflowX:'auto'}}><table><thead><tr><th>Journal date</th><th>Reference</th><th>Type</th><th>Amount (PKR)</th></tr></thead><tbody>
 {d.recent.map((r:{id:string;journal_date:string;source_reference:string;source_type:string;amount:string})=><tr key={r.id}><td>{r.journal_date}</td><td>{r.source_reference}</td><td>{r.source_type}</td><td>{money(r.amount)}</td></tr>)}
 </tbody></table></div>:<p>No posted transactions yet.</p>}
 <small><Link href="/accounts?section=ledger">General Ledger →</Link> · <Link href="/accounts?section=reports">Financial Reports →</Link> · <Link href="/accounts?section=audit">Audit Logs →</Link></small>
 </section></div>
}

async function PartyLink17S({filters}:{filters:{customerCode?:string;partyCode?:string;linkError?:string}}){
 const customer=String(filters.customerCode||'').trim().slice(0,100)
 const party=String(filters.partyCode||'').trim().slice(0,100)
 const db=await createClient()
 const result=customer?await db.rpc('finance_customer_party_17s',{p_customer:customer,p_party:party,p_confirm:false,p_snapshot:null}):null
 const state=result?.data?.state
 const snapshot=result?.data?.snapshot
 async function confirmLink(form:FormData) {
   'use server'
   if(form.get('verified')!=='yes'||!snapshot||state!=='preview') return
   const client=await createClient()
   const {data,error}=await client.rpc('finance_customer_party_17s',{p_customer:customer,p_party:party,p_confirm:true,p_snapshot:snapshot})
   const params=new URLSearchParams({section:'wallets',customerCode:customer})
   if(error||data?.state!=='linked') params.set('linkError','1')
   redirect('/accounts?'+params.toString())
 }
 return <section style={{margin:'18px 0',padding:16,background:'#f1f7f6',borderRadius:12}}>
 <strong>Customer accounting link</strong>
 <p style={{margin:'8px 0'}}>Check a customer code or enter both codes to review a match. <Link href="/accounts?section=parties">Party Management →</Link></p>
 {snapshot?<Link href="/accounts?section=wallets">Check different codes</Link>:<form action="/accounts" method="get" key={JSON.stringify([customer,party])} style={{display:'flex',gap:10,flexWrap:'wrap'}}>
 <input type="hidden" name="section" value="wallets"/>
 <input required name="customerCode" aria-label="Customer code" defaultValue={customer} maxLength={100} placeholder="Customer code" style={{padding:10}}/>
 <input name="partyCode" aria-label="Party code" defaultValue={party} maxLength={100} placeholder="Party code (optional)" style={{padding:10}}/>
 <button type="submit" style={{background:'#12484a',color:'white',borderRadius:8,padding:'10px 16px'}}>Check link</button>
 </form>}
 {filters.linkError&&<p role="alert">Link could not be confirmed. Check the current record before retrying.</p>}
 {result?.error&&<p role="alert">Lookup failed. Check access and exact codes. Choose an unused Customer or Customer &amp; Supplier party without an agency link.</p>}
 {state==='unlinked'&&<p>{result?.data?.customer} · {customer} has no accounting link.</p>}
 {snapshot&&<p style={{margin:'12px 0'}}><strong>{state==='linked'?'Existing link':'Proposed link'}</strong> · {snapshot.customer} ({snapshot.code}) → {snapshot.party} ({snapshot.party_code})</p>}
 {state==='preview'&&snapshot&&<form action={confirmLink}>
 <label><input required type="checkbox" name="verified" value="yes"/> I verified both records belong to the same customer. This screen cannot undo a link.</label>
 <button type="submit" style={{margin:10,padding:10,background:'#17675f',color:'white',borderRadius:8}}>Confirm link</button>
 </form>}
 </section>
}

async function AgencyLink17V({filters}:{filters:{agencyNo?:string;partyCode?:string;createParty?:string;linkError?:string}}){
 const agency=String(filters.agencyNo||'').trim().slice(0,19)
 const code=String(filters.partyCode||'').trim().slice(0,100)
 const make=filters.createParty==='yes'
 const client=await createClient()
 const args={p_number:agency,p_code:code,p_create:make}
 const check=agency?await client.rpc('finance_link_agency_17v',{...args,p_confirm:false,p_snapshot:null}):null
 const state=check?.data?.state
 const snap=check?.data?.snapshot
 async function confirm(form:FormData){
   'use server'
   if(!snap||state!=='preview'||form.get('verified')!=='yes')return
   const db=await createClient()
   const {data,error}=await db.rpc('finance_link_agency_17v',{...args,p_confirm:true,p_snapshot:snap})
   const params=new URLSearchParams({section:'agencies',agencyNo:agency})
   if(error||data?.state!=='linked')params.set('linkError','1')
   redirect('/accounts?'+params.toString())
 }
 const btn={background:'#155e58',color:'white',padding:'10px 14px',borderRadius:8}
 const safe=['Check agency number and party code.','Select an unused Travel Agent party.','Name exists. Check Party Management for the correct code.','Use a party code or create a new party, not both.']
 return <section style={{margin:'18px 0',padding:18,background:'#eef6f4',borderRadius:12}}>
 <strong>Agency accounting link</strong>
 <p style={{margin:'12px 0'}}>Enter the agency number shown below. Use a Travel Agent code from <Link href="/accounts?section=parties">Party Management</Link> or preview a new party.</p>
 {snap?<Link href="/accounts?section=agencies">Clear selection</Link>:<form action="/accounts" method="get" key={JSON.stringify(args)} style={{display:'flex',gap:10,flexWrap:'wrap',alignItems:'center'}}>
 <input name="section" type="hidden" value="agencies"/>
 <input name="agencyNo" required inputMode="numeric" pattern="[0-9]+" maxLength={19} defaultValue={agency} placeholder="Agency number" aria-label="Agency number" style={{padding:10}}/>
 <input name="partyCode" maxLength={100} defaultValue={code} placeholder="Party code (optional)" aria-label="Party code" style={{padding:10}}/>
 <label><input type="checkbox" name="createParty" value="yes" defaultChecked={make}/> Create new Travel Agent party</label>
 <button style={btn}>Preview</button></form>}
 {filters.linkError&&<p role="alert">Save unconfirmed. Review the current link before retrying.</p>}
 {check?.error&&<p role="alert">{safe.includes(check.error.message)?check.error.message:'Unable to check link. Verify finance access and database setup.'}</p>}
 {state==='unlinked'&&<p>{check?.data?.agency} · No accounting party linked.</p>}
 {snap&&<p style={{margin:'12px 0'}}><strong>{state==='linked'?'Linked':'Proposed'}</strong> · {snap.agency} ({agency}) → {snap.party} ({snap.code||'new Travel Agent'})</p>}
 {state==='preview'&&snap&&<form action={confirm}>
 {make&&<p>The new profile uses the agency name, zero payment days and zero profile credit. The portal credit limit stays unchanged.</p>}
 <label><input required type="checkbox" name="verified" value="yes"/> I verified the agency and checked for duplicate parties. This link cannot be undone here.</label>
 <button style={{...btn,margin:10}}>{make?'Create and link':'Confirm link'}</button></form>}
 </section>
}

async function AgencyDeposits17V2({q,offset,result}:{q:string;offset:number;result?:string}){
 const db=await createClient()
 const [entries,accounts]=await Promise.all([
 db.rpc('finance_agency_deposits_17v2',{p_query:q,p_offset:offset}),
 db.from('finance_money_accounts').select('id,name,account_type').eq('is_active',true).order('name')
 ])
 const url=(n:number)=>'/accounts?'+new URLSearchParams({section:'agencies',agencyView:'deposits',q,offset:String(n)})
 async function record(form:FormData){
  'use server'
  const client=await createClient()
  const {data,error}=await client.rpc('finance_agency_receipt_17v2',{p_entry:String(form.get('entry')),p_account:String(form.get('account')),p_snapshot:String(form.get('snapshot')),p_confirm:form.get('verified')==='yes'})
  const params=new URLSearchParams({section:'agencies',agencyView:'deposits',q,offset:String(offset),receiptResult:error||!data?(error?.code==='55000'?'period':'failed'):String(data)})
  redirect('/accounts?'+params.toString())
 }
 type Entry={id:string;name:string;number:string;party:string;ref:string;amount:string;date:string;state:string;receipt:string;account:string;snapshot:string}
 const style={padding:10,border:'1px solid #cddedb',borderRadius:8}
 return <>
 <form method="get" action="/accounts" style={{display:'flex',gap:8,margin:'18px 0',flexWrap:'wrap'}}>
 <input type="hidden" name="section" value="agencies"/><input type="hidden" name="agencyView" value="deposits"/>
 <input style={style} key={q} name="q" defaultValue={q} maxLength={100} aria-label="Search deposits" placeholder="Agency or reference"/>
 <button style={style}>Search</button><Link href="/accounts?section=agencies&agencyView=deposits">Clear</Link></form>
 <p>Record verified deposits already credited by Admin. Posting leaves the agency balance unchanged.</p>
 {result&&<p role="status">{/^ARV-\d+$/.test(result)?'Check receipt '+result+' below.':result==='period'?'Check the accounting period for the deposit date.':'Posting unconfirmed. Reload and verify the receipt and reference before retrying.'}</p>}
 {entries.error||!Array.isArray(entries.data)?<p role="alert">Deposit register unavailable. Check the database setup and finance access.</p>:<>
 {!entries.data.length&&<p>No matching agency deposits.</p>}
 {entries.data.slice(0,25).map((r:Entry)=><article key={r.id} style={{...style,padding:16,marginTop:14,overflowWrap:'anywhere'}}>
 <strong>{r.name} · {r.number} · PKR {r.amount.replace(/\B(?=(\d{3})+(?!\d))/g,',')}</strong>
 <p>{r.date} · {r.ref} · {r.party||'No party'} · {r.state}</p>
 {r.receipt&&<strong>{r.receipt} · {r.account}</strong>}
 {r.state==='Ready'&&(accounts.error||!accounts.data?.length?<p>Check active cash and bank accounts.</p>:<form key={r.snapshot} action={record} style={{display:'grid',gap:10}}>
 <input type="hidden" name="entry" value={r.id}/><input type="hidden" name="snapshot" value={r.snapshot}/>
 <select style={style} required name="account" defaultValue="" aria-label="Receiving account"><option value="">Select receiving account</option>{accounts.data.map((a:{id:string;name:string;account_type:string})=><option key={a.id} value={a.id}>{a.account_type} · {a.name}</option>)}</select>
 <label><input type="checkbox" name="verified" required value="yes"/> I verified the funds, date and reference. This deposit has no previous receipt or opening balance entry.</label>
 <button style={{...style,background:'#145e58',color:'white'}}>Post agency receipt</button></form>)}
 </article>)}
 {offset>0&&<Link href={url(Math.max(0,offset-25))}>Previous </Link>}
 {entries.data.length>25&&<Link href={url(offset+25)}>Next</Link>}
 </>}
 </>
}
