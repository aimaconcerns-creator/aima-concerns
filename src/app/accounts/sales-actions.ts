'use server'

import { getStaffSession } from '@/lib/dashboard-staff-session'

export type SalesLine = {
  description: string
  category: string
  quantity: string
  unit_price: string
}

export type SalesDraft = {
  id: string
  version: number
  customer_name: string
  invoice_date: string
  sales_channel: string
  discount: string
  lines: SalesLine[]
}

async function financeSession() {
  const session = await getStaffSession()

  if (!session.user || !session.staff ||
    !['Accounts Officer', 'Super Admin']
      .includes(session.staff.role)
  ) return null

  const { data, error } = await session.supabase
    .rpc('can_access_accounts')

  if (error || data !== true) return null

  return session
}

export async function saveSalesDraft(input: SalesDraft) {

  const session = await financeSession()

  if (!session) {
    return {
      ok: false as const,
      message: 'Finance access required.'
    }
  }

  const { data, error } = await session.supabase.rpc(
    'finance_save_sales_draft',
    {
      p_id: input.id,
      p_version: input.version,
      p_customer: input.customer_name,
      p_date: input.invoice_date,
      p_channel: input.sales_channel,
      p_discount: input.discount,
      p_lines: input.lines,
    }
  )

  if (error || !Number.isInteger(data)) {

    const safeMessages = [
      'Invalid invoice details.',
      'Invalid invoice line.',
      'Invalid service category.',
      'Invalid quantity or price.',
      'Invalid invoice total or discount.',
      'Draft changed. Reload it before editing.',
      'Invoice draft not found.',
      'Add between 1 and 100 invoice lines.',
    ]

    return {
      ok: false as const,
      message: error && safeMessages.includes(error.message)
        ? error.message
        : 'Unable to save invoice. Check the details and retry.'
    }
  }

  return {
    ok: true as const,
    version: Number(data),
  }
}

export async function addSalesCategory(name: string) {

  const session = await financeSession()

  if (!session) return {
    ok: false as const,
    message: 'Finance access required.'
  }

  const { data, error } = await session.supabase.rpc(
    'finance_add_service_category',
    { p_name: name }
  )

  if (error || typeof data !== 'string') {

    return {
      ok: false as const,
      message: error?.code === '23505'
        ? 'This category already exists.'
        : 'Unable to add service category.'
    }
  }

  return {
    ok: true as const,
    name: data,
  }
}

export async function loadSalesDraft(
  id: string
): Promise<SalesDraft | null> {

  const session = await financeSession()

  if (!session ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  ) return null

  const { data, error } = await session.supabase
    .from('finance_sales_drafts')
    .select(
      'id,version,customer_name,invoice_date,sales_channel,discount:discount::text,lines'
    )
    .eq('id', id)
    .single()

  if (error || !data || !Array.isArray(data.lines)) {
    return null
  }

  return {
    id: data.id,
    version: data.version,
    customer_name: data.customer_name,
    invoice_date: data.invoice_date,
    sales_channel: data.sales_channel,
    discount: String(data.discount),
    lines: data.lines.map((line: {
      description: string
      category: string
      quantity: number
      unit_price: string
    }) => ({
      description: line.description,
      category: line.category,
      quantity: String(line.quantity),
      unit_price: String(line.unit_price),
    })),
  }
}
