import {getStaffSession} from '@/lib/dashboard-staff-session'
import ReconciliationEditor from './ReconciliationEditor'

export default async function ReconciliationWorkspace(){

  const {supabase,user,staff}=await getStaffSession()

  if(!user||!staff||
    !['Accounts Officer','Super Admin'].includes(staff.role))
    return null

  const [accounts,lines,history]=await Promise.all([

    supabase
      .from('finance_money_balances')
      .select('id,name,account_type,balance:balance::text')
      .eq('is_active',true)
      .order('name'),

    supabase
      .from('finance_money_unallocated_lines')
      .select(
        'id,account_code,journal_date,source_reference,description,debit:debit::text,credit:credit::text',
        {count:'exact'}
      )
      .order('journal_date')
      .order('id')
      .limit(50),

    supabase
      .from('finance_balance_comparisons')
      .select(
        'id,money_account_id,comparison_date,statement_balance:statement_balance::text,book_balance:book_balance::text,difference:difference::text,unallocated_line_count,reference'
      )
      .order('created_at',{ascending:false})
      .limit(50),

  ])

  if(accounts.error||lines.error||history.error)
    return (
      <section className="fin-card">
        Unable to load reconciliation records.
      </section>
    )

  const today=new Intl.DateTimeFormat('sv-SE',{
    timeZone:'Asia/Karachi',
    year:'numeric',
    month:'2-digit',
    day:'2-digit',
  }).format(new Date())

  return (
    <ReconciliationEditor
      today={today}
      accounts={(accounts.data||[]).map(a=>({
        ...a,balance:String(a.balance)
      }))}
      lines={(lines.data||[]).map(l=>({
        ...l,
        debit:String(l.debit),
        credit:String(l.credit),
      }))}
      lineCount={lines.count||0}
      history={(history.data||[]).map(h=>({
        ...h,
        statement_balance:String(h.statement_balance),
        book_balance:String(h.book_balance),
        difference:String(h.difference),
      }))}
    />
  )
}
