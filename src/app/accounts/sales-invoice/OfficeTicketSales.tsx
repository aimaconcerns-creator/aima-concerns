'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { searchSalesParties } from '../sales-actions'
import { issueOfficeTicketSale } from '../office-sales-actions'
import { money } from './money'
import OfficeReceiptPanel, { type ReceiptAccount, type ReceiptReview } from './OfficeReceiptPanel'

export type OfficeTicketSale = {
  id: string
  reference: string
  status: string
  payment_type: string | null
  payment_method: string | null
  total: string | null
  paid: string | null
  paid_date: string | null
  flight: string
  passengers: { id: string; name: string; price: string | null }[]
  snapshot_hash: string
  review_state: string
  invoice_id: string | null
  invoice_number: string | null
  receipt_review?: ReceiptReview
}

type Party = { id: string; name: string }

function ReviewBooking({ booking, close, accounts, accountsFailed }: {
  booking: OfficeTicketSale; close: () => void; accounts: ReceiptAccount[]; accountsFailed: boolean
}) {
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [parties, setParties] = useState<Party[]>([])
  const [offset, setOffset] = useState(0)
  const [searched, setSearched] = useState(false)
  const [party, setParty] = useState<Party | null>(null)
  const [date, setDate] = useState(booking.paid_date ?? '')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [issued, setIssued] = useState<{ id: string; number: string } | null>(null)
  const eligible = booking.review_state === 'Ready for review'

  async function search(nextOffset: number) {
    setBusy(true)
    setMessage('')
    try {
      const result = await searchSalesParties(query, nextOffset)
      if (result.ok) {
        setParties(result.parties)
        setOffset(nextOffset)
        setSearched(true)
      } else setMessage(result.message)
    } catch {
      setMessage('Party search failed. Please retry.')
    } finally { setBusy(false) }
  }

  async function post() {
    if (!eligible || !party || !date || !confirm || busy || issued) return
    if (!window.confirm('Issue the official sales invoice? This posts revenue and receivable, not a receipt.')) return
    setBusy(true)
    setMessage('')
    try {
      const result = await issueOfficeTicketSale(booking.id, booking.snapshot_hash, party.id, date, true)
      if (result.ok) {
        setIssued({ id: result.invoiceId, number: result.invoiceNumber })
        router.refresh()
      } else setMessage(result.message)
    } catch {
      setMessage('Posting result could not be verified. Refresh and check the register before retrying.')
    } finally { setBusy(false) }
  }

  return (
    <section className="office-review">
      <div className="sales-doc-toolbar">
        <h2>Review {booking.reference}</h2>
        <button type="button" disabled={busy} onClick={close}>Close</button>
      </div>
      <p>{booking.flight} · {booking.status} · {booking.review_state}</p>
      <p>Booking total: PKR {booking.total == null ? '—' : money(booking.total)} · Office recorded paid: PKR {booking.paid == null ? '—' : money(booking.paid)} · {booking.payment_method ?? 'No payment method'}</p>
      <div className="sales-doc-table">
        <table>
          <thead><tr><th>S.No.</th><th>Description</th><th>Category</th><th>Qty</th><th>Fare (PKR)</th></tr></thead>
          <tbody>{booking.passengers.map((p, index) => (
            <tr key={p.id}><td>{index + 1}</td><td>{p.name}</td><td>Airline Ticket</td><td>1</td><td>{p.price == null ? '—' : money(p.price)}</td></tr>
          ))}</tbody>
        </table>
      </div>
      {issued ? <p role="status">Issued: <Link href={'/accounts/sales-invoice/' + issued.id}>{issued.number}</Link>. Verify the original collection before creating a receipt voucher.</p>
      : booking.invoice_id ? <p><Link href={'/accounts/sales-invoice/' + booking.invoice_id}>View {booking.invoice_number}</Link>. Do not issue another invoice for this booking.</p>
      : eligible ? (
        <fieldset disabled={busy}>
          <label>Invoice date <input type="date" value={date} onChange={e => { setDate(e.target.value); setConfirm(false) }} /></label>
          <p>Choose the correct existing party. If it does not exist, create it in Parties first.</p>
          <div className="sales-doc-toolbar">
            <input aria-label="Find party" placeholder="Search party name" value={query} maxLength={200}
              onChange={e => { setQuery(e.target.value); setParty(null); setParties([]); setSearched(false); setConfirm(false) }} />
            <button type="button" onClick={() => search(0)}>Search</button>
          </div>
          {searched && !parties.length && <p>No matching party accounts.</p>}
          <div className="sales-doc-toolbar">
            {parties.map(p => <button key={p.id} type="button" onClick={() => { setParty(p); setConfirm(false) }}>{p.name}</button>)}
          </div>
          <div className="sales-doc-toolbar">
            {offset > 0 && <button type="button" onClick={() => search(Math.max(0, offset - 50))}>Previous parties</button>}
            {parties.length === 50 && <button type="button" onClick={() => search(offset + 50)}>More parties</button>}
          </div>
          {party && <p>Billing and ledger party: <strong>{party.name}</strong></p>}
          <p>Payments, advances, and supplier/inventory costs are not automatically posted from office bookings. Verify whether the receipt has already been entered before recording one.</p>
          <label className="office-confirm">
            <input type="checkbox" checked={confirm} onChange={e => setConfirm(e.target.checked)} />
            <span>I checked the original records and confirm this is a new earned sale, not previously invoiced or recorded in the accounts. The entire fare is AIMA revenue with no supplier pass-through or separate tax amount, the date is correct and the selected party is correct.</span>
          </label>
          <button type="button" disabled={!confirm || !date || !party || busy} onClick={post}>{busy ? 'Please wait…' : 'Post official invoice'}</button>
        </fieldset>
      ) : <p role="status">Not eligible for a new invoice. Review the booking and existing accounting records; no financial entries have been created by this screen.</p>}
      {message && <p role="alert">{message}</p>}
      {booking.invoice_id && <OfficeReceiptPanel booking={booking} accounts={accounts} accountsFailed={accountsFailed} />}
    </section>
  )
}

export default function OfficeTicketSales({ rows, failed, reference, bookingPage, previous, next, accounts, accountsFailed }: {
  rows: OfficeTicketSale[]; failed: boolean; reference: string; bookingPage: number; previous: string; next: string
  accounts: ReceiptAccount[]; accountsFailed: boolean
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const active = rows.find(row => row.id === selected)

  return (
    <section className="office-sales-section">
      <h2>Office ticket bookings</h2>
      <p>Live Office ID bookings. Paid bookings can be reviewed here for the existing official invoice register; holds, FOC, and changed or previously invoiced bookings are not automatically posted.</p>
      <form method="get" className="sales-doc-search">
        <input type="hidden" name="channel" value="Office" />
        <input name="booking" defaultValue={reference} maxLength={100} placeholder="Office booking reference" />
        <button type="submit">Find booking</button>
        <Link href="/accounts/sales-invoice?channel=Office">Clear</Link>
      </form>
      {failed ? <p role="alert">Office bookings could not be loaded. Check that the database migration is installed.</p> : <>
        <div className="sales-doc-table">
          <table>
            <thead><tr><th>Booking</th><th>Flight</th><th>Status</th><th>Total (PKR)</th><th>Office paid (PKR)</th><th>Invoice status</th><th>Receipt status</th><th>Action</th></tr></thead>
            <tbody>{rows.map(row => (
              <tr key={row.id}>
                <td>{row.reference}</td><td>{row.flight}</td><td>{row.status}</td><td>{row.total == null ? '—' : money(row.total)}</td>
                <td>{row.paid == null ? '—' : money(row.paid)}</td>
                <td>{row.review_state}{row.invoice_id && <p><Link href={'/accounts/sales-invoice/' + row.invoice_id}>{row.invoice_number}</Link></p>}</td>
                <td>{row.receipt_review?.state ?? 'Not loaded'}</td>
                <td><button type="button" onClick={() => setSelected(row.id)}>Review</button></td>
              </tr>
            ))}{!rows.length && <tr><td colSpan={8}>No matching Office ticket bookings.</td></tr>}</tbody>
          </table>
        </div>
        <div className="sales-doc-toolbar">
          {bookingPage > 1 && <Link href={previous}>Previous bookings</Link>}
          <span>Booking page {bookingPage}</span>
          {rows.length === 50 && <Link href={next}>Next bookings</Link>}
        </div>
        {active && <ReviewBooking key={active.id + ':' + active.snapshot_hash} booking={active} accounts={accounts} accountsFailed={accountsFailed} close={() => setSelected(null)} />}
      </>}
    </section>
  )
}
