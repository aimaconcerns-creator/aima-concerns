import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { getStaffSession } from '@/lib/dashboard-staff-session'
import InvoiceRef from '../InvoiceRef'
import Print from './Print'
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
  const param=(k:string)=>{const v=sp[k];return typeof v==='string'?v.trim():''}
  const pi=param('kind')==='purchase'
  const kind=pi?'purchase':'sales', title=(pi?'Purchase':'Sales')+' Invoice', role=pi?'Supplier':'Customer'
  const ledger=pi?'AP':'AR', no=param('number'), q=param('q').slice(0,100),from=param('from'),to=param('to')
  const origin=pi?'payables':'receivables'
  const returnURL=param('origin')===origin?'/accounts?'+new URLSearchParams({section:origin,q:param('q').slice(0,200),offset:/^\d{1,7}$/.test(param('offset'))?param('offset'):'0'}).toString():null
  const page=/^[1-9]\d{0,5}$/.test(param('page'))?Number(param('page')):1
  const url=base+'?kind='+kind
  const filters='&'+new URLSearchParams({q,from,to}).toString()
  const back=filters+'&page='+page
  const error=<section className="fin-card" role="alert">Could not load the complete invoice data. <Link href={url}>Reload register</Link></section>
  if(!validDay(from)||!validDay(to)||(from&&to&&from>to))return <section className="fin-card">Check the date range. <Link href={url}>Reset dates</Link></section>
  const heading=<header><div><strong>AIMA CONCERNS</strong><small>Office 102–103, Eden Heights, Jail Road, Lahore</small><small>+92 322 4631622 · +92 332 7869765</small></div>
    <div><h1>{title}{no?'':' Register'}</h1>{no||'All posted invoices'} · PKR</div></header>
  let query=supabase.from('finance_open_invoices').select(columns,{count:'exact'}).eq('ledger_type',ledger)
  if(!no){
    if(from)query=query.gte('invoice_date',from)
    if(to)query=query.lte('invoice_date',to)
    if(q){
      const term=q.replace(/[\\%_]/g,c=>'\\'+c)
      query=query.ilike(/^(?:SI-|PI-|\d)/i.test(q)?'invoice_number':'party_name','%'+term+'%')
    }
    const result=await query.order('invoice_date',{ascending:false}).order('invoice_number',{ascending:false}).range((page-1)*50,page*50-1)
    if(result.error||!result.data||result.count===null)return error
    const rows=result.data as unknown as Row[], pages=Math.max(1,Math.ceil(result.count/50))
    return <section className="ir26">
      <nav><Link href="/accounts">← Overview</Link><Link href={base+'?kind='+(pi?'sales':'purchase')}>{pi?'Sales':'Purchase'} Invoice Register</Link>
      <Link href={pi?'/accounts?section=purchases&purchaseView=invoice':'/accounts?section=sales&salesView=invoice'}>+ New invoice</Link>
      {!pi&&<Link href="/accounts/sales-invoice">Sales by channel</Link>}<Print/></nav>
      {heading}
      <form method="get" key={back}><input type="hidden" name="kind" value={kind}/>
        <label>Invoice number or party<input name="q" defaultValue={q} maxLength={100} placeholder={pi?'PI-000009 or supplier':'SI-000020 or customer'}/></label>
        <label>From<input type="date" name="from" defaultValue={from}/></label>
        <label>Through<input type="date" name="to" defaultValue={to}/></label>
        <button>Search</button><Link href={url}>Clear</Link></form>
      <p>{result.count} invoices · Page {page} of {pages} {q&&' · '+q} {from&&' · From '+date(from)} {to&&' · Through '+date(to)}</p>
      <div className="ir-scroll"><table><thead><tr>{['Date','Invoice no.',role,'Total','Returns','Settled','Outstanding','Status'].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map(r=><tr key={r.invoice_id}><td>{date(r.invoice_date)}</td><td><InvoiceRef value={r.invoice_number} back={back}/></td><td>{r.party_name}</td>
      {[r.invoice_total,r.returned,r.settled,r.outstanding].map((n,k)=><td key={k} className="amt">{money(n)}</td>)}<td><span className={'badge '+status(r)}>{status(r)}</span></td></tr>)}</tbody></table></div>
      {!rows.length&&<p>No matching invoices.</p>}
      <nav>{page>1&&<Link href={url+filters+'&page='+(page-1)}>← Previous</Link>}{page<pages&&<Link href={url+filters+'&page='+(page+1)}>Next →</Link>}</nav>
    </section>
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
  return <section className="ir26">
    <nav>{returnURL&&<Link href={returnURL}>← Back to {pi?'Payables':'Receivables'}</Link>}<Link href={returnURL?url:url+back}>{title} Register</Link><Link href={'/accounts?section=parties&party='+row.party_id+'&q='+encodeURIComponent(row.party_name)}>Party ledger</Link>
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
