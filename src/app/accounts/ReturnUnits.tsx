export type ReturnReview={legacy:boolean;limit:string|null;rows:{quantity:number;description:string;category:string;rate:string;available:number;used:number;lineCents:string}[]}
const zero=BigInt(0)
function decimal(n:bigint){
 const s=n.toString().padStart(3,'0')
 return s.slice(0,-2)+'.'+s.slice(-2)
}
export function groupPKR(s:string){
 const [a,b='']=s.split('.')
 return a.replace(/\B(?=(\d{3})+(?!\d))/g,',')+'.'+b.padEnd(2,'0').slice(0,2)
}
export function unitQuote(review:ReturnReview|undefined,values:string[]){
 if(!review||review.legacy)return ''
 let gross=zero
 for(const [i,r] of review.rows.entries()){
  const text=values[i]||'0'
  if(!/^\d{1,5}$/.test(text)||Number(text)>r.available||r.quantity<1)return ''
  const value=BigInt(r.lineCents),count=BigInt(r.quantity)
  const accumulated=(q:number)=>(value*BigInt(q)+count/BigInt(2))/count
  gross+=accumulated(r.used+Number(text))-accumulated(r.used)
 }
 return gross>zero?decimal(gross):''
}
export function overLimit(review:ReturnReview,s:string){
 if(!review.limit||!s)return false
 const minor=(v:string)=>{const [a,b='']=v.split('.');return BigInt(a)*BigInt(100)+BigInt(b.padEnd(2,'0').slice(0,2))}
 return minor(s)>minor(review.limit)
}
export function ReturnUnits({review,values,onChange}:{review:ReturnReview;values:string[];onChange:(next:string[])=>void}){
 const gross=unitQuote(review,values)
 return <div style={{margin:'16px 0',padding:16,background:'#f1f7f6',borderRadius:12,color:'#123f42'}}>
 <b>Return by quantity</b>
 <p>Enter only the units being returned. Leave other lines blank.</p>
 <div style={{overflowX:'auto'}}><table style={{width:'100%',minWidth:720,textAlign:'left',fontSize:13}}>
 <thead><tr>{['Item','Rate (PKR)','Original','Returned','Available','Return now','Left'].map(h=><th style={{padding:8}} key={h}>{h}</th>)}</tr></thead>
 <tbody>{review.rows.map((r,i)=>{
 const text=values[i]||'',left=r.available-Number(text)
 const invalid=left<0||!/^\d{0,5}$/.test(text)
 return <tr key={i}>
 <td style={{padding:8}}>#{i+1} · {r.description}<br/><small>{r.category}</small></td>
 <td>{groupPKR(r.rate)}</td><td>{r.quantity}</td><td>{r.used}</td><td>{r.available}</td>
 <td><input style={{width:90,border:invalid?'2px solid #a63219':undefined}} aria-label={'Return quantity for line '+(i+1)} aria-invalid={invalid} inputMode="numeric" placeholder="0" disabled={!r.available} value={text} onChange={e=>{const next=values.slice();next[i]=e.target.value;onChange(next)}}/></td>
 <td>{invalid?'Check qty':left}</td></tr>})}</tbody></table></div>
 <button type="button" onClick={()=>onChange(review.rows.map(r=>String(r.available)))}>Return all available</button>
 <p><strong>Gross credit · PKR {gross?groupPKR(gross):'0.00'}</strong></p>
 {review.limit!==null?<p>Unpaid balance · PKR {groupPKR(review.limit)} {overLimit(review,gross)&&'— Credit exceeds the unpaid balance.'}</p>:<p>Invoice discounts are included proportionally.</p>}
 </div>
}
