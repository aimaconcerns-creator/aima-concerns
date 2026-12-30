'use client'

import InvoiceRef from './InvoiceRef'
import { useRef,useState } from 'react'
import PartyAutocomplete, {type SelectedParty} from './PartyAutocomplete'
import { useRouter } from 'next/navigation'

import {
  openPartyInvoices,findSettlementInvoice,
  postSettlementVoucher,
  type SettlementInvoice,
  type VoucherInput,
  type VoucherRecord,
} from './settlement-actions'

import './sales-invoices.css'
import './settlements.css'

function cents(value:string):bigint|null {

  if (!/^\d{1,16}(\.\d{1,2})?$/.test(value))
    return null

  const [whole,decimal='']=value.split('.')

  return BigInt(whole)*BigInt(100)
    +BigInt(decimal.padEnd(2,'0'))
}

function money(value:string) {

  const [whole,decimal='']=value.split('.')

  return whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')
    +'.'+decimal.padEnd(2,'0')
}

function formatCents(value:bigint) {

  return money(
    (value/BigInt(100)).toString()+'.'+
    (value%BigInt(100)).toString().padStart(2,'0')
  )
}

export default function SettlementEditor({
  mode,today,records,accounts,
}:{
  mode:'RV'|'PV'
  today:string
  records:VoucherRecord[]
  accounts:{id:string;name:string;account_type:string}[]
}) {

  const router=useRouter()

  const [byParty,setByParty]=useState(true)
  const [rows,setRows]=useState<Awaited<ReturnType<typeof openPartyInvoices>>>([])
  const [page,setPage]=useState(0)
  const [loaded,setLoaded]=useState(false)
  const [direct,setDirect]=useState(false)
  const [party,setParty]=useState<SelectedParty|null>(null)
  const [query,setQuery]=useState('')
  const [number,setNumber]=useState('')
  const [invoice,setInvoice]=useState<SettlementInvoice|null>(null)
  const [date,setDate]=useState(today)
  const [amount,setAmount]=useState('')
  const [method,setMethod]=useState<'Cash'|'Bank'>('Cash')
  const [reference,setReference]=useState('')
  const [account,setAccount]=useState('')
  const [busy,setBusy]=useState(false)
  const [uncertain,setUncertain]=useState(false)
  const [notice,setNotice]=useState('')
  const [filter,setFilter]=useState('')

  const lock=useRef(false)
  const pending=useRef<VoucherInput|null>(null)

  const entered=cents(amount)

  const outstanding=cents(invoice?.outstanding??'0')

  const valid=
    (direct ? !!party : !!invoice) &&
    !!account &&
    accounts.some(a=>a.id===account&&a.account_type===method) &&
    entered!==null &&
    outstanding!==null &&
    entered>BigInt(0) &&
    (direct || (invoice!==null && entered<=outstanding && date>=invoice.date)) &&
    date.length===10 &&
    date<=today &&
    reference.trim().length>0

  function resetTarget(){
    setInvoice(null);setDirect(false);setAmount('');setNotice('')
    setReference('');pending.current=null
  }
  async function list(p:SelectedParty,index:number){
    if(lock.current||uncertain)return
    lock.current=true;setBusy(true);resetTarget()
    setParty(p);setQuery(p.name);setLoaded(false);setRows([])
    try{
      const items=await openPartyInvoices(mode,p.id,index)
      setRows(items);setPage(index);setLoaded(true)
    }catch{setNotice('Unable to load unpaid invoices. Please retry.')}
    finally{lock.current=false;setBusy(false)}
  }
  async function find(selectedNumber=number,expectedId?:string) {

    if(lock.current||uncertain) return

    lock.current=true
    setBusy(true)
    setInvoice(null);setDirect(false);setReference('')
    setAmount('')
    setNotice('')
    pending.current=null

    try {

      const result=await findSettlementInvoice(mode,selectedNumber)

      if(result.ok) {

        if(expectedId&&result.invoice.id!==expectedId){
          setNotice('Invoice changed. Reload the party.');return
        }
        setInvoice(result.invoice)

        setAmount(result.invoice.outstanding)

        setNotice('Invoice loaded successfully.')

      } else setNotice(result.message)

    } catch {

      setNotice('Invoice search failed.')

    } finally {

      lock.current=false
      setBusy(false)

    }
  }

  async function post() {

    if(lock.current||!valid) return

    if(!window.confirm(
      (mode==='RV'?'Receipt from ':'Payment to ')+(direct?party?.name:invoice?.party)+
      ' · PKR '+money(amount)+' · '+date+' · '+accounts.find(a=>a.id===account)?.name+
      (direct?' · On account. Credit applies to oldest balances first.':' · '+invoice?.number)+
      ' Confirm the money has moved and post permanently?'
    )) return

    lock.current=true
    setBusy(true)

    pending.current ??= {
      id:crypto.randomUUID(),
      type:mode,
      invoice:invoice?.id??'',
      partyId:direct?party?.id:undefined,
      date,
      method,
      account,
      reference,
      amount,
    }

    try {

      const result=await postSettlementVoucher(
        pending.current
      )

      if(result.ok) {

        setNotice(result.number+' posted successfully.')

        pending.current=null

        setUncertain(false)
        setParty(null);setQuery('');setLoaded(false);setRows([]);setDirect(false)
        setNumber('')
        setInvoice(null)
        setAmount('')
        setReference('')

        router.refresh()

      } else {

        setNotice(result.message)
        setUncertain(result.uncertain)

        if(!result.uncertain)
          pending.current=null

      }

    } catch {

      setUncertain(true)

      setNotice(
        'Posting result uncertain. Retry the same voucher without changing its details.'
      )

    } finally {

      lock.current=false
      setBusy(false)

    }
  }

  const filtered=records.filter(r=>
    `${r.voucher_number} ${r.invoice_number} ${r.party_name} ${r.transaction_reference}`
      .toLowerCase().includes(filter.toLowerCase())
  )

  return (
    <div className="si">

      <section className="fin-card">

        <h2>
          {mode==='RV'
            ?'New Receipt Voucher'
            :'New Payment Voucher'}
        </h2>

        <p>
          {mode==='RV'
            ?'Record a customer collection.'
            :'Record a supplier payment.'}
        </p>

        {notice && (
          <p className="si-notice" role="status">
            {notice}
          </p>
        )}

        <fieldset disabled={busy||uncertain}>

          <p>Voucher number · {mode} series, assigned automatically on posting</p>
          <label>Find by
            <select value={byParty?'party':'invoice'} onChange={e=>{
              resetTarget();setByParty(e.target.value==='party')
              setParty(null);setQuery('');setNumber('');setLoaded(false);setRows([])
            }}>
              <option value="party">Party name</option>
              <option value="invoice">Invoice number</option>
            </select>
          </label>
          {byParty ? <>
            <p>{mode==='RV'?'Received from · Receivables':'Paid to · Payables'}</p>
            <PartyAutocomplete selected={party} value={query} disabled={busy||uncertain}
              onChange={s=>{resetTarget();setQuery(s);setParty(null);setLoaded(false);setRows([])}}
              onSelect={p=>void list(p,0)}/>
            {party && !loaded && (busy?<p>Loading invoices…</p>:
              <button type="button" onClick={()=>list(party,0)}>Retry invoice list</button>)}
            {party && loaded && <>
              <p>{rows.length?'Unpaid invoices · Oldest first':'No unpaid invoices on this page.'}</p>
              {rows.length>0 && <div className="si-table"><table>
                <thead><tr><th>Date</th><th>Invoice</th><th>Due (PKR)</th><th>Apply to</th></tr></thead>
                <tbody>{rows.slice(0,20).map(r=><tr key={r.invoice_id}>
                  <td>{r.invoice_date}</td><td><InvoiceRef value={r.invoice_number}/></td>
                  <td>{money(String(r.outstanding))}</td>
                  <td><button type="button" disabled={busy||uncertain}
                    onClick={()=>find(r.invoice_number,r.invoice_id)}>
                    {invoice?.id===r.invoice_id?'Selected':'Select'}</button></td>
                </tr>)}</tbody></table></div>}
              {page>0&&<button type="button" onClick={()=>list(party,page-1)}>Previous</button>}
              {rows.length>20&&<button type="button" onClick={()=>list(party,page+1)}>Next</button>}
              <p>For a payment without an invoice, use On account. On-account credits reduce the oldest open balances before automatic offsets.</p>
              <button type="button" onClick={()=>{resetTarget();setDirect(true)}}>
                {direct?'On account selected':'Choose On account'}</button>
              {direct&&<p>On account · {party.name} · No direct invoice link</p>}
            </>}
          </> : <>
          <label>Original Invoice Number</label>

          <div className="si-category-form">

            <input
              value={number}
              placeholder={mode==='RV'
                ?'SI-000001':'PI-000001'}
              onChange={e=>{
                setNumber(e.target.value)
                setInvoice(null)
                pending.current=null
              }}
            />

            <button
              disabled={!number.trim()}
              onClick={()=>find()}>
              Find Invoice
            </button>

          </div>

          </>}
          {(direct?party:invoice) && (
            <>
            {invoice && (

            <div className="settlement-summary">

              <h3>{invoice.number}</h3>

              <p>Party: {invoice.party}</p>

              <p>Invoice Date: {invoice.date}</p>

              <div>
                <span>Original invoice</span>
                <strong>PKR {money(invoice.total)}</strong>
              </div>

              <div>
                <span>Returns / Credits</span>
                <strong>PKR {money(invoice.returned)}</strong>
              </div>

              {(() => {
                type AIMA19dBreakdown = {voucher_amount?: string, on_account_amount?: string, offset_amount?: string}
                const parts = invoice as typeof invoice & AIMA19dBreakdown
                if (parts.on_account_amount == null || parts.offset_amount == null || parts.voucher_amount == null)
                  return <div><span>Total settled including offsets</span><strong>PKR {money(invoice.settled)}</strong></div>
                return <>
                  <div><span>Linked vouchers</span><strong>PKR {money(parts.voucher_amount)}</strong></div>
                  <div><span>On-account credit</span><strong>PKR {money(parts.on_account_amount)}</strong></div>
                  <div><span>Automatic invoice offset</span><strong>PKR {money(parts.offset_amount)}</strong></div>
                </>
              })()}

              <div className="settlement-outstanding">
                <span>Outstanding</span>
                <strong>
                  PKR {money(invoice.outstanding)}
                </strong>
              </div>

            </div>

            )}
            <div className="si-fields">

              <label>
                Voucher Date

                <input type="date"
                  min={invoice?.date}
                  max={today}
                  value={date}
                  onChange={e=>setDate(e.target.value)}/>
              </label>

              <label>
                Payment Method

                <select value={method}
                  onChange={e=>{
                    setMethod(
                      e.target.value==='Bank'?'Bank':'Cash'
                    )
                    setAccount('')
                  }}>
                  <option value="Cash">Cash</option>
                  <option value="Bank">Bank Transfer</option>
                </select>
              </label>

              <label>

                Bank / Cash Account

                <select
                  value={account}
                  onChange={e=>setAccount(e.target.value)}>

                  <option value="">Select account</option>

                  {accounts.filter(a=>a.account_type===method)
                    .map(a=>(
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}

                </select>

              </label>

              <label>
                Amount (PKR)

                <input
                  inputMode="decimal"
                  value={amount}
                  onChange={e=>setAmount(e.target.value)}/>
              </label>

              <label>
                Transaction Reference (separate from voucher number)

                <input
                  maxLength={150}
                  placeholder={method==='Bank'
                    ?'Bank transaction ID'
                    :'Unique cash receipt reference'}
                  value={reference}
                  onChange={e=>setReference(e.target.value)}/>
              </label>

            </div>

            {invoice && <button
              onClick={()=>setAmount(invoice.outstanding)}>
              Settle Full Balance
            </button>}

            {invoice && entered!==null &&
             outstanding!==null &&
             entered<=outstanding && (

              <div className="settlement-summary">

                <div className="settlement-outstanding">
                  <span>Balance After Posting</span>
                  <strong>
                    PKR {formatCents(outstanding-entered)}
                  </strong>
                </div>

              </div>

            )}

            </>

          )}

        </fieldset>

        {(direct?party:invoice) && (

          <div className="si-buttons">

            <button
              disabled={!valid||busy}
              onClick={post}>

              {busy?'Posting...':
                uncertain?'Retry Same Voucher':
                mode==='RV'
                  ?'Post Receipt Voucher'
                  :'Post Payment Voucher'}

            </button>

          </div>

        )}

      </section>

      <section className="fin-card">

        <h2>
          {mode==='RV'
            ?'Receipt Voucher Register'
            :'Payment Voucher Register'}
        </h2>

        <p>Latest 50 posted vouchers</p>

        <input
          value={filter}
          placeholder="Search voucher, invoice or party"
          onChange={e=>setFilter(e.target.value)}
        />

        <div className="si-table">

          <table>

            <thead>

              <tr>
                <th>Voucher No.</th>
                <th>Date</th>
                <th>Invoice</th>
                <th>Party</th>
                <th>Method</th>
                <th>Reference</th>
                <th>Amount (PKR)</th>
              </tr>

            </thead>

            <tbody>

              {filtered.map(r=>(

                <tr key={r.id}>

                  <td>{r.voucher_number}</td>
                  <td>{r.voucher_date}</td>
                  <td><InvoiceRef value={r.invoice_number}/></td>
                  <td>{r.party_name}</td>
                  <td>{r.payment_method}</td>
                  <td>{r.transaction_reference}</td>
                  <td>{money(r.amount)}</td>

                </tr>

              ))}

              {!filtered.length && (

                <tr>
                  <td colSpan={7}>
                    No vouchers found.
                  </td>
                </tr>

              )}

            </tbody>

          </table>

        </div>

      </section>

    </div>
  )
}
