import Link from 'next/link'
import { getStaffSession } from '@/lib/dashboard-staff-session'
import SettlementEditor from './SettlementEditor'

export default async function SettlementWorkspace({
  view,
}:{
  view?:string
}) {

  const { supabase,user,staff } = await getStaffSession()

  if (!user || !staff ||
      !['Accounts Officer','Super Admin']
        .includes(staff.role)) return null

  const mode = view === 'payment' ? 'PV' : 'RV'

  const { data,error } = await supabase
    .from('finance_settlement_vouchers')
    .select(
      'id,voucher_number,voucher_date,invoice_number,party_name,payment_method,transaction_reference,amount:amount::text'
    )
    .eq('voucher_type',mode)
    .order('created_at',{ascending:false})
    .limit(50)

  if (error || !data) return (
    <section className="fin-card">
      Unable to load settlement vouchers.
    </section>
  )

  const today = new Intl.DateTimeFormat('sv-SE',{
    timeZone:'Asia/Karachi',
    year:'numeric',
    month:'2-digit',
    day:'2-digit',
  }).format(new Date())

  return (
    <>
      <section className="fin-card">
        <div className="settlement-tabs">

          <Link
            className={mode==='RV'?'selected':''}
            href="/accounts?section=bank&voucherView=receipt">
            Receipt Voucher
          </Link>

          <Link
            className={mode==='PV'?'selected':''}
            href="/accounts?section=bank&voucherView=payment">
            Payment Voucher
          </Link>

        </div>
      </section>

      <SettlementEditor
        key={mode}
        mode={mode}
        today={today}
        records={data.map(r=>({
          ...r,
          amount:String(r.amount),
        }))}
      />
    </>
  )
}
