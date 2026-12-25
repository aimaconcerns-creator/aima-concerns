import Link from 'next/link'
import { getStaffSession } from '@/lib/dashboard-staff-session'
import SalesInvoiceEditor from './SalesInvoiceEditor'

export default async function SalesInvoiceWorkspace() {

  const { supabase, user, staff } = await getStaffSession()

  if (!user || !staff ||
    !['Accounts Officer', 'Super Admin'].includes(staff.role)
  ) return null

  const [categories, drafts] = await Promise.all([

    supabase.from('finance_service_categories')
      .select('name', { count: 'exact' })
      .eq('is_active', true)
      .order('name'),

    supabase.from('finance_sales_drafts')
      .select(
        'id,customer_name,invoice_date,sales_channel,version,total:total::text,finance_sales_invoices()'
      )
      .is('finance_sales_invoices', null)
      .order('updated_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(50),

  ])

  if (categories.error || drafts.error ||
    !categories.data?.length || !drafts.data ||
    categories.count !== categories.data.length
  ) {
    return (
      <section className="fin-card">
        Unable to load Sales Management.
        Check the database connection and permissions.
      </section>
    )
  }

  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

  return (
    <>

    <section className="fin-card si-no-print">
      <Link href="/accounts/sales-invoice">
        View Sales Invoice Register →
      </Link>
      {' · '}
      <Link href="/accounts/sales-invoice?channel=Office">
        Office ID ticket sales →
      </Link>
      {' · '}
      <Link href="/accounts/sales-invoice?channel=B2C">B2C wallet payments →</Link>
    </section>

    <SalesInvoiceEditor
      categories={categories.data.map(c => c.name)}
      drafts={drafts.data.map(d => ({
        ...d,
        total: String(d.total),
      }))}
      today={today}
    />

    </>
  )
}
