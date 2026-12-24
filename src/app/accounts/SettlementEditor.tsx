'use client'

import { useRef,useState } from 'react'
import { useRouter } from 'next/navigation'

import {
  findSettlementInvoice,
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
    invoice!==null &&
    !!account &&
    accounts.some(a=>a.id===account&&a.account_type===method) &&
    entered!==null &&
    outstanding!==null &&
    entered>BigInt(0) &&
    entered<=outstanding &&
    date>=invoice.date &&
    date<=today &&
    reference.trim().length>0

  async function find() {

    if(lock.current||uncertain) return

    lock.current=true
    setBusy(true)
    setInvoice(null)
    setAmount('')
    setNotice('')
    pending.current=null

    try {

      const result=await findSettlementInvoice(mode,number)

      if(result.ok) {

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

    if(lock.current||!invoice||!valid) return

    if(!window.confirm(
      'Confirm the money has actually been received or paid. Post this permanent voucher?'
    )) return

    lock.current=true
    setBusy(true)

    pending.current ??= {
      id:crypto.randomUUID(),
      type:mode,
      invoice:invoice.id,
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
              onClick={find}>
              Find Invoice
            </button>

          </div>

          {invoice && (

            <>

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

              <div>
                <span>Previously settled</span>
                <strong>PKR {money(invoice.settled)}</strong>
              </div>

              <div className="settlement-outstanding">
                <span>Outstanding</span>
                <strong>
                  PKR {money(invoice.outstanding)}
                </strong>
              </div>

            </div>

            <div className="si-fields">

              <label>
                Voucher Date

                <input type="date"
                  min={invoice.date}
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
                Transaction Reference

                <input
                  maxLength={150}
                  placeholder={method==='Bank'
                    ?'Bank transaction ID'
                    :'Unique cash receipt reference'}
                  value={reference}
                  onChange={e=>setReference(e.target.value)}/>
              </label>

            </div>

            <button
              onClick={()=>setAmount(invoice.outstanding)}>
              Settle Full Balance
            </button>

            {entered!==null &&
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

        {invoice && (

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
                  <td>{r.invoice_number}</td>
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
