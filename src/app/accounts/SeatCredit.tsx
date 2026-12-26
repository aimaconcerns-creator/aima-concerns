export type ReturnReview={limit:string;rows:{description:string;category:string;quantity:number;rate:string;available:number;used:number}[]}
export function clean(s:string){
 const t=s.trim()
 return /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t)?t.replace(/,/g,''):t
}
function cents(s:string){
 const t=clean(s)
 if(!/^\d{1,16}(\.\d{1,2})?$/.test(t))return BigInt(-1)
 const [a,b='']=t.split('.')
 return BigInt(a+b.padEnd(2,'0'))
}
function decimal(n:bigint){
 const s=n.toString().padStart(3,'0')
 return s.slice(0,-2)+'.'+s.slice(-2)
}
export function groupPKR(s:string){
 const [w,f='']=s.split('.')
 return w.replace(/\B(?=(\d{3})+(?!\d))/g,',')+'.'+f.padEnd(2,'0').slice(0,2)
}
export function quote(review:ReturnReview|undefined,units:string[],rates:string[]){
 let sum=BigInt(0)
 if(!review)return ''
 for(let i=0;i<review.rows.length;i++){
  const row=review.rows[i],text=units[i]||'0',qty=Number(text)
  if(!/^\d{1,5}$/.test(text)||qty>row.available)return ''
  if(!qty)continue
  const price=cents(rates[i]||'')
  if(price<=BigInt(0)||price>cents(row.rate))return ''
  sum+=BigInt(qty)*price
 }
 return sum>BigInt(0)?decimal(sum):''
}
export function overLimit(r:ReturnReview,s:string){return cents(s)>cents(r.limit)}
export function SeatCredit({review,units,rates,edit}:{review:ReturnReview;units:string[];rates:string[];edit:(i:number,key:'qty'|'price',value:string)=>void}){
 const gross=quote(review,units,rates)
 return <div style={{marginTop:14,color:'#173f45'}}>
 {review.rows.map((row,i)=>{
 const seat=['Airline Ticket','Airline Seat Inventory'].includes(row.category)
 const unit=seat?'seat':'unit',text=units[i]||'',qty=Number(text),rate=rates[i]||''
 const ok=/^\d{1,5}$/.test(text)&&qty<=row.available
 const line=quote({...review,rows:[row]},[text],[rate])
 return <div key={i} style={{background:'white',padding:18,borderRadius:10,marginBottom:12}}>
 <strong>{row.description}</strong>
 <p>{row.quantity} {unit}s purchased × PKR {groupPKR(row.rate)} · {row.used} already returned · {row.available} available</p>
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))',gap:16}}>
 <label>How many {unit}s are you returning?
 <input inputMode="numeric" disabled={row.available<1} placeholder="0" value={text} onChange={e=>edit(i,'qty',e.target.value)}/></label>
 <label>Return amount per {unit} (PKR)
 <input inputMode="decimal" disabled={!ok||qty===0} placeholder="Enter approved rate" value={rate} onChange={e=>edit(i,'price',e.target.value)}/></label>
 </div>
 {text&&!ok&&<p role="alert">Enter a whole quantity up to {row.available}.</p>}
 {ok&&qty>0&&<p><b>{row.available-qty} {unit}s left</b> · {line?qty+' × PKR '+groupPKR(clean(rate))+' = PKR '+groupPKR(line):'Enter a positive rate up to PKR '+groupPKR(row.rate)}</p>}
 </div>})}
 <div style={{display:'flex',justifyContent:'space-between',gap:14,flexWrap:'wrap',padding:'14px 0',borderTop:'2px solid #b99555'}}>
 <span>Supplier ledger credit</span><strong style={{fontSize:22}}>PKR {groupPKR(gross||'0')}</strong></div>
 <small>Unpaid on this invoice · PKR {groupPKR(review.limit)}</small>
 {gross&&overLimit(review,gross)&&<p role="alert">Credit exceeds the unpaid balance. Do not post a second credit.</p>}
 </div>
}
