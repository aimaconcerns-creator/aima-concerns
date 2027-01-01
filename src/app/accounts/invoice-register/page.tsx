import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { getStaffSession } from '@/lib/dashboard-staff-session'
import InvoiceRef from '../InvoiceRef'
import Print from './Print'
import FinanceSidebar from '../FinanceSidebar'
import { montserrat } from '@/lib/local-montserrat'
import '../finance.css'
import './register.css'

export const dynamic='force-dynamic'
type Params=Record<string,string|string[]|undefined>
type Line={description:string;category:string;quantity:number;unit_price?:string;unit_cost?:string;amount:string}
type Row={invoice_number:string;invoice_id:string;invoice_date:string;party_name:string;party_id:string;invoice_total:string;returned:string;settled:string;outstanding:string;voucher_amount:string;offset_amount:string;on_account_amount:string}
const columns='invoice_id,invoice_number,invoice_date,party_id,party_name,invoice_total:invoice_total::text,returned:returned::text,settled:settled::text,outstanding:outstanding::text,voucher_amount:voucher_amount::text,offset_amount:offset_amount::text,on_account_amount:on_account_amount::text'
const date=(v:string)=>v.split('-').reverse().join('/')
function money(v:unknown){
  const m=/^(-?)(\d+)(?:\.(\d{1,2})0*)?$/.exec(String(v))
  return m?m[1]+m[2].replace(/\B(?=(\d{3})+(?!\d))/g,',')+'.'+(m[3]||'').padEnd(2,'0'):'—'
}
function status(r:Row){
  if(Number(r.outstanding)===0)return 'Settled'
  return Number(r.settled)>0||Number(r.returned)>0?'Partial':'Open'
}
function validDay(v:string){
  return !v||(/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v)
}
const base='/accounts/invoice-register'
export default async function Register({searchParams}:{searchParams:Promise<Params>}){
  const {supabase,user,staff}=await getStaffSession()
  if(!user||!staff||!['Accounts Officer','Super Admin'].includes(staff.role))redirect('/admin-login')
  const sp=await searchParams
  return <div className={'fin-shell ir-shell '+montserrat.className}>
    <FinanceSidebar selected={sp.kind==='purchase'?'purchases':'sales'} name={staff.full_name||'Accounts Department'} role={staff.role}/>
    <main className="fin-main"><Documents sp={sp} supabase={supabase}/></main>
  </div>
}
async function Documents({sp,supabase}:{sp:Params;supabase:Awaited<ReturnType<typeof getStaffSession>>['supabase']}){
  const param=(k:string)=>{const v=sp[k];return typeof v==='string'?v.trim():''}
  const pi=param('kind')==='purchase'
  const kind=pi?'purchase':'sales', title=(pi?'Purchase':'Sales')+' Invoice', role=pi?'Supplier':'Customer'
  const ledger=pi?'AP':'AR', no=param('number'), q=param('q').slice(0,100),from=param('from'),to=param('to')
  const origin=pi?'payables':'receivables'
  const returnURL=param('origin')===origin?'/accounts?'+new URLSearchParams({section:origin,q:param('q').slice(0,200),offset:/^\d{1,7}$/.test(param('offset'))?param('offset'):'0'}).toString():null
  const page=/^[1-9]\d{0,5}$/.test(param('page'))?Number(param('page')):1
  const url=base+'?kind='+kind
  const filters='&'+new URLSearchParams({q,from,to}).toString()
  const state=['settled','due'].includes(param('state'))?param('state'):'all'
  const back=filters+'&state='+state+'&page='+page
  const error=<section className="fin-card" role="alert">Could not load the complete invoice data. <Link href={url}>Reload register</Link></section>
  if(!validDay(from)||!validDay(to)||(from&&to&&from>to))return <section className="fin-card">Check the date range. <Link href={url}>Reset dates</Link></section>
  const heading=<header><div><strong>AIMA CONCERNS</strong><small>Office 102–103, Eden Heights, Jail Road, Lahore</small><small>+92 322 4631622 · +92 332 7869765</small></div>
    <div><h1>{title}{no?'':' Register'}</h1>{no||'All posted invoices'} · PKR</div></header>
  let query=supabase.from('finance_open_invoices').select(columns,{count:'exact'}).eq('ledger_type',ledger)
  if(!no){
    if(state==='due')query=query.gt('outstanding',0)
    if(state==='settled')query=query.eq('outstanding',0)
    if(from)query=query.gte('invoice_date',from)
    if(to)query=query.lte('invoice_date',to)
    if(q){
      const term=q.replace(/[\\%_]/g,c=>'\\'+c)
      query=query.ilike(/^(?:SI-|PI-|\d)/i.test(q)?'invoice_number':'party_name','%'+term+'%')
    }
    const result=await query.order('invoice_date',{ascending:false}).order('invoice_number',{ascending:false}).range((page-1)*50,page*50-1)
    if(result.error||!result.data||result.count===null)return error
    const rows=result.data as unknown as Row[], pages=Math.max(1,Math.ceil(result.count/50))
    const sum=(key:'invoice_total'|'returned'|'settled'|'outstanding')=>{
      const n=rows.reduce((acc,r)=>{
        const [a,b='']=String(r[key]).replace(/^-/,'').split('.')
        return acc+BigInt(a+(b+'00').slice(0,2))*(String(r[key]).startsWith('-')?BigInt(-1):BigInt(1))
      },BigInt(0))
      const digits=(n<BigInt(0)?-n:n).toString().padStart(3,'0')
      return money((n<BigInt(0)?'-':'')+digits.slice(0,-2)+'.'+digits.slice(-2))
    }
    const total=sum('invoice_total'),settled=sum('settled'),due=sum('outstanding'),returned=sum('returned')
    const options=[['all','All invoices'],['due','Outstanding'],['settled','Settled']]
    const first=(page-1)*50
    return <div className="ir26 ir-list">
      <div className="ir-trail"><Link href="/accounts">Finance</Link><span> / </span>{pi?'Purchases':'Sales'}<span> / </span>Invoices
        <small>Currency <b>PKR</b></small>
      </div>
      <div className="ir-inner">
        <div className="ir-title"><h1>{title} Register</h1>
          <nav><Print/><Link className="ir-primary" href={pi?'/accounts?section=purchases&purchaseView=invoice':'/accounts?section=sales&salesView=invoice'}><span aria-hidden="true">＋</span> New invoice</Link></nav>
        </div>
        <div className="ir-paper">{heading}<p>{q&&'Search “'+q+'” · '}{from&&'From '+date(from)+' · '}{to&&'Through '+date(to)+' · '}{options.find(o=>o[0]===state)?.[1]} · Page {page} of {pages}</p></div>
        <div className="ir-tabs">
          <Link aria-current={!pi?'page':undefined} href={base+'?kind=sales'}>Sales invoices</Link>
          <Link aria-current={pi?'page':undefined} href={base+'?kind=purchase'}>Purchase invoices</Link>
          {!pi&&<Link className="ir-channel" href="/accounts/sales-invoice">Sales by channel ↗</Link>}
        </div>
        {pages>1&&<p className="ir-note">Figures for this page · {result.count} matching invoices</p>}
        <div className="ir-totals">
          {[[pi?'Purchases':'Invoiced',total,'M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6m-6 4h6'],['Returns',returned,'M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2'],['Settled',settled,'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12l3 3 5-6'],[pi?'Payable':'Receivable',due,'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2']].map(([label,n,path])=>
          <div key={label}><span><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg>{label}</span><strong>{n}</strong></div>)}
        </div>
        <section className="ir-panel">
          <form method="get" key={back}><input type="hidden" name="kind" value={kind}/><input type="hidden" name="state" value={state}/>
            <label className="ir-search">Search<input name="q" defaultValue={q} maxLength={100} placeholder={pi?'Invoice no. or supplier':'Invoice no. or customer'}/><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg></label>
            <label>From<input type="date" name="from" defaultValue={from}/></label>
            <label>To<input type="date" name="to" defaultValue={to}/></label>
            <button className="ir-primary">Apply</button><Link className="ir-clear" href={url}>Reset</Link>
          </form>
          <div className="ir-tools"><nav>{options.map(([key,label])=><Link key={key} prefetch={false} aria-current={state===key?'page':undefined} href={url+filters+'&state='+key}>{label}</Link>)}</nav>
            <small>{result.count===0?'0 invoices':(first+1)+'–'+(first+rows.length)+' of '+result.count}</small></div>
          <div className="ir-scroll"><table aria-label={title+' register'}><thead><tr>{['Invoice no.','Date',role,'Total','Returns','Settled','Outstanding','Status'].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{rows.map(r=><tr key={r.invoice_id}>
            <td><InvoiceRef value={r.invoice_number} back={back}/></td><td>{date(r.invoice_date)}</td>
            <td><Link className="ir-party" prefetch={false} href={'/accounts?section=parties&party='+r.party_id+'&q='+encodeURIComponent(r.party_name)}>{r.party_name}</Link></td>
            {[r.invoice_total,r.returned,r.settled,r.outstanding].map((n,k)=><td key={k} data-label={['Total','Returns','Settled','Due'][k]} className={'amt'+(Number(n)===0?' zero':'')}>{money(n)}</td>)}
            <td><span className={'badge '+status(r)}>{status(r)}</span></td></tr>)}</tbody>
          {!!rows.length&&<tfoot><tr><td colSpan={3}>{pages>1?'Page total':'Total'} · PKR</td>{[total,returned,settled,due].map((n,k)=><td key={k}>{n}</td>)}<td/></tr></tfoot>}</table></div>
          {!rows.length&&<p className="ir-empty">No matching invoices. <Link href={url}>Show all invoices</Link></p>}
          {pages>1&&<nav className="ir-pager">{page>1&&<Link href={url+filters+'&state='+state+'&page='+(page-1)}>← Previous</Link>}<span>{page} / {pages}</span>{page<pages&&<Link href={url+filters+'&state='+state+'&page='+(page+1)}>Next →</Link>}</nav>}
        </section>
      </div>
    </div>
  }
  if(!(pi?/^PI-\d+$/:/^SI-\d+$/).test(no))notFound()
  const result=await query.eq('invoice_number',no).maybeSingle()
  if(result.error)return error
  if(!result.data)notFound()
  const row=result.data as unknown as Row
  const id=row.invoice_id
  const [doc,pay,returns]=await Promise.all([
    pi?supabase.from('finance_purchase_documents').select('lines,supplier_reference,currency,journal_id,total:total::text').eq('document_type','PI').eq('id',id).single()
    :supabase.from('finance_sales_invoices').select('lines,sales_channel,currency,journal_id,subtotal:subtotal::text,discount:discount::text,total:total::text').eq('id',id).single(),
    supabase.from('finance_settlement_vouchers').select('voucher_number,voucher_date,payment_method,transaction_reference,amount:amount::text',{count:'exact'}).eq(pi?'purchase_invoice_id':'sales_invoice_id',id).order('voucher_date').order('voucher_number'),
    pi?supabase.from('finance_purchase_documents').select('num:document_number,day:document_date,reason,amount:total::text',{count:'exact'}).eq('original_id',id).order('document_date')
    :supabase.from('finance_sales_returns').select('num:return_number,day:return_date,reason,amount:amount::text',{count:'exact'}).eq('invoice_id',id).order('return_date')
  ])
  if(doc.error||!doc.data||pay.error||returns.error||!pay.data||!returns.data||pay.count!==pay.data.length||returns.count!==returns.data.length)return error
  const d=doc.data as unknown as {lines:Line[];currency:string;total:string;supplier_reference?:string;sales_channel?:string;subtotal?:string;discount?:string;journal_id:string}
  if(!Array.isArray(d.lines)||d.currency!=='PKR'||money(d.total)!==money(row.invoice_total))return error
  const journal=await supabase.from('finance_journals').select('source_reference,status,journal_date,description,posted_at').eq('id',d.journal_id).single()
  if(journal.error||!journal.data)return error
  const j=journal.data
  return <section className="ir26 ir-detail">
    <nav><Link href="/accounts">Overview</Link>{returnURL&&<Link href={returnURL}>← Back to {pi?'Payables':'Receivables'}</Link>}<Link href={returnURL?url:url+back}>{title} Register</Link><Link href={'/accounts?section=parties&party='+row.party_id+'&q='+encodeURIComponent(row.party_name)}>Party ledger</Link>
    {!pi&&<Link href={'/accounts/sales-invoice/'+id}>Customer copy</Link>}<Print/></nav>
    {heading}
    <div className="ir-meta"><div><small>{role}</small><b>{row.party_name}</b></div><div><small>Invoice date</small>{date(row.invoice_date)}</div>
    <div><small>{pi?'Supplier reference':'Sales channel'}</small>{pi?d.supplier_reference:d.sales_channel}</div><div><small>Settlement</small>{status(row)}</div></div>
    <div className="ir-scroll"><table><thead><tr>{['#','Description','Category','Qty','Unit rate','Amount'].map(h=><th key={h}>{h}</th>)}</tr></thead>
    <tbody>{d.lines.map((l,i)=><tr key={i}><td>{i+1}</td><td>{l.description}</td><td>{l.category}</td><td>{l.quantity}</td><td className="amt">{money(pi?l.unit_cost:l.unit_price)}</td><td className="amt">{money(l.amount)}</td></tr>)}</tbody></table></div>
    <div className="ir-summary">{[...(!pi?[['Subtotal',d.subtotal],['Discount',d.discount]]:[]),['Invoice total',row.invoice_total],['Returns / credits',row.returned],['Linked vouchers',row.voucher_amount],['On account applied',row.on_account_amount],['Party offsets',row.offset_amount],['Outstanding',row.outstanding]].map(([k,v])=><div key={k}>{k}<b>{money(v)}</b></div>)}</div>
    <h2>{pi?'Payments':'Receipts'} linked to this invoice</h2>
    {!pay.data.length?<p>No linked vouchers.</p>:<div className="ir-scroll"><table><thead><tr><th>Date</th><th>Voucher</th><th>Method</th><th>Reference</th><th>Amount</th></tr></thead>
      <tbody>{pay.data.map(v=><tr key={v.voucher_number}><td>{date(v.voucher_date)}</td><td>{v.voucher_number}</td><td>{v.payment_method}</td><td>{v.transaction_reference}</td><td className="amt">{money(v.amount)}</td></tr>)}</tbody></table></div>}
    {returns.data.length>0&&<><h2>Returns</h2>{returns.data.map(r=><p key={r.num}>{date(r.day)} · {r.num} · {r.reason} · PKR {money(r.amount)}</p>)}</>}
    <footer>Journal {j.source_reference} · {date(j.journal_date)} · {j.status} · {j.description}</footer>
  </section>
}
