import OpeningReview from './OpeningReview'
import { getStaffSession } from '@/lib/dashboard-staff-session'
import JournalVouchers from './JournalVouchers'
import type { Voucher, Reversal } from './voucher-actions'

export default async function VoucherWorkspace() {

  const { supabase, user, staff } = await getStaffSession()

  if (!user || !staff ||
    !['Super Admin', 'Accounts Officer'].includes(staff.role)
  ) return null

  const [accounts, periods, journals] = await Promise.all([

    supabase.from('finance_chart_of_accounts')
      .select('code,name,is_active,is_postable', { count: 'exact' })
      .order('code'),

    supabase.from('finance_periods')
      .select('month_start,status', { count: 'exact' })
      .order('month_start', { ascending: false }),

    supabase.from('finance_journals')
      .select('id,journal_date,source_reference,source_type,description,status,posted_at,posted_by')
      .eq('source_type', 'Manual')
      .eq('status', 'Posted')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(50),

  ])

  if (
    accounts.error || periods.error || journals.error ||
    !accounts.data?.length || !periods.data || !journals.data ||
    accounts.count !== accounts.data.length ||
    periods.count !== periods.data.length
  ) {
    return (
      <section className="fin-card">
        Unable to load journal vouchers. Please contact your administrator.
      </section>
    )
  }

  const vouchers = journals.data as Voucher[]

  let reversals: Reversal[] = []

  if (vouchers.length) {
    const { data, error } = await supabase
      .from('finance_journal_reversals')
      .select('original_journal_id,reversal_journal_id,reason,reversed_by,reversed_at')
      .in('original_journal_id', vouchers.map(v => v.id))

    if (error) {
      return <section className="fin-card">Unable to load reversal history.</section>
    }

    reversals = (data || []) as Reversal[]
  }

  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

  const funds = await supabase.from('finance_money_accounts')
    .select('id,name,account_type', { count: 'exact' })
    .eq('is_active',true).eq('currency','PKR').order('name')
  return (
    <>
    <OpeningReview accounts={accounts.data} periods={periods.data} today={today}
      funds={funds.error || funds.count !== funds.data?.length ? null : funds.data} />
    <JournalVouchers
      accounts={accounts.data}
      periods={periods.data}
      vouchers={vouchers}
      reversals={reversals}
      today={today}
    />
    </>
  )
}
