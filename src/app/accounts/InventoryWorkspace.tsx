import {getStaffSession} from '@/lib/dashboard-staff-session'
import InventoryEditor from './InventoryEditor'

export default async function InventoryWorkspace(){

  const {supabase,user,staff}=await getStaffSession()

  if(!user||!staff||
    !['Accounts Officer','Super Admin'].includes(staff.role))
    return null

  const [batches,movements]=await Promise.all([
    supabase.from('finance_inventory_balances')
      .select(
        'id,batch_reference,airline,route,departure_date,purchase_number,supplier_name,purchased_quantity,sold_quantity,written_off_quantity,remaining_quantity,unit_cost:unit_cost::text,inventory_value:inventory_value::text'
      )
      .order('remaining_quantity',{ascending:false})
      .order('departure_date')
      .limit(100),

    supabase.from('finance_inventory_movements')
      .select(
        'id,movement_number,movement_type,movement_date,batch_id,quantity,total_cost:total_cost::text,reference'
      )
      .order('created_at',{ascending:false})
      .limit(50)
  ])

  if(batches.error||movements.error)
    return <section className="fin-card">
      Unable to load airline inventory.
    </section>

  const today=new Intl.DateTimeFormat('sv-SE',{
    timeZone:'Asia/Karachi',
    year:'numeric',month:'2-digit',day:'2-digit'
  }).format(new Date())

  return <InventoryEditor
    today={today}
    batches={batches.data||[]}
    movements={movements.data||[]}
  />
}
