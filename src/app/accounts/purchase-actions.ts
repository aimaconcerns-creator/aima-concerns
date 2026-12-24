'use server'

import { getStaffSession } from '@/lib/dashboard-staff-session'

export type PurchaseLine = {
  description: string
  category: string
  quantity: string
  unit_cost: string
}

export type PurchaseRecord = {
  id: string
  document_number: string
  document_date: string
  supplier_name: string
  supplier_reference: string
  total: string
  lines: PurchaseLine[]
}

async function financeSession() {

  const s = await getStaffSession()

  if (!s.user || !s.staff ||
    !['Accounts Officer','Super Admin'].includes(s.staff.role)
  ) throw new Error('Finance access required.')

  const { data, error } = await s.supabase.rpc(
    'can_access_accounts'
  )

  if (error || data !== true)
    throw new Error('Finance access required.')

  return s
}

export async function findPurchase(number: string) {

  const { supabase } = await financeSession()

  const { data, error } = await supabase
    .from('finance_purchase_documents')
    .select(
      'id,document_number,document_date,supplier_name,supplier_reference,total:total::text,lines'
    )
    .eq('document_type','PI')
    .eq('document_number',number.trim().toUpperCase())
    .maybeSingle()

  if (error || !data) return null

  const { data: returned, error: returnError } =
    await supabase
      .from('finance_purchase_documents')
      .select('id')
      .eq('original_id',data.id)
      .eq('document_type','PR')
      .maybeSingle()

  if (returnError || returned) return null

  return {
    ...data,
    total: String(data.total),
  } as PurchaseRecord
}

export async function postPurchase(input: {
  id: string
  type: 'PI' | 'PR'
  date: string
  supplier: string | null
  reference: string
  lines: PurchaseLine[]
  original: string | null
  reason: string | null
  confirm: boolean
}) {

  const { supabase } = await financeSession()

  const { data, error } = await supabase.rpc(
    'finance_post_purchase_document',
    {
      p_id: input.id,
      p_type: input.type,
      p_date: input.date,
      p_supplier: input.supplier,
      p_reference: input.reference,
      p_lines: input.lines,
      p_original: input.original,
      p_reason: input.reason,
      p_confirm: input.confirm,
    }
  )

  if (error || !data?.number) {

    const allowed = [
      'Invalid purchase details.',
      'Purchase request already used.',
      'Supplier account not found.',
      'Invalid purchase line.',
      'Purchase already returned.',
      'Return date precedes purchase date.',
      'Original purchase invoice not found.',
      'Invalid purchase total.',
    ]

    return {
      ok: false as const,
      message: error?.code === '23505'
        ? 'Duplicate supplier reference or purchase return.'
        : error?.code === '55000'
          ? 'Check the accounting period.'
          : error && allowed.includes(error.message)
            ? error.message
            : 'Unable to post purchase document.',
    }
  }

  return {
    ok: true as const,
    number: String(data.number),
  }
}
