'use client'

import InvoiceRef from './InvoiceRef'
import { useRef,useState } from 'react'
import { useRouter } from 'next/navigation'

import { searchSalesParties } from './sales-actions'

import {
  findPurchase,
  postPurchase,
  type PurchaseLine,
  type PurchaseRecord,
} from './purchase-actions'

import { SeatCredit, quote, clean, groupPKR, overLimit } from './SeatCredit'
import './sales-invoices.css'

const categories = [
  'Airline Ticket',
  'Visa Services',
  'Ground Package',
  'Umrah Package',
  'Ziyarat Package',
  'Hotel Reservation',
  'Transportation',
  'Group Tour',
]

const blank = ():PurchaseLine => ({
  description:'',
  category:'',
  quantity:'1',
  unit_cost:'',
})

function amount(line:PurchaseLine) {

  if (!/^\d{1,5}$/.test(line.quantity) ||
      !/^\d{1,12}(\.\d{1,2})?$/.test(line.unit_cost))
    return BigInt(0)

  const [whole,decimal=''] = line.unit_cost.split('.')

  return BigInt(line.quantity) * (
    BigInt(whole)*BigInt(100) +
    BigInt(decimal.padEnd(2,'0'))
  )
}

function money(value:bigint) {

  return (value/BigInt(100)).toLocaleString('en-PK')
    + '.' +
    (value%BigInt(100)).toString().padStart(2,'0')
}

export default function PurchaseEditor({
  mode,today,records,
}: {
  mode:'PI'|'PR'
  today:string
  records:PurchaseRecord[]
}) {

  const router = useRouter()

  const [lines,setLines] = useState([blank()])

  const [date,setDate] = useState(today)

  const [reference,setReference] = useState('')

  const [query,setQuery] = useState('')

  const [parties,setParties] = useState<
    {id:string;name:string}[]
  >([])

  const [supplier,setSupplier] = useState<
    {id:string;name:string}|null
  >(null)

  const [originalNumber,setOriginalNumber] = useState('')

  const [original,setOriginal] =
    useState<PurchaseRecord|null>(null)

  const [units,setUnits]=useState<string[]>([])
  const [rates,setRates]=useState<string[]>([])
  const gross=quote(original?.review,units,rates)
  function editCredit(i:number,key:'qty'|'price',value:string){
    const set=key==='qty'?setUnits:setRates
    set(prev=>{const next=prev.slice();next[i]=value;return next})
    setConfirmed(false)
  }
  const [reason,setReason] = useState('')

  const [confirmed,setConfirmed] = useState(false)

  const [busy,setBusy] = useState(false)

  const [uncertain,setUncertain] = useState(false)

  const [notice,setNotice] = useState('')

  const [filter,setFilter] = useState('')

  const lock = useRef(false)

  const request = useRef('')

  const total = lines.reduce(
    (s,l)=>s+amount(l),BigInt(0)
  )

  const valid =
    (mode==='PR'||confirmed) &&
    date !== '' &&
    date <= today &&
    reference.trim().length > 0 &&
    (
      mode === 'PI'
      ? supplier !== null &&
        total > BigInt(0) &&
        total <= BigInt('999999999999999999') &&
        lines.every(l =>
          l.description.trim() &&
          categories.includes(l.category) &&
          amount(l)>BigInt(0)
        )
      : original !== null && !!original.review && !!gross && !overLimit(original.review,gross) &&
        date >= original.document_date &&
        reason.trim().length >= 3
    )

  function edit(index:number,patch:Partial<PurchaseLine>) {

    setLines(old=>old.map((l,i)=>
      i===index ? {...l,...patch}:l
    ))

    setConfirmed(false)
  }

  async function searchSupplier() {

    if(lock.current) return

    lock.current=true
    setBusy(true)
    setSupplier(null)
    setConfirmed(false)

    try {

      const result=await searchSalesParties(query,0)

      if(result.ok) {
        setParties(result.parties)
        setNotice(
          result.parties.length===50
            ? 'First 50 results. Refine search if necessary.'
            : `${result.parties.length} accounts found.`
        )
      } else setNotice(result.message)

    } catch {
      setNotice('Supplier search failed.')
    } finally {
      lock.current=false
      setBusy(false)
    }
  }

  async function searchOriginal() {

    if(lock.current) return

    lock.current=true
    setBusy(true)
    setOriginal(null)
    setConfirmed(false)

    try {

      const result=await findPurchase(originalNumber)

      setOriginal(result)
      setUnits([]);setRates([])
      setReason('');setReference('');request.current=''

      setNotice(result
        ? 'Purchase loaded. Enter the quantity and supplier credit per unit.'
        : 'Purchase not found or already returned.')

    } catch {
      setNotice('Purchase search failed.')
    } finally {
      lock.current=false
      setBusy(false)
    }
  }

  async function post() {

    if(!valid || lock.current) return

    if(!window.confirm(
      mode==='PR'?'Post PKR '+groupPKR(gross)+' credit to '+original!.supplier_name+' against '+original!.document_number+'?':'Post this permanent accounting transaction?'
    )) return

    lock.current=true
    setBusy(true)

    request.current ||= crypto.randomUUID()

    try {

      const result=await postPurchase({
        id:request.current,
        type:mode,
        date,
        supplier:mode==='PI'?supplier!.id:null,
        reference,
        lines:mode==='PI'?lines:[],
        gross,rates:original?.review?.rows.map((_,i)=>Number(units[i]||0)?clean(rates[i]||''):'0'),
        units:original?.review?.rows.map((_,i)=>Number(units[i]||0)),
        original:mode==='PR'?original!.id:null,
        reason:mode==='PR'?reason:null,
        confirm:mode==='PR'||confirmed,
      })

      if(result.ok) {

        setNotice(result.number+' posted successfully.'+(mode==='PR'?' PKR '+groupPKR(gross)+' credited to '+original!.supplier_name+'.':''))

        request.current=''

        setUncertain(false)
        setConfirmed(false)
        setLines([blank()])
        setReference('')
        setSupplier(null)
        setOriginal(null)
        setOriginalNumber('')
        setReason('')

        router.refresh()

      } else {
        setNotice(result.message)
      }

    } catch {

      setUncertain(true)

      setNotice(
        'Posting result uncertain. Retry the same transaction without changing its details.'
      )

    } finally {
      lock.current=false
      setBusy(false)
    }
  }

  return (
    <div className="si">

      <section className="fin-card">

        <h2>
          {mode==='PI'
            ?'New Purchase Invoice'
            :'Purchase Return · Quantity & Credit'}
        </h2>

        <p>Internal accounting · PKR</p>

        {notice && <p role="status"
          className="si-notice">{notice}</p>}

        <fieldset disabled={busy||uncertain}>

          {mode==='PI' ? (

            <>

            <label>Supplier Account</label>

            <div className="si-category-form">

              <input value={query}
                maxLength={200}
                placeholder="Search supplier or airline account"
                onChange={e=>setQuery(e.target.value)}/>

              <button onClick={searchSupplier}>
                Search
              </button>

            </div>

            <div className="si-party-results">

              {parties.map(p=>(
                <button key={p.id}
                  className="si-secondary"
                  onClick={()=>{
                    setSupplier(p)
                    setConfirmed(false)
                  }}>
                  {p.name}
                </button>
              ))}

            </div>

            {supplier && (
              <p className="si-notice">
                Selected supplier: <strong>{supplier.name}</strong>
              </p>
            )}

            </>

          ) : (

            <>

            <label>Original Purchase Number</label>

            <div className="si-category-form">

              <input value={originalNumber}
                placeholder="PI-000001"
                onChange={e=>{setOriginalNumber(e.target.value);setOriginal(null);setConfirmed(false)}}/>

              <button onClick={searchOriginal}>
                Find Purchase
              </button>

            </div>

            {original && (
              <div className="si-notice">

                <strong>{original.document_number}</strong>

                <p>Supplier: {original.supplier_name}</p>

                <p>Original purchase · PKR {groupPKR(original.total)}</p>
                {original.review&&<SeatCredit review={original.review} units={units} rates={rates} edit={editCredit}/>}

              </div>
            )}

            </>

          )}

          <div className="si-fields"
            style={{marginTop:20}}>

            <label>
              Date
              <input type="date"
                value={date}
                max={today}
                min={original?.document_date}
                onChange={e=>{
                  setDate(e.target.value)
                  setConfirmed(false)
                }}/>
            </label>

            <label>
              Supplier {mode==='PI'?'Invoice':'Credit Note'} No.
              <input value={reference}
                maxLength={150}
                onChange={e=>{
                  setReference(e.target.value)
                  setConfirmed(false)
                }}/>
            </label>

          </div>

          {mode==='PI' ? (

            <>

            <div className="si-table">

              <table>

                <thead>

                  <tr>
                    <th>S.No.</th>
                    <th>Description</th>
                    <th>Service Category</th>
                    <th>Qty</th>
                    <th>Unit Cost</th>
                    <th>Amount</th>
                    <th></th>
                  </tr>

                </thead>

                <tbody>

                  {lines.map((l,i)=>(

                    <tr key={i}>

                      <td>{i+1}</td>

                      <td>
                        <textarea
                          maxLength={500}
                          value={l.description}
                          onChange={e=>edit(i,{
                            description:e.target.value
                          })}/>
                      </td>

                      <td>
                        <select value={l.category}
                          onChange={e=>edit(i,{
                            category:e.target.value
                          })}>
                          <option value="">Select</option>
                          {categories.map(c=>(
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </td>

                      <td>
                        <input
                          inputMode="numeric"
                          value={l.quantity}
                          onChange={e=>edit(i,{
                            quantity:e.target.value
                          })}/>
                      </td>

                      <td>
                        <input
                          inputMode="decimal"
                          value={l.unit_cost}
                          onChange={e=>edit(i,{
                            unit_cost:e.target.value
                          })}/>
                      </td>

                      <td>{money(amount(l))}</td>

                      <td>
                        <button
                          disabled={lines.length===1}
                          onClick={()=>{
                            setLines(old=>old.filter(
                              (_,n)=>n!==i
                            ))
                            setConfirmed(false)
                          }}>×</button>
                      </td>

                    </tr>

                  ))}

                </tbody>

              </table>

            </div>

            <button
              disabled={lines.length>=100}
              onClick={()=>{
                setLines(old=>[...old,blank()])
                setConfirmed(false)
              }}>
              + Add Purchase Line
            </button>

            <div className="si-totals">
              <div className="si-grand-total">
                <span>Total Purchase</span>
                <strong>PKR {money(total)}</strong>
              </div>
            </div>

            </>

          ) : (

            <label style={{marginTop:20}}>

              Return Reason

              <textarea
                maxLength={500}
                value={reason}
                onChange={e=>{
                  setReason(e.target.value)
                  setConfirmed(false)
                }}/>

            </label>

          )}

          {mode==='PI'&&<label className="si-post-confirm">

            <input type="checkbox"
              checked={confirmed}
              onChange={e=>setConfirmed(e.target.checked)}/>

            <span>
              {mode==='PI'
                ?'I confirm this is a new unpaid supplier invoice for services already consumed, not inventory, an advance or a previously recorded purchase.'
                :'The supplier approved this credit against the unpaid balance. No cash refund has occurred.'}
            </span>

          </label>}

        </fieldset>

        <div className="si-buttons">

          {mode==='PR'&&notice&&<span role="status">{notice}</span>}
          <button disabled={!valid||busy}
            onClick={post}>

            {busy?'Processing...':
              uncertain?'Retry Same Transaction':
              mode==='PI'
                ?'Post Purchase Invoice'
                :'Post Purchase Return'}

          </button>

        </div>

      </section>

      <section className="fin-card">

        <h2>
          {mode==='PI'
            ?'Purchase Invoice Register'
            :'Purchase Return Register'}
        </h2>

        <p>Latest 50 transactions</p>

        <input
          placeholder="Search number or supplier"
          value={filter}
          onChange={e=>setFilter(e.target.value)}/>

        <div className="si-table">

          <table>

            <thead>

              <tr>
                <th>Number</th>
                <th>Date</th>
                <th>Supplier</th>
                <th>Supplier Ref.</th>
                <th>Amount (PKR)</th>
              </tr>

            </thead>

            <tbody>

              {records.filter(r=>
                `${r.document_number} ${r.supplier_name} ${r.supplier_reference}`
                  .toLowerCase().includes(filter.toLowerCase())
              ).map(r=>(

                <tr key={r.id}>

                  <td>{r.document_number} {mode==='PI'&&<a style={{display:"inline-block",padding:"4px 10px",borderRadius:6,background:"#e4f4f1",color:"#10675e",fontWeight:700}} href={"/accounts/edit-invoice?n="+encodeURIComponent(r.document_number)}>Edit</a>} <InvoiceRef value={r.document_number} compact/></td>
                  <td>{r.document_date}</td>
                  <td>{r.supplier_name}{mode==='PR'&&r.lines.map((l,i)=><div key={i}>{l.quantity} × {l.description}</div>)}</td>
                  <td>{r.supplier_reference}</td>
                  <td>{r.total}</td>

                </tr>

              ))}

              {!records.length && (
                <tr>
                  <td colSpan={5}>No transactions recorded.</td>
                </tr>
              )}

            </tbody>

          </table>

        </div>

      </section>

    </div>
  )
}
