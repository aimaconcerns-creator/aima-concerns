import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getStaffSession } from '@/lib/dashboard-staff-session'
import { money } from './money'
import './sales-documents.css'

export const dynamic = 'force-dynamic'

export default async function IssuedInvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string
    page?: string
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

  const valid =
    (!q || /^SI-\d{0,19}$/.test(q)) &&
    Number.isInteger(page) &&
    page >= 1 &&
    page <= 10000

  if (!valid) redirect('/accounts/sales-invoice')

  let query = supabase
    .from('finance_sales_invoices')
    .select(
      'id,invoice_number,invoice_date,customer_name,sales_channel,total:total::text',
      { count: 'exact' }
    )

  if (q) query = query.like('invoice_number', q + '%')

  const { data, error, count } = await query
    .order('issued_at', { ascending: false })
    .order('id', { ascending: false })
    .range((page - 1) * 50, page * 50 - 1)

  function pageLink(n: number) {
    return '/accounts/sales-invoice?' +
      new URLSearchParams({
        q,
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

      <h1>Issued Sales Invoices</h1>

      <p>
        Official sales register · AIMA CONCERNS
      </p>

      <form method="get" className="sales-doc-search">

        <input
          name="q"
          defaultValue={q}
          placeholder="Invoice number, e.g. SI-000001"
          maxLength={22}
        />

        <button type="submit">Search</button>

        <Link href="/accounts/sales-invoice">Reset</Link>

      </form>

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
                  <td>{invoice.invoice_number}</td>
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
