import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getStaffSession } from '@/lib/dashboard-staff-session'
import { money } from './money'

type Payment = {
 id:string;kind:string;name:string;code:string;ref:string;party:string;partyCode:string
 amount:string|null;paid:string|null;invoice:string|null;voucher:string|null;state:string;snapshot:string
}

async function post(form:FormData){
 'use server'
 const {supabase,user,staff}=await getStaffSession()
 if(!user||!staff||!['Accounts Officer','Super Admin'].includes(staff.role)) redirect('/admin-login')
 const {data,error}=await supabase.rpc('finance_post_b2c_17u',{
  p_transaction:String(form.get('id')),p_category:String(form.get('category')),p_date:String(form.get('date')),
  p_snapshot:String(form.get('snapshot')),p_confirm:form.get('verified')==='yes'
 })
 const params=new URLSearchParams({channel:'B2C',booking:String(form.get('query')||'').slice(0,100),bookingPage:String(form.get('current')||1)})
 if(error||!data?.invoice||!data?.voucher) params.set('walletResult',error?.code==='55000'?'period':'failed')
 else params.set('walletResult',String(data.invoice)+' / '+String(data.voucher))
 redirect('/accounts/sales-invoice?'+params)
}

export default async function B2CWallet({query,page,result}:{query:string;page:number;result?:string}){
 const {supabase,user,staff}=await getStaffSession()
 if(!user||!staff||!['Accounts Officer','Super Admin'].includes(staff.role)) return null
 const {data,error}=await supabase.rpc('finance_b2c_queue_17u',{p_offset:(page-1)*50,p_query:query})
 const rows:Payment[]=Array.isArray(data)?data.slice(0,50):[]
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Karachi'}).format(new Date())
 const url=(n:number)=>'/accounts/sales-invoice?'+new URLSearchParams({channel:'B2C',booking:query,bookingPage:String(n)})
 return <section className="b2c17u">
 <style>{`
 .b2c17u{margin:24px 0;color:#113e43}.b2c17u article{border:1px solid #dae7e4;border-radius:12px;padding:18px;margin:12px 0;overflow-wrap:anywhere}.b2c17u form,.b2c17u header{display:flex;align-items:center;flex-wrap:wrap;gap:12px}.b2c17u header{justify-content:space-between}.b2c17u :is(input,select,button){padding:10px;border:1px solid #c7dcd8;border-radius:7px;background:white;color:inherit}.b2c17u button{background:#125c58;color:white;cursor:pointer}.b2c17u summary{cursor:pointer;color:#106861;font-weight:600;margin:12px 0}.b2c17u a{margin-right:16px}.b2c17u [role=status]{background:#eef5f3;padding:14px}
 `}</style>
 <h2>B2C wallet payments</h2>
 <p>Only linked payments appear here. Posting creates an invoice and settles it using the existing payment. The wallet is not charged again.</p>
 {result&&<p role="status">{result==='period'?'Posting blocked. Check the accounting period.':/^SI-\d+ \/ RV-\d+$/.test(result)?'Check the linked documents below: '+result:'Posting unconfirmed. Refresh and check the register before retrying.'}</p>}
 <form method="get"><input type="hidden" name="channel" value="B2C"/><input name="booking" aria-label="Search payments" placeholder="Reference, customer or invoice" defaultValue={query} maxLength={100}/><button>Find payment</button><Link href="/accounts/sales-invoice?channel=B2C">Clear</Link></form>
 {error||!Array.isArray(data)?<p role="alert">Payments unavailable. Check database setup and finance access.</p>:<>
 {!rows.length&&<p>No matching linked payments.</p>}
 {rows.map(r=><article key={r.id}>
 <header><strong>{r.kind.toUpperCase()} · {r.ref}</strong><strong>{r.amount===null?'Amount unavailable':'PKR '+money(r.amount)}</strong></header>
 <p>{r.name} · {r.code} · Paid {r.paid||'date unavailable'} · {r.state}</p>
 {r.partyCode?<p>Accounting party: {r.party} · {r.partyCode}</p>:<Link href="/accounts?section=wallets">Review customer link</Link>}
 {r.invoice&&<Link href={'/accounts/sales-invoice?channel=B2C&q='+encodeURIComponent(r.invoice)}>{r.invoice} · {r.voucher}</Link>}
 {r.state==='Ready for review'&&<details><summary>Review sale</summary>
 <form action={post}>
 <input name="id" type="hidden" value={r.id}/><input name="snapshot" type="hidden" value={r.snapshot}/>
 <input name="query" type="hidden" value={query}/><input name="current" type="hidden" value={page}/>
 <label>Service <select required name="category" defaultValue={r.kind==='package'?'':r.kind==='visa'?'Visa Services':'Airline Ticket'}>
 {r.kind==='package'?<><option value="">Select category</option>{['Umrah Package','Ziyarat Package','Ground Package','Group Tour'].map(c=><option key={c}>{c}</option>)}</>:<option>{r.kind==='visa'?'Visa Services':'Airline Ticket'}</option>}
 </select></label>
 <label>Invoice date <input required type="date" name="date" min={r.paid||undefined} max={today}/></label>
 <label><input type="checkbox" name="verified" value="yes" required/> I verified the customer, payment, wallet funding and earned sale. No previous invoice or refund exists.</label>
 <button type="submit">Issue invoice and settle</button></form></details>}
 </article>)}
 {page>1&&<Link href={url(page-1)}>Previous</Link>}{data.length>50&&<Link href={url(page+1)}>Next</Link>}
 </>}
 </section>
}
