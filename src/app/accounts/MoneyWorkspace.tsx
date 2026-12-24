import {getStaffSession} from '@/lib/dashboard-staff-session'
import MoneyEditor from './MoneyEditor'

export default async function MoneyWorkspace(){

  const {supabase,user,staff}=await getStaffSession()

  if(!user||!staff||
    !['Accounts Officer','Super Admin'].includes(staff.role))
    return null

  const [accounts,unallocated,transfers]=await Promise.all([

    supabase
      .from('finance_money_balances')
      .select('id,name,account_type,bank_name,account_reference,is_active,balance:balance::text')
      .order('name'),

    supabase
      .from('finance_unallocated_money')
      .select('account_code,transaction_count,net_balance:net_balance::text'),

    supabase
      .from('finance_money_transfers')
      .select('id,transfer_number,transfer_date,from_account,to_account,amount:amount::text,reference')
      .order('created_at',{ascending:false})
      .limit(50),

  ])

  if(accounts.error||unallocated.error||transfers.error)
    return (
      <section className="fin-card">
        Unable to load Bank & Cash accounts.
      </section>
    )

  const today=new Intl.DateTimeFormat('sv-SE',{
    timeZone:'Asia/Karachi',
    year:'numeric',
    month:'2-digit',
    day:'2-digit',
  }).format(new Date())

  return (
    <MoneyEditor
      today={today}
      accounts={(accounts.data||[]).map(a=>({
        ...a,balance:String(a.balance)
      }))}
      unallocated={(unallocated.data||[]).map(a=>({
        ...a,net_balance:String(a.net_balance)
      }))}
      transfers={(transfers.data||[]).map(t=>({
        ...t,amount:String(t.amount)
      }))}
    />
  )
}
