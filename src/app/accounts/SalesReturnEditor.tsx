'use client'

import InvoiceRef from './InvoiceRef'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  findReturnInvoice,
  postSalesReturn,
} from './sales-return-actions'

import { ReturnUnits, unitQuote, type ReturnReview } from './ReturnUnits'
import './sales-invoices.css'
import { splitReturn } from './refund-model'

type Invoice = {
  review:ReturnReview
  id: string
  invoice_number: string
  invoice_date: string
  customer_name: string
  total: string
  returned: string
  remaining: string
  min_date:string
  outstanding: string
  destinations: {id:string; method:string; label:string}[]
  snapshot: string

}

type ReturnRecord = {
  id: string
  retained_fee:string
  paid_refund:string
  refund_method:string
  refund_reference:string|null
  recipient_label:string|null
  return_number: string
  invoice_number: string
  customer_name: string
  return_date: string
  amount: string
  reason: string
}

function cents(value: string): bigint | null {

  if (!/^\d{1,16}(\.\d{1,2})?$/.test(value)) return null

  const [whole, decimal = ''] = value.split('.')

  return BigInt(whole) * BigInt(100)
    + BigInt(decimal.padEnd(2, '0'))
}

function money(value: string) {
  const [whole, decimal = ''] = value.split('.')
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    + '.' + decimal.padEnd(2, '0')
}

export default function SalesReturnEditor({
  today,
  returns,
}: {
  today: string
  returns: ReturnRecord[]
}) {

  const router = useRouter()

  const [number, setNumber] = useState('')
  const [invoice, setInvoice] = useState<Invoice | null>(null)
  const [manual, setAmount] = useState('')
  const [units,setUnits]=useState<string[]>([])
  const amount=invoice&&!invoice.review.legacy?unitQuote(invoice.review,units):manual
  const [date, setDate] = useState(today)
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [uncertain, setUncertain] = useState(false)

  const lock = useRef(false)
  const request = useRef('')

  const [fee,setFee] = useState('0')
  const [destination,setDestination] = useState('')
  const [reference,setReference] = useState('')
  const target=invoice?.destinations.find(x=>x.id===destination)
  const split=(()=>{try{return invoice?splitReturn(amount,fee,invoice.remaining,invoice.outstanding):null}catch{return null}})()
  const paid=!!split && split.refund!=='0.00'
  const entered = cents(amount)
  const available = cents(invoice?.remaining ?? '0')

  const valid =
    invoice !== null &&
    split!==null && (!paid || (!!target && reference.trim().length>=3)) &&
    entered !== null &&
    entered > BigInt(0) &&
    available !== null &&
    entered <= available &&
    reason.trim().length >= 3 &&
    date >= invoice.min_date &&
    date <= today &&
    confirmed

  async function find() {

    if (lock.current || uncertain) return

    lock.current = true
    setBusy(true)
    setInvoice(null)
    setFee('0'); setDestination(''); setReference(''); setReason('')
    setConfirmed(false)
    setAmount('')
    setNotice('')
    request.current = ''

    try {

      const result = await findReturnInvoice(number.trim())

      if (result.ok) {
        setInvoice(result.invoice)
        setDate(today)
        setUnits([]);setAmount('')
      } else {
        setNotice(result.message)
      }

    } catch {
      setNotice('Invoice search failed.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function post() {

    if (!valid || !invoice || !split || lock.current) return

    if (!window.confirm(
      'Post '+invoice.invoice_number+'? Reduce receivable by PKR '+money(split.offset)+(paid?' and refund PKR '+money(split.refund)+' via '+target?.label:'')+'. This is permanent.'
    )) return

    lock.current = true
    setBusy(true)

    request.current ||= crypto.randomUUID()

    try {

      const result = await postSalesReturn({
        requestId: request.current,
        units:invoice.review.legacy?undefined:invoice.review.rows.map((_,i)=>Number(units[i]||0)),
        invoiceId: invoice.id,
        date,
        amount:split.gross,fee:split.fee,destination:paid?destination:'',reference:paid?reference.trim():'',snapshot:invoice.snapshot,
        reason,
        confirmed,
      })

      if (result.ok) {

        setNotice('Sales return ' + result.number + ' posted.')
        setInvoice(null)
        setNumber('')
        setAmount('')
        setReason('')
        setConfirmed(false)
        setUncertain(false)
        request.current = ''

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
      lock.current = false
      setBusy(false)
    }
  }

  const filtered = returns.filter(r =>
    `${r.return_number} ${r.invoice_number} ${r.customer_name} ${r.refund_reference??""}`
      .toLowerCase().includes(search.toLowerCase())
  )

  return (
    <div className="si">

      <section className="fin-card">

        <h2>New Sales Return</h2>

        <p>Review the unpaid balance and choose where to send any refundable amount.</p>

        {notice && (
          <p role="status" className="si-notice">{notice}</p>
        )}

        <fieldset disabled={busy || uncertain} onChangeCapture={e=>{if(!(e.target instanceof HTMLInputElement && e.target.type==='checkbox'))setConfirmed(false)}}>

          <label>Original Sales Invoice Number</label>

          <div className="si-category-form">

            <input
              placeholder="SI-000001"
              value={number}
              onChange={e => {setNumber(e.target.value);setInvoice(null);setConfirmed(false)}}
            />

            <button
              disabled={!number.trim()}
              onClick={find}>
              Find Invoice
            </button>

          </div>

          {invoice && (

            <>

            <div className="si-posting">

              <h2>{invoice.invoice_number}</h2>

              <p>Customer: {invoice.customer_name}</p>
              <p>Date: {invoice.invoice_date}</p>
              <p>Original total: PKR {money(invoice.total)}</p>
              <p>Prior gross returns: PKR {money(invoice.returned)}</p>

              <strong>
                Remaining gross return: PKR {money(invoice.remaining)}
              </strong>

            </div>

            {invoice.review.legacy?<p>This invoice has earlier amount-only returns. Enter the credit amount manually.</p>:
              <ReturnUnits review={invoice.review} values={units} onChange={next=>{setUnits(next);setConfirmed(false)}}/>}
            <div className="si-fields" style={{ marginTop: 20 }}>

              <label>
                Return Date
                <input
                  type="date"
                  value={date}
                  min={invoice.min_date}
                  max={today}
                  onChange={e => setDate(e.target.value)}
                />
              </label>

              {invoice.review.legacy&&<>
              <label>
                Gross return (PKR)
                <input
                  inputMode="decimal"
                  value={amount}
                  onChange={e => setAmount(e.target.value)}
                />
              </label>

              <div>
                <button
                  onClick={() => {setAmount(invoice.remaining);setConfirmed(false)}}>
                  Full remaining credit
                </button>
              </div></>}

            </div>

            <label>Cancellation charge retained (PKR)
              <input inputMode="decimal" value={fee} onChange={e=>setFee(e.target.value)}/>
            </label>
            <p>Unpaid balance: PKR {money(invoice.outstanding)}</p>
            {split?<section style={{padding:16,background:'#eff8f5',borderRadius:12}}>
              <p>Net credit: PKR {money(split.net)}</p>
              <p>Adjust receivable: PKR {money(split.offset)}</p>
              <strong>Refund: PKR {money(split.refund)}</strong>
              {paid&&<>
                <label>Refund destination<select value={destination} onChange={e=>setDestination(e.target.value)}>
                <option value="">Choose verified destination</option>
                {invoice.destinations.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}
                </select></label>
                {!invoice.destinations.length&&<p>No eligible destination. Review party links and payment records.</p>}
                <label>Unique refund reference<input maxLength={150} value={reference} onChange={e=>setReference(e.target.value)}/></label>
                {target&&['Cash','Bank'].includes(target.method)&&<p>This records an external payout. It does not transfer funds.</p>}
              </>}
            </section>:<p role="alert">Check the gross amount and cancellation charge.</p>}
            <label>
              Return Reason
              <textarea
                rows={3}
                maxLength={500}
                value={reason}
                onChange={e => setReason(e.target.value)}
              />
            </label>

            <label className="si-post-confirm">

              <input
                type="checkbox"
                checked={confirmed}
                onChange={e => setConfirmed(e.target.checked)}
              />

              <span>
                I verified the return, amounts and recipient, checked for prior refunds and confirmed any external payout.
              </span>

            </label>

            </>

          )}

        </fieldset>

        {invoice && (

          <div className="si-buttons">

            <button
              disabled={!valid || busy}
              onClick={post}>
              {busy ? 'Posting...' :
                uncertain ? 'Retry Same Return' :
                'Post Sales Return'}
            </button>

          </div>

        )}

      </section>

      <section className="fin-card">

        <h2>Sales Return Register</h2>

        <p>Latest 50 posted credit notes.</p>

        <input
          placeholder="Search return, invoice or customer"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />

        <div className="si-table">

          <table>

            <thead>
              <tr>
                <th>Return No.</th>
                <th>Invoice No.</th>
                <th>Date</th>
                <th>Customer</th>
                <th>Net credit</th><th>Retained fee</th><th>Refund</th>
                <th>Reason</th>
              </tr>
            </thead>

            <tbody>

              {filtered.map(r => (
                <tr key={r.id}>
                  <td>{r.return_number}</td>
                  <td><InvoiceRef value={r.invoice_number}/></td>
                  <td>{r.return_date}</td>
                  <td>{r.customer_name}</td>
                  <td>PKR {money(r.amount)}</td>
                  <td>PKR {money(r.retained_fee)}</td>
                  <td>{r.recipient_label||r.refund_method}<br/>PKR {money(r.paid_refund)}<br/>{r.refund_reference}</td>
                  <td>{r.reason}</td>
                </tr>
              ))}

              {!filtered.length && (
                <tr>
                  <td colSpan={8}>No sales returns found.</td>
                </tr>
              )}

            </tbody>

          </table>

        </div>

      </section>

    </div>
  )
}
