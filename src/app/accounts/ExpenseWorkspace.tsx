import {getStaffSession} from '@/lib/dashboard-staff-session'
import ExpenseEditor from './ExpenseEditor'

export default async function ExpenseWorkspace(){

  const {supabase,user,staff}=await getStaffSession()

  if(!user||!staff||
    !['Accounts Officer','Super Admin'].includes(staff.role))
    return null

  const today=new Intl.DateTimeFormat('sv-SE',{
    timeZone:'Asia/Karachi',
    year:'numeric',
    month:'2-digit',
    day:'2-digit',
  }).format(new Date())

  const month=today.slice(0,7)+'-01'

  const [accounts,expenses,summary]=await Promise.all([

    supabase
      .from('finance_money_balances')
      .select('id,name,account_type,balance:balance::text')
      .eq('is_active',true)
      .order('name'),

    supabase
      .from('finance_expenses')
      .select(
        'id,voucher_number,voucher_type,expense_date,account_code,money_account_id,payee,description,salary_month,amount:amount::text,transaction_reference'
      )
      .order('created_at',{ascending:false})
      .limit(100),

    supabase
      .from('finance_monthly_expenses')
      .select(
        'total_expenses:total_expenses::text,total_salaries:total_salaries::text,other_expenses:other_expenses::text,voucher_count'
      )
      .eq('expense_month',month)
      .maybeSingle(),

  ])

  if(accounts.error||expenses.error||summary.error)
    return (
      <section className="fin-card">
        Unable to load expenses.
      </section>
    )

  return (
    <ExpenseEditor
      today={today}
      accounts={(accounts.data||[]).map(a=>({
        ...a,balance:String(a.balance)
      }))}
      expenses={(expenses.data||[]).map(e=>({
        ...e,amount:String(e.amount)
      }))}
      summary={{
        total_expenses:String(
          summary.data?.total_expenses??'0'
        ),
        total_salaries:String(
          summary.data?.total_salaries??'0'
        ),
        other_expenses:String(
          summary.data?.other_expenses??'0'
        ),
        voucher_count:Number(
          summary.data?.voucher_count??0
        ),
      }}
    />
  )
}
