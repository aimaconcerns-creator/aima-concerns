'use client'
import { useState } from 'react'

function cents(s:string) {
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(s)) return BigInt(0)
  const [a,b='']=s.split('.')
  return BigInt(a+b.padEnd(2,'0'))
}
function money(n:bigint) {
  const s=n.toString().padStart(3,'0')
  return s.slice(0,-2).replace(/\B(?=(\d{3})+(?!\d))/g,',')+'.'+s.slice(-2)
}
const blank=()=>({key:'',side:'Debit',amount:''})
type Props={
 accounts:{code:number,name:string,is_active:boolean,is_postable:boolean}[]
 funds:{id:string,name:string,account_type:string}[]|null
 periods:{month_start:string,status:string}[]
 today:string
}
export default function OpeningReview({accounts,funds,periods,today}:Props){
 const [date,setDate]=useState('2026-08-31')
 const [rows,setRows]=useState(()=>[blank(),{...blank(),side:'Credit'}])
 const options=accounts.filter(a=>a.is_active&&a.is_postable&&a.code>=1000&&a.code<4000)
 .flatMap(a=>{
   const label=a.code+' · '+a.name
   if([1100,1110].includes(a.code)) return (funds||[])
    .filter(f=>f.account_type===(a.code===1100?'Cash':'Bank'))
    .map(f=>({key:a.code+'/'+f.id,label:label+' / '+f.name}))
   return [{key:String(a.code),label}]
 })
 const validDate=!!date&&date<=today&&date>='0001-01-01'&&date.length===10
 const period=periods.find(p=>p.month_start===date.slice(0,7)+'-01')?.status
 const lines=rows.map(r=>{
   const opt=options.find(o=>o.key===r.key)
   const value=cents(r.amount)
   const issue=!opt?'Select account':rows.filter(x=>x.key===r.key).length>1?'Duplicate account':
    !value?'Enter a positive amount with up to 2 decimals':''
   return {...r,value,issue,label:opt?.label||''}
 })
 const sum=(side:string)=>lines.reduce((n,r)=>n+(r.side===side?r.value:BigInt(0)),BigInt(0))
 const d=sum('Debit'),c=sum('Credit')
 const balanced=validDate&&!lines.some(l=>l.issue)&&d===c&&d>BigInt(0)
 function edit(i:number,patch:Partial<ReturnType<typeof blank>>){
   setRows(old=>old.map((r,j)=>j===i?{...r,...patch}:r))
 }
 function save(){
   const data={format:'AIMA-opening-1',date,rows:lines.map(({key,side,amount,label})=>({key,side,amount,label}))}
   const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
   const a=document.createElement('a')
   a.href=url;a.download='AIMA-opening-'+(validDate?date:'draft')+'.json';a.click()
   setTimeout(()=>URL.revokeObjectURL(url),30000)
 }
 async function load(file:File){
   try{
    if(file.size>500000) throw Error()
    const x=JSON.parse(await file.text())
    if(x?.format!=='AIMA-opening-1'||typeof x.date!=='string'||!Array.isArray(x.rows)||
      x.rows.length<2||x.rows.length>500||x.rows.some((r:ReturnType<typeof blank>)=>
       typeof r.key!=='string'||typeof r.amount!=='string'||!['Debit','Credit'].includes(r.side))) throw Error()
    if(rows.some(r=>r.key||r.amount)&&!window.confirm('Replace the current draft?'))return
    setDate(x.date);setRows(x.rows.map(({key,amount,side}:ReturnType<typeof blank>)=>({key,amount,side})))
   }catch{window.alert('Could not read this AIMA opening draft.')}
 }
 return <details className="fin-card aima-opening">
 <style>{`
 .aima-opening{margin-bottom:20px;color:#123f43}
 .aima-opening summary{cursor:pointer;font-size:19px;font-weight:700}
 .aima-opening p{margin:12px 0;line-height:1.5}
 .aima-opening input,.aima-opening select,.aima-opening button{font:inherit;padding:9px;border:1px solid #bacfcc;background:white;color:inherit;border-radius:7px;max-width:100%;min-width:0}
 .aima-opening button{cursor:pointer}
 .aima-opening button:hover{background:#e1f3ef}
 .aima-opening .obrow{display:grid;grid-template-columns:minmax(180px,1fr) 115px 175px auto;gap:8px;margin-top:12px}
 .aima-opening .obbar{display:flex;gap:14px;flex-wrap:wrap;align-items:center;margin:14px 0}
 .aima-opening .obsum{padding:15px;background:#edf6f4;border-radius:8px}
 .aima-opening small{color:#96411d}
 @media(max-width:950px){.aima-opening .obrow{grid-template-columns:1fr 1fr}.aima-opening .obrow select:first-child{grid-column:1/-1}}
 `}</style>
 <summary>Opening Balances · Review draft</summary>
 <p>Use closing balances from the day before your first entry. This draft stays in this tab. Download it before leaving. No entries are imported or posted.</p>
 <label>As of <input type="date" value={date} max={today} onChange={e=>setDate(e.target.value)}/></label>
 {' '}{validDate?'Period status · '+(period||'Not set up'):'Choose a valid date through today.'}
 {(!funds||!['Cash','Bank'].every(t=>funds.some(f=>f.account_type===t)))&&
 <p>{!funds?'Could not load money accounts.':'Only active named cash and bank accounts can be selected.'} <a href="/accounts?section=bank" target="_blank" rel="noreferrer">Open Bank &amp; Cash in a new tab</a>. Save and reload after setup.</p>}
 {lines.map((r,i)=><div key={i}>
 <div className="obrow">
 <select aria-label={'Account '+(i+1)} value={r.key} onChange={e=>edit(i,{key:e.target.value})}>
 <option value="">Choose account</option>
 {r.key&&!r.label&&<option value={r.key}>Unavailable account</option>}
 {options.map(o=><option key={o.key} value={o.key}>{o.label}</option>)}</select>
 <select aria-label={'Side '+(i+1)} value={r.side} onChange={e=>edit(i,{side:e.target.value})}><option>Debit</option><option>Credit</option></select>
 <input aria-label={'PKR amount '+(i+1)} placeholder="PKR 0.00" inputMode="decimal" value={r.amount} onChange={e=>edit(i,{amount:e.target.value})}/>
 <button type="button" onClick={()=>rows.length>2?setRows(rows.filter((_,j)=>i!==j)):edit(i,{...blank(),side:r.side})}>{rows.length>2?'Remove':'Clear'}</button>
 </div>
 {r.issue&&<small>{r.issue}</small>}
 </div>)}
 <div className="obbar"><button type="button" disabled={rows.length>=500} onClick={()=>setRows([...rows,blank()])}>+ Add account</button></div>
 <div className="obsum" aria-live="polite">
 <strong>PKR · Debit {money(d)} · Credit {money(c)} · Difference {money(d>c?d-c:c-d)}</strong>
 <p>{balanced?'Balanced draft. Verify against source records before posting.':lines.some(l=>l.issue)||!validDate?'Check the date and highlighted rows.':'The '+(d>c?'debit':'credit')+' total is higher.'}</p>
 </div>
 <p>Check receivables, payables, inventory and wallet totals against their individual records. This review only checks the arithmetic.</p>
 <div className="obbar"><button type="button" onClick={save}>Download draft</button>
 <label>Load draft <input type="file" accept=".json" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void load(f)}}/></label></div>
 </details>
}
