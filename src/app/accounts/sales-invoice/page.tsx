import InvoiceRef from '../InvoiceRef'
import B2CWallet from './B2CWallet'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getStaffSession } from '@/lib/dashboard-staff-session'
import { money } from './money'
import OfficeTicketSales, { type OfficeTicketSale } from './OfficeTicketSales'
import type { ReceiptAccount } from './OfficeReceiptPanel'
import './sales-documents.css'

export const dynamic = 'force-dynamic'

export default async function IssuedInvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string
    page?: string
    channel?: string
    booking?: string
    bookingPage?: string
    walletResult?: string
  }>
}) {

  const { supabase, user, staff } = await getStaffSession()

  if (!user || !staff ||
    !['Accounts Officer', 'Super Admin'].includes(staff.role)
  ) redirect('/admin-login')

  const params = await searchParams

  const q = typeof params.q === 'string'
    ? params.q.trim().toUpperCase()
    : ''

  const page = Number(params.page || '1')
  const channel = params.channel || ''
  const booking = typeof params.booking === 'string' ? params.booking.trim() : ''
  const bookingPage = Number(params.bookingPage || '1')

  const valid =
    (!q || /^SI-\d{0,19}$/.test(q)) &&
    Number.isInteger(page) &&
    page >= 1 &&
    page <= 10000 &&
    ['', 'Office', 'B2C', 'B2B'].includes(channel) &&
    booking.length <= 100 &&
    Number.isInteger(bookingPage) && bookingPage >= 1 && bookingPage <= 10000

  if (!valid) redirect('/accounts/sales-invoice')

  let query = supabase
    .from('finance_sales_invoices')
    .select(
      'id,invoice_number,invoice_date,customer_name,sales_channel,total:total::text',
      { count: 'exact' }
    )

  if (q) query = query.like('invoice_number', q + '%')
  if (channel) query = query.eq('sales_channel', channel)

  const { data, error, count } = await query
    .order('issued_at', { ascending: false })
    .order('id', { ascending: false })
    .range((page - 1) * 50, page * 50 - 1)

  const office = channel === 'Office'
    ? await supabase.rpc('finance_list_office_ticket_sales', {
        p_reference: booking,
        p_offset: (bookingPage - 1) * 50,
        p_booking_id: null,
      })
    : null

  const receivingAccounts = channel === 'Office'
    ? await supabase.from('finance_money_accounts').select('id,name,account_type').eq('is_active', true).order('name')
    : null

  function bookingLink(n: number) {
    return '/accounts/sales-invoice?' + new URLSearchParams({
      q, channel, page: String(page), booking, bookingPage: String(n),
    }).toString()
  }

  function pageLink(n: number) {
    return '/accounts/sales-invoice?' +
      new URLSearchParams({
        q, channel, booking, bookingPage: String(bookingPage),
        page: String(n),
      }).toString()
  }

  return (
    <main className="sales-document">

      <div className="sales-doc-toolbar">

        <Link href="/accounts?section=sales&salesView=invoice">
          ← Back to Sales
        </Link>

      </div>

      <h1>Sales Invoice Register</h1>

      <p>
        Official sales register · AIMA CONCERNS
      </p>

      <form method="get" className="sales-doc-search">

        <label>
          Channel{' '}
          <select name="channel" defaultValue={channel}>
            <option value="">All channels</option>
            <option value="Office">Office ID</option>
            <option value="B2C">B2C</option>
            <option value="B2B">B2B</option>
          </select>
        </label>

        <input
          name="q"
          defaultValue={q}
          placeholder="Invoice number, e.g. SI-000001"
          maxLength={22}
        />

        <button type="submit">Search</button>

        <Link href="/accounts/sales-invoice">Reset</Link>

      </form>

      {channel === 'B2C' && <B2CWallet page={bookingPage} query={booking} result={params.walletResult}/> }
      {channel === 'Office' && (
        <OfficeTicketSales
          rows={Array.isArray(office?.data) ? office.data as OfficeTicketSale[] : []}
          accounts={(receivingAccounts?.data ?? []) as ReceiptAccount[]}
          accountsFailed={!!receivingAccounts?.error}
          failed={!!office?.error || !Array.isArray(office?.data)}
          reference={booking}
          bookingPage={bookingPage}
          previous={bookingLink(bookingPage - 1)}
          next={bookingLink(bookingPage + 1)}
        />
      )}

      <h2>Issued invoices</h2>
      {error || !data ? (

        <p role="alert">Unable to load issued invoices.</p>

      ) : (

        <>

        <p>{count ?? 0} issued invoices</p>

        <div className="sales-doc-table">

          <table>

            <thead>
              <tr>
                <th>Invoice No.</th>
                <th>Date</th>
                <th>Customer</th>
                <th>Channel</th>
                <th>Total (PKR)</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>

              {data.map(invoice => (
                <tr key={invoice.id}>
                  <td>{invoice.invoice_number} {<a style={{display:"inline-block",padding:"4px 10px",borderRadius:6,background:"#e4f4f1",color:"#10675e",fontWeight:700}} href={"/accounts/edit-invoice?n="+encodeURIComponent(invoice.invoice_number)}>Edit</a>} <InvoiceRef value={invoice.invoice_number} compact/></td>
                  <td>{invoice.invoice_date}</td>
                  <td>{invoice.customer_name}</td>
                  <td>{invoice.sales_channel}</td>
                  <td>{money(String(invoice.total))}</td>
                  <td>
                    <Link href={
                      '/accounts/sales-invoice/' + invoice.id
                    }>
                      View / Print
                    </Link>
                  </td>
                </tr>
              ))}

              {!data.length && (
                <tr>
                  <td colSpan={6}>
                    No issued invoices found.
                  </td>
                </tr>
              )}

            </tbody>

          </table>

        </div>

        <div className="sales-doc-toolbar">

          {page > 1 && (
            <Link href={pageLink(page - 1)}>Previous</Link>
          )}

          <span>Page {page}</span>

          {page * 50 < (count ?? 0) && (
            <Link href={pageLink(page + 1)}>Next</Link>
          )}

        </div>

        </>

      )}

    </main>
  )
}
