'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { postOfficeTicketReceipt } from '../office-sales-actions'
import { money } from './money'
import type { OfficeTicketSale } from './OfficeTicketSales'

export type ReceiptAccount = {
  id: string
  name: string
  account_type: 'Cash' | 'Bank'
}

export type ReceiptReview = {
  state: string
  method: 'Cash' | 'Bank' | null
  vouchers: {
    number: string
    date: string
    amount: string
    reference: string
    method: string
    account: string | null
    journal_status: string
  }[]
}

export default function OfficeReceiptPanel({ booking, accounts, accountsFailed }: {
  booking: OfficeTicketSale; accounts: ReceiptAccount[]; accountsFailed: boolean
}) {
  const router = useRouter()
  const [account, setAccount] = useState('')
  const [reference, setReference] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [issued, setIssued] = useState('')
  const review = booking.receipt_review

  if (!review) return <p role="alert">Receipt review unavailable. Check the Office receipt database migration.</p>
  const wallet = ['Easypaisa', 'JazzCash'].includes(booking.payment_method ?? '')
  const normalized = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const eligibleAccounts = accounts.filter(a => a.account_type === review.method &&
    (!wallet || normalized(a.name).includes(normalized(booking.payment_method ?? ''))))
  const eligible = review.state === 'Ready to verify collection'

  async function post() {
    if (!eligible || !account || !reference.trim() || !confirmed || busy || issued) return
    if (!window.confirm('Post the verified collection as an official receipt voucher against this invoice?')) return
    setBusy(true)
    setMessage('')
    try {
      const result = await postOfficeTicketReceipt(booking.id, booking.snapshot_hash, account, reference.trim(), true)
      if (result.ok) {
        setIssued(result.number)
        router.refresh()
      } else setMessage(result.message)
    } catch {
      setMessage('Receipt result could not be verified. Refresh and check the register before retrying.')
    } finally { setBusy(false) }
  }

  return (
    <section className="office-review">
      <h2>Payment reconciliation</h2>
      <p>Invoice: <strong>{booking.invoice_number}</strong> · {review.state}</p>
      <p>Office collection: PKR {booking.paid == null ? '—' : money(booking.paid)} · {booking.paid_date ?? 'Unknown date'} · {booking.payment_method ?? 'Unknown method'}</p>
      {!!review.vouchers.length && <div className="sales-doc-table">
        <table>
          <thead><tr><th>Receipt</th><th>Date</th><th>Amount (PKR)</th><th>Receiving account</th><th>Reference</th><th>Journal</th></tr></thead>
          <tbody>{review.vouchers.map((v, i) => <tr key={v.number + ':' + i}>
            <td>{v.number}</td><td>{v.date}</td><td>{money(v.amount)}</td><td>{v.account ?? 'Unallocated'}</td><td>{v.reference}</td><td>{v.journal_status}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {issued ? <p role="status">Receipt issued: <strong>{issued}</strong>. The existing receipt register and selected money account have been updated.</p>
      : eligible ? (
        <fieldset disabled={busy}>
          <p>Verify the original payment against the cash record, bank statement or wallet statement. The receipt amount and date come from the booking and cannot be changed here.</p>
          {accountsFailed && <p role="alert">Unable to load receiving accounts.</p>}
          {!accountsFailed && !eligibleAccounts.length && <p role="status">Create the appropriate {wallet ? booking.payment_method + ' named bank-type wallet account' : review.method + ' account'} in Bank &amp; Cash first.</p>}
          <div className="sales-doc-toolbar">
            <label>Receiving account{' '}
              <select value={account} onChange={e => { setAccount(e.target.value); setConfirmed(false) }}>
                <option value="">Select actual account</option>
                {eligibleAccounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            <label>Collection evidence{' '}
              <input value={reference} maxLength={150} placeholder="Bank transaction / cash slip reference"
                onChange={e => { setReference(e.target.value); setConfirmed(false) }} />
            </label>
          </div>
          <label className="office-confirm">
            <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
            <span>I verified the full amount, collection date and receiving account against original evidence, and checked that this money was not already recorded as a receipt, advance, deposit or under another booking.</span>
          </label>
          <button type="button" disabled={!account || !reference.trim() || !confirmed || busy} onClick={post}>
            {busy ? 'Posting…' : 'Post verified receipt'}
          </button>
        </fieldset>
      ) : <p>Do not create a second receipt here. Resolve any existing collection, split, advance or other review issue in the accounts before posting.</p>}
      {message && <p role="alert">{message}</p>}
    </section>
  )
}
