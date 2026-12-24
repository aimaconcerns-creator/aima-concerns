import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { getStaffSession } from '@/lib/dashboard-staff-session'
import PrintInvoiceButton from '../PrintInvoiceButton'
import { money } from '../money'
import '../sales-documents.css'

export const dynamic = 'force-dynamic'

type InvoiceLine = {
  serial: number
  description: string
  category: string
  quantity: number
  unit_price: string
  amount: string
}

export default async function OfficialInvoicePage({
  params,
}: {
  params: Promise<{ id: string }>
}) {

  const { supabase, user, staff } = await getStaffSession()

  if (!user || !staff ||
    !['Accounts Officer', 'Super Admin'].includes(staff.role)
  ) redirect('/admin-login')

  const { id } = await params

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    notFound()
  }

  const { data, error } = await supabase
    .from('finance_sales_invoices')
    .select(
      'invoice_number,invoice_date,customer_name,currency,lines,subtotal:subtotal::text,discount:discount::text,total:total::text'
    )
    .eq('id', id)
    .maybeSingle()

  if (error || !data || !Array.isArray(data.lines)) {
    notFound()
  }

  const lines = data.lines as InvoiceLine[]

  return (
    <main className="sales-document official-invoice">

      <div className="sales-doc-toolbar">

        <Link href="/accounts/sales-invoice">
          ← Invoice Register
        </Link>

        <Link href="/accounts?section=sales&salesView=invoice">
          + New Invoice
        </Link>

        <PrintInvoiceButton />

      </div>

      <header className="sales-doc-header">

        <div>

          <img src="/logo.png" alt="AIMA CONCERNS" />

          <h1>AIMA CONCERNS</h1>

          <p>Travel & Tours · Since 1999</p>
          <p>102–103 Eden Heights, Jail Road, Lahore</p>
          <p>+92 322 4631622</p>
          <p>aimaconcerns.com</p>

        </div>

        <div className="sales-doc-reference">

          <h2>SALES INVOICE</h2>
          <strong>{data.invoice_number}</strong>
          <p>Date: {data.invoice_date}</p>
          <p>Currency: {data.currency}</p>

        </div>

      </header>

      <section className="sales-doc-customer">
        <p>BILL TO</p>
        <strong>{data.customer_name}</strong>
      </section>

      <div className="sales-doc-table">

        <table>

          <thead>
            <tr>
              <th>S.No.</th>
              <th>Description</th>
              <th>Service Category</th>
              <th>Qty</th>
              <th>Unit Price</th>
              <th>Amount</th>
            </tr>
          </thead>

          <tbody>

            {lines.map(line => (
              <tr key={line.serial}>
                <td>{line.serial}</td>
                <td>{line.description}</td>
                <td>{line.category}</td>
                <td>{line.quantity}</td>
                <td>{money(line.unit_price)}</td>
                <td>{money(line.amount)}</td>
              </tr>
            ))}

          </tbody>

        </table>

      </div>

      <section className="sales-doc-totals">

        <div>
          <span>Subtotal</span>
          <strong>{money(String(data.subtotal))}</strong>
        </div>

        <div>
          <span>Discount</span>
          <strong>{money(String(data.discount))}</strong>
        </div>

        <div className="sales-doc-total">
          <span>Invoice Total</span>
          <strong>
            PKR {money(String(data.total))}
          </strong>
        </div>

      </section>

      <footer className="sales-doc-footer">
        Thank you for choosing AIMA CONCERNS.
      </footer>

    </main>
  )
}
