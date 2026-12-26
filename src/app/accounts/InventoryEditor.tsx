'use client'

import {useRef,useState} from 'react'
import {useRouter} from 'next/navigation'
import PartyAutocomplete,{
  type SelectedParty
} from './PartyAutocomplete'

import {
  postInventory,type InventoryInput
} from './inventory-actions'

import './party-ledgers.css'
import './party-profile.css'

type Batch={
  id:string
  batch_reference:string
  airline:string
  route:string
  departure_date:string
  purchase_number:string
  supplier_name:string
  purchased_quantity:number
  sold_quantity:number
  written_off_quantity:number
  remaining_quantity:number
  unit_cost:string
  inventory_value:string
}

type Movement={
  id:string
  movement_number:string
  movement_type:string
  movement_date:string
  batch_id:string
  quantity:number
  total_cost:string
  reference:string
}

function money(value:string){

  const [whole,decimal='']=String(value).split('.')

  return whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')
    +'.'+decimal.padEnd(2,'0')
}

export default function InventoryEditor({
  today,batches,movements
}:{
  today:string
  batches:Batch[]
  movements:Movement[]
}){

  const router=useRouter()

  const [mode,setMode]=useState<InventoryInput['mode']>('Purchase')
  const [supplier,setSupplier]=useState<SelectedParty|null>(null)
  const [query,setQuery]=useState('')
  const [supplierReference,setSupplierReference]=useState('')
  const [batchReference,setBatchReference]=useState('')
  const [airline,setAirline]=useState('')
  const [route,setRoute]=useState('')
  const [date,setDate]=useState(today)
  const [departure,setDeparture]=useState(today)
  const [quantity,setQuantity]=useState('1')
  const [unitCost,setUnitCost]=useState('')
  const [batch,setBatch]=useState('')
  const [invoice,setInvoice]=useState('')
  const [reference,setReference]=useState('')
  const [busy,setBusy]=useState(false)
  const [uncertain,setUncertain]=useState(false)
  const [notice,setNotice]=useState('')
  const [confirmed,setConfirmed]=useState(false)

  const lock=useRef(false)
  const pending=useRef<InventoryInput|null>(null)

  const chosen=batches.find(b=>b.id===batch)
  const qty=Number(quantity)

  const valid=confirmed&&!!date&&date<=today&&
    /^\d{1,5}$/.test(quantity)&&qty>0&&
    (mode==='Purchase'
      ?!!supplier&&
       !!supplierReference.trim()&&
       batchReference.trim().length>=2&&
       airline.trim().length>=2&&
       route.trim().length>=3&&
       departure>=date&&
       /^\d{1,12}(\.\d{1,2})?$/.test(unitCost)&&
       Number(unitCost)>0
      :!!chosen&&qty<=chosen.remaining_quantity&&
       reference.trim().length>=3&&
       (mode==='Write Off'||!!invoice.trim())
    )

  async function post(){

    if(lock.current||(!valid&&!pending.current))return

    if(!window.confirm(
      'Confirm the inventory transaction is genuine and has not already been recorded.'
    ))return

    lock.current=true
    setBusy(true)

    pending.current??={
      id:crypto.randomUUID(),mode,
      supplier:supplier?.id||'',
      supplierReference,batchReference,
      airline,route,date,departure,
      quantity:qty,unitCost,batch,invoice,reference
    }

    try{

      const result=await postInventory(pending.current)

      if(result.ok){
        setNotice(result.number+' posted successfully.')
        pending.current=null
        setUncertain(false)
        setConfirmed(false)
        setQuantity('1')
        setSupplierReference('')
        setBatchReference('')
        setInvoice('')
        setReference('')
        router.refresh()
      }else{
        setNotice(result.message)
        setUncertain(result.uncertain)
        if(!result.uncertain)pending.current=null
      }

    }catch{
      setUncertain(true)
      setNotice('Posting uncertain. Retry the same transaction.')
    }finally{
      lock.current=false
      setBusy(false)
    }
  }

  return <div className="party-workspace party-profile">

    <section className="fin-card">

      <h2>Airline Seat Inventory</h2>

      <p>Financial stock register · PKR</p>

      <div className="party-profile-buttons">
        {(['Purchase','Sold','Write Off'] as const).map(m=>
          <button key={m}
            disabled={busy||uncertain}
            className={mode===m?'':'party-profile-secondary'}
            onClick={()=>{
              setMode(m)
              setConfirmed(false)
              setNotice('')
              setQuantity('1')
            }}>
            {m==='Purchase'?'Procure Seats':
             m==='Sold'?'Allocate Sold Seats':'Write Off Seats'}
          </button>
        )}
      </div>

      {notice&&<p role="status"
        className="party-profile-notice">{notice}</p>}

      <fieldset disabled={busy||uncertain}
        onChange={()=>setConfirmed(false)}>

        <div className="party-profile-grid">

          {mode==='Purchase'?<>

            <div>
              <label>Supplier Account</label>
              <PartyAutocomplete
                value={query}
                selected={supplier}
                onChange={v=>{
                  setQuery(v)
                  setSupplier(null)
                  setConfirmed(false)
                }}
                onSelect={p=>{
                  setSupplier(p)
                  setQuery(p.name)
                  setConfirmed(false)
                }}
              />
            </div>

            <label>Supplier Invoice Reference
              <input maxLength={150} value={supplierReference}
                onChange={e=>setSupplierReference(e.target.value)}/>
            </label>

            <label>Group / Batch Reference
              <input maxLength={150} value={batchReference}
                onChange={e=>setBatchReference(e.target.value)}/>
            </label>

            <label>Airline
              <input maxLength={100} value={airline}
                onChange={e=>setAirline(e.target.value)}/>
            </label>

            <label>Route
              <input maxLength={100} value={route}
                placeholder="LHE-BGW"
                onChange={e=>setRoute(e.target.value)}/>
            </label>

            <label>Departure Date
              <input type="date" min={date} value={departure}
                onChange={e=>setDeparture(e.target.value)}/>
            </label>

            <label>Purchase Cost per Seat (PKR)
              <input inputMode="decimal" value={unitCost}
                onChange={e=>setUnitCost(e.target.value)}/>
            </label>

          </>:<>

            <label>Inventory Batch
              <select value={batch}
                onChange={e=>setBatch(e.target.value)}>
                <option value="">Select batch</option>
                {batches.filter(b=>b.remaining_quantity>0).map(b=>
                  <option key={b.id} value={b.id}>
                    {b.batch_reference} · {b.route}
                    {' · '+b.remaining_quantity+' seats'}
                  </option>
                )}
              </select>
            </label>

            {mode==='Sold'&&<label>Issued Sales Invoice
              <input value={invoice} placeholder="SI-000001"
                onChange={e=>setInvoice(e.target.value)}/>
              <small>Use the original sales invoice date.</small>
            </label>}

            <label>Supporting Reference / Reason
              <input maxLength={150} value={reference}
                onChange={e=>setReference(e.target.value)}/>
            </label>

          </>}

          <label>Transaction Date
            <input type="date" max={today} value={date}
              onChange={e=>setDate(e.target.value)}/>
          </label>

          <label>Number of Seats
            <input inputMode="numeric" maxLength={5}
              value={quantity}
              onChange={e=>setQuantity(e.target.value)}/>
          </label>

        </div>

        {mode!=='Purchase'&&chosen&&
          <p>Cost per seat: PKR {money(chosen.unit_cost)}</p>
        }

      </fieldset>

      <label style={{display:'flex',alignItems:'center',gap:10}}>
        <input type="checkbox"
          style={{width:'auto'}}
          disabled={busy||uncertain}
          checked={confirmed}
          onChange={e=>setConfirmed(e.target.checked)}/>
        {mode==='Purchase'
          ?'Confirmed new unpaid inventory purchase, not an advance or previously posted purchase.'
          :mode==='Sold'
            ?'Confirmed these seats belong to the specified invoice and their cost has not already been recorded.'
            :'Confirmed these seats are genuinely unrecoverable and have no remaining value.'}
      </label>

      <button disabled={busy||(!valid&&!uncertain)}
        onClick={post}>
        {busy?'Posting...':
         uncertain?'Retry Same Transaction':'Post Inventory Transaction'}
      </button>

    </section>

    <section className="fin-card">

      <h2>Inventory Batch Register</h2>
      <p>Up to 100 batches, ordered by remaining quantity.</p>

      <div className="party-table">
        <table>
          <thead><tr>
            {['Batch','Airline / Route','Departure','Purchase Invoice',
              'Supplier','Purchased','Sold','Written Off','Returned','Remaining',
              'Unit Cost','Stock Value'].map(h=><th key={h}>{h}</th>)}
          </tr></thead>
          <tbody>
            {batches.map(b=><tr key={b.id}>
              <td>{b.batch_reference}</td>
              <td>{b.airline} · {b.route}</td>
              <td>{b.departure_date}</td>
              <td>{b.purchase_number}</td>
              <td>{b.supplier_name}</td>
              <td>{b.purchased_quantity}</td>
              <td>{b.sold_quantity}</td>
              <td>{b.written_off_quantity}</td>
              <td>{b.purchased_quantity-b.sold_quantity-b.written_off_quantity-b.remaining_quantity}</td>
              <td>{b.remaining_quantity}</td>
              <td>{money(b.unit_cost)}</td>
              <td className="party-balance">{money(b.inventory_value)}</td>
            </tr>)}
            {!batches.length&&<tr>
              <td colSpan={12}>No inventory batches recorded.</td>
            </tr>}
          </tbody>
        </table>
      </div>

    </section>

    <section className="fin-card">

      <h2>Inventory Movement History</h2>
      <p>Latest 50 movements.</p>

      <div className="party-table">
        <table>
          <thead><tr>
            {['Movement','Date','Type','Batch','Seats','Cost (PKR)',
              'Reference'].map(h=><th key={h}>{h}</th>)}
          </tr></thead>
          <tbody>
            {movements.map(m=><tr key={m.id}>
              <td>{m.movement_number}</td>
              <td>{m.movement_date}</td>
              <td>{m.movement_type}</td>
              <td>{batches.find(b=>b.id===m.batch_id)?.batch_reference
                ||m.batch_id}</td>
              <td>{m.quantity}</td>
              <td>{money(m.total_cost)}</td>
              <td>{m.reference}</td>
            </tr>)}
            {!movements.length&&<tr>
              <td colSpan={7}>No inventory movements recorded.</td>
            </tr>}
          </tbody>
        </table>
      </div>

    </section>

  </div>
}
