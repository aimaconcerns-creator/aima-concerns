import { getStaffSession } from '@/lib/dashboard-staff-session'
import PurchaseEditor from './PurchaseEditor'
import InventoryWorkspace from './InventoryWorkspace'

export default async function PurchaseWorkspace({
  view,
}: {
  view?: string
}) {

  const { supabase,user,staff } = await getStaffSession()

  if (!user || !staff ||
    !['Accounts Officer','Super Admin'].includes(staff.role)
  ) return null

  if (view === 'inventory') return <InventoryWorkspace />

  const mode = view === 'return' ? 'PR' : 'PI'

  const { data,error } = await supabase
    .from('finance_purchase_documents')
    .select(
      'id,document_number,document_date,supplier_name,supplier_reference,total:total::text,lines'
    )
    .eq('document_type',mode)
    .order('created_at',{ ascending:false })
    .limit(50)

  if (error || !data) {
    return (
      <section className="fin-card">
        Unable to load Purchases.
      </section>
    )
  }

  const today = new Intl.DateTimeFormat('sv-SE',{
    timeZone:'Asia/Karachi',
    year:'numeric',
    month:'2-digit',
    day:'2-digit',
  }).format(new Date())

  return (
    <PurchaseEditor
      key={mode}
      mode={mode}
      today={today}
      records={data.map(d => ({
        ...d,
        total:String(d.total),
      }))}
    />
  )
}
