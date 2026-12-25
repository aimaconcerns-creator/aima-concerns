import { getStaffSession } from '@/lib/dashboard-staff-session'
import SalesReturnEditor from './SalesReturnEditor'

export default async function SalesReturnWorkspace() {

  const { supabase, user, staff } = await getStaffSession()

  if (!user || !staff ||
    !['Super Admin', 'Accounts Officer'].includes(staff.role)
  ) return null

  const { data, error } = await supabase
    .from('finance_sales_returns')
    .select(
      'id,return_number,invoice_number,customer_name,return_date,amount:amount::text,reason,retained_fee:retained_fee::text,paid_refund:paid_refund::text,refund_method,refund_reference,recipient_label'
    )
    .order('created_at', { ascending: false })
    .limit(50)

  if (error || !data) {
    return (
      <section className="fin-card">
        Unable to load Sales Returns.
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
    <SalesReturnEditor
      today={today}
      returns={data.map(r => ({
        ...r,
        amount: String(r.amount),
      }))}
    />
  )
}
