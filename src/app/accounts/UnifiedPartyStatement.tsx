import InvoiceRef from './InvoiceRef'
import Link from 'next/link'
import PartyStatementPrint from './PartyStatementPrint'
import './unified-party.css'

type Entry={date:string;type:string;ref:string;invoice:string;memo:string;dr:string;cr:string;items:{text:string;category:string;qty:string;rate:string;amount:string}[]}
export type Statement18={opening:string;debits:string;credits:string;closing:string;count:number;rows:Entry[]}

function cents(s:string){
 if(!/^-?\d+(\.\d{1,2}0*)?$/.test(s))throw Error()
 const [a,b='']=s.replace('-','').split('.')
 return BigInt(a+(b+'00').slice(0,2))*(s.startsWith('-')?BigInt(-1):BigInt(1))
}
const zero=BigInt(0)
function fmt(n:bigint){
 const s=(n<zero?-n:n).toString().padStart(3,'0')
 return s.slice(0,-2).replace(/\B(?=(\d{3})+(?!\d))/g,',')+'.'+s.slice(-2)
}
function balance(n:bigint){return (n<zero?'-':'')+fmt(n)}
function compute(s:Statement18){
 const opening=cents(s.opening)
 let running=opening,dr=zero,cr=zero
 const rows=s.rows.map(r=>{
  const d=cents(r.dr),c=cents(r.cr)
  if(d<zero||c<zero)throw Error()
  dr+=d;cr+=c;running+=d-c
  return {...r,d,c,running}
 })
 if(rows.length!==s.count||dr!==cents(s.debits)||cr!==cents(s.credits)||running!==cents(s.closing))throw Error()
 return {rows,opening,dr,cr,closing:running}
}
function dateLabel(s:string){return s?s.split('-').reverse().join('/'):'All dates'}
function rate(s:string){try{return fmt(cents(s))}catch{return s}}
export default function UnifiedPartyStatement({party,name,code,from,to,data}:{party:string;name:string;code:string;from:string;to:string;data:Statement18|null}){
 const filters=<form className="no-party-print" method="get" key={party+from+to}>
  <input type="hidden" name="section" value="parties"/><input type="hidden" name="party" value={party}/>
  <input type="hidden" name="q" value={name}/>
  <label>From<input type="date" name="from" defaultValue={from}/></label>
  <label>Through<input type="date" name="to" defaultValue={to}/></label>
  <button>Apply dates</button><Link href={'/accounts?section=parties&party='+party+'&q='+encodeURIComponent(name)}>All dates</Link>
 </form>
 let report:ReturnType<typeof compute>|undefined
 if(data&&data.count<=3000){try{report=compute(data)}catch{}}
 if(!report)return <section className="ul18 fin-card">{filters}<p role="alert">{from&&to&&from>to?'End date must follow the start date.':data&&data.count>3000?'More than 3,000 entries. Choose a shorter date range.':data?'Statement totals do not reconcile. Report withheld.':'Could not load the unified statement. Check the database update and finance permissions.'}</p></section>
 const {rows,opening,dr,cr,closing}=report
 return <section className="ul18 party-print-area">
 <div className="ledgerLetter">
   <div className="ledgerBrand">AIMA CONCERNS</div>
   <div className="ledgerTrade">Travel &amp; Tours · Since 1999</div>
   <div>Office 102–103, Eden Heights, Jail Road, Lahore, Pakistan</div>
   <div><strong>+92 322 4631622 | +92 332 7869765</strong></div>
   <div>www.aimaconcerns.com</div>
   <div className="ledgerTitle">Statement of Account</div>
   <div className="ledgerIdentity">
     <div><small>Party account</small><strong>{name}</strong>{code}</div>
     <div><small>Statement period</small><strong>{from?dateLabel(from):'Beginning'} — {to?dateLabel(to):'Latest entry'}</strong>PKR · {rows.length} entries</div>
   </div>
 </div>
 <header><div><small>AIMA CONCERNS &nbsp; / &nbsp; ACCOUNT STATEMENT</small><h2>{name}</h2>
 <p>{code} · PKR · {from?dateLabel(from):'Beginning'} — {to?dateLabel(to):'Latest entry'} · {rows.length} entries</p></div>
 <PartyStatementPrint/></header>
 {filters}
 <div className="ulstats">{[['Opening balance',balance(opening)],['Period debits',fmt(dr)],['Period credits',fmt(cr)],[closing>zero?'Party owes AIMA':closing<zero?'AIMA owes this party':'Net balance',balance(closing)]].map(([label,value])=><div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
 <div className="ulscroll"><table>
 <thead><tr>{['Date','Document / Reference','Description & particulars','Debit','Credit','Net balance'].map(h=><th key={h}>{h}</th>)}</tr></thead>
 <tbody>
 <tr className="ultotal"><td colSpan={5}>Opening balance brought forward</td><td>{balance(opening)}</td></tr>
 {rows.map((r,i)=><tr key={i}>
 <td>{dateLabel(r.date)}</td>
 <td><b>{r.type}</b><span><InvoiceRef value={r.ref}/></span>{r.invoice&&r.invoice!==r.ref&&<span>{r.invoice==='On account'?r.invoice:<>Against <InvoiceRef value={r.invoice}/></>}</span>}</td>
 <td>{r.items.map((item,k)=><div className="ulitem" key={k}><b>{item.text||item.category}</b>
 <span>{item.category}{item.qty&&item.rate?' · '+item.qty+' × '+rate(item.rate):''}{item.amount?' = '+rate(item.amount):''}</span></div>)}<div className="ulmemo">{r.memo}</div></td>
 <td>{r.d?fmt(r.d):'—'}</td><td>{r.c?fmt(r.c):'—'}</td><td><b>{balance(r.running)}</b></td>
 </tr>)}
 {!rows.length&&<tr><td colSpan={6}>No posted entries in this period.</td></tr>}
 <tr className="ultotal"><td colSpan={3}>Period totals and net balance</td><td>{fmt(dr)}</td><td>{fmt(cr)}</td><td>{balance(closing)}</td></tr>
 </tbody></table></div>
 <footer>A negative balance means AIMA owes the party. A positive balance means the party owes AIMA. This statement combines posted ERP entries for one party ID. Legacy records are excluded. Invoice allocations remain unchanged.</footer>
 </section>
}
