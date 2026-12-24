'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  findReturnInvoice,
  postSalesReturn,
} from './sales-return-actions'

import './sales-invoices.css'

type Invoice = {
  id: string
  invoice_number: string
  invoice_date: string
  customer_name: string
  total: string
  returned: string
  remaining: string
}

type ReturnRecord = {
  id: string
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
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today)
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [uncertain, setUncertain] = useState(false)

  const lock = useRef(false)
  const request = useRef('')

  const entered = cents(amount)
  const available = cents(invoice?.remaining ?? '0')

  const valid =
    invoice !== null &&
    entered !== null &&
    entered > BigInt(0) &&
    available !== null &&
    entered <= available &&
    reason.trim().length >= 3 &&
    date >= invoice.invoice_date &&
    date <= today &&
    confirmed

  async function find() {

    if (lock.current || uncertain) return

    lock.current = true
    setBusy(true)
    setInvoice(null)
    setConfirmed(false)
    setAmount('')
    setNotice('')
    request.current = ''

    try {

      const result = await findReturnInvoice(number.trim())

      if (result.ok) {
        setInvoice(result.invoice)
        setAmount(result.invoice.remaining)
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

    if (!valid || !invoice || lock.current) return

    if (!window.confirm(
      'Post this sales credit note? This creates a permanent accounting entry.'
    )) return

    lock.current = true
    setBusy(true)

    request.current ||= crypto.randomUUID()

    try {

      const result = await postSalesReturn({
        requestId: request.current,
        invoiceId: invoice.id,
        date,
        amount,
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
    `${r.return_number} ${r.invoice_number} ${r.customer_name}`
      .toLowerCase().includes(search.toLowerCase())
  )

  return (
    <div className="si">

      <section className="fin-card">

        <h2>New Sales Return</h2>

        <p>Full or partial credit note against an unpaid invoice.</p>

        {notice && (
          <p role="status" className="si-notice">{notice}</p>
        )}

        <fieldset disabled={busy || uncertain}>

          <label>Original Sales Invoice Number</label>

          <div className="si-category-form">

            <input
              placeholder="SI-000001"
              value={number}
              onChange={e => setNumber(e.target.value)}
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
              <p>Previous returns: PKR {money(invoice.returned)}</p>

              <strong>
                Available credit: PKR {money(invoice.remaining)}
              </strong>

            </div>

            <div className="si-fields"
              style={{ marginTop: 20 }}>

              <label>
                Return Date
                <input
                  type="date"
                  value={date}
                  min={invoice.invoice_date}
                  max={today}
                  onChange={e => setDate(e.target.value)}
                />
              </label>

              <label>
                Return Amount (PKR)
                <input
                  inputMode="decimal"
                  value={amount}
                  onChange={e => setAmount(e.target.value)}
                />
              </label>

              <div>
                <button
                  onClick={() => setAmount(invoice.remaining)}>
                  Full Return
                </button>
              </div>

            </div>

            <label style={{ marginTop: 20 }}>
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
                I confirm that this invoice is unpaid,
                the return is genuine, and no cash or
                bank refund is being issued.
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
                <th>Amount</th>
                <th>Reason</th>
              </tr>
            </thead>

            <tbody>

              {filtered.map(r => (
                <tr key={r.id}>
                  <td>{r.return_number}</td>
                  <td>{r.invoice_number}</td>
                  <td>{r.return_date}</td>
                  <td>{r.customer_name}</td>
                  <td>PKR {money(r.amount)}</td>
                  <td>{r.reason}</td>
                </tr>
              ))}

              {!filtered.length && (
                <tr>
                  <td colSpan={6}>No sales returns found.</td>
                </tr>
              )}

            </tbody>

          </table>

        </div>

      </section>

    </div>
  )
}
