'use server'

import { getStaffSession } from '@/lib/dashboard-staff-session'

export type JournalLine = {
  account_code: number
  jv_party_id?: string | null
  jv_party_name?: string | null
  debit: string
  credit: string
  description: string
}

export type Voucher = {
  id: string
  journal_date: string
  source_reference: string
  source_type: string
  description: string
  status: string
  posted_at: string | null
  posted_by: string | null
}

export type Reversal = {
  original_journal_id: string
  reversal_journal_id: string
  reason: string
  reversed_by: string
  reversed_at: string
}

export type VoucherDetail = {
  journal: Voucher
  lines: JournalLine[]
  reversal: Reversal | null
}

type Mutation =
  | {
      kind: 'period'
      month: string
      status: 'Open' | 'Closed'
      reason: string
    }
  | {
      kind: 'post'
      date: string
      description: string
      lines: JournalLine[]
      requestId: string
    }
  | {
      kind: 'delete'
      id: string
      date: string
      reason: string
    }

async function financeSession() {
  const session = await getStaffSession()

  if (
    !session.user ||
    !session.staff ||
    !['Accounts Officer', 'Super Admin']
      .includes(session.staff.role)
  ) {
    return null
  }

  const { data, error } =
    await session.supabase.rpc('can_access_accounts')

  if (error || data !== true) return null

  return session
}

function safeError(message: string) {
  const allowed = [
    'The financial period is not open.',
    'Journal debits and credits must balance.',
    'Journal contains an invalid posting account.',
    'Invalid journal request.',
    'Invalid journal line values.',
    'Party account not found.',
    'Choose a party for each receivable or payable line only.',
    'Request ID has already been used.',
    'This journal has already been reversed.',
    'Only posted journals may be reversed.',
    'Reversal date cannot precede the original journal.',
    'Financial period does not exist.',
    'Finance access required.',
    'Invalid financial period request.',
    'Invalid deletion request.',
  ]

  return allowed.includes(message)
    ? message
    : 'Unable to complete the request. Check the details and try again.'
}

export async function mutateVoucher(input: Mutation): Promise<{
  ok: boolean
  message: string
}> {
  const session = await financeSession()

  if (!session) {
    return { ok: false, message: 'Finance access required.' }
  }

  const { supabase } = session

  if (input.kind === 'period') {

    const { error } = await supabase.rpc(
      'finance_set_period',
      {
        p_month: input.month + '-01',
        p_status: input.status,
        p_reason: input.reason,
      }
    )

    return error
      ? { ok: false, message: safeError(error.message) }
      : { ok: true, message: 'Financial period updated.' }
  }

  if (input.kind === 'post') {
    const ready = await supabase.from('finance_journal_lines')
      .select('jv_party_id,jv_party_name').limit(0)
    if (ready.error) return {ok:false,message:'Journal party setup unavailable. No journal submitted.'}


    const { error } = await supabase.rpc(
      'finance_post_manual_journal',
      {
        p_date: input.date,
        p_description: input.description,
        p_lines: input.lines,
        p_request_id: input.requestId,
      }
    )

    return error
      ? { ok: false, message: safeError(error.message) }
      : { ok: true, message: 'Journal posted successfully.' }
  }

  if (input.kind === 'delete') {

    const { error } = await supabase.rpc(
      'finance_delete_posted_journal',
      {
        p_journal_id: input.id,
        p_reversal_date: input.date,
        p_reason: input.reason,
      }
    )

    return error
      ? { ok: false, message: safeError(error.message) }
      : {
          ok: true,
          message: 'Transaction reversed and retained in audit history.'
        }
  }

  return { ok: false, message: 'Invalid operation.' }
}

export async function loadVoucher(
  id: string
): Promise<VoucherDetail | null> {

  const session = await financeSession()

  if (!session ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  ) return null

  const { supabase } = session

  const [journal, lines, reversal] = await Promise.all([

    supabase.from('finance_journals')
      .select('id,journal_date,source_reference,source_type,description,status,posted_at,posted_by')
      .eq('id', id)
      .single(),

    supabase.from('finance_journal_lines')
      .select('account_code,debit::text,credit::text,description,jv_party_id,jv_party_name')
      .eq('journal_id', id)
      .order('line_number')
      .limit(101),

    supabase.from('finance_journal_reversals')
      .select('original_journal_id,reversal_journal_id,reason,reversed_by,reversed_at')
      .or(`original_journal_id.eq.${id},reversal_journal_id.eq.${id}`)
      .maybeSingle(),

  ])

  if (
    journal.error || lines.error || reversal.error ||
    !journal.data || !lines.data ||
    lines.data.length < 2 || lines.data.length > 100
  ) return null

  return {
    journal: journal.data as Voucher,
    lines: lines.data as unknown as JournalLine[],
    reversal: reversal.data as Reversal | null,
  }
}
