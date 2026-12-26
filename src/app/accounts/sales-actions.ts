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


export async function searchSalesParties(
  search: string,
  offset = 0
) {
  const session = await financeSession()

  if (!session) return {
    ok: false as const,
    message: 'Finance access required.',
  }

  const { data, error } = await session.supabase.rpc(
    'finance_get_sales_parties',
    {
      p_search: search,
      p_offset: offset,
    }
  )

  if (error || !Array.isArray(data)) return {
    ok: false as const,
    message: 'Unable to search party accounts.',
  }

  return {
    ok: true as const,
    parties: data as { id: string; name: string }[],
  }
}


export async function issueSalesInvoice(
  id: string,
  version: number,
  partyId: string,
  confirmed: boolean
) {
  const session = await financeSession()

  if (!session) return {
    ok: false as const,
    message: 'Finance access required.',
  }

  const { data, error } = await session.supabase.rpc(
    'finance_issue_sales_invoice',
    {
      p_id: id,
      p_version: version,
      p_party_id: partyId,
      p_confirm_new_earned_sale: confirmed,
    }
  )

  if (error || !data?.invoice_number) {

    const safeMessages = [
      'Invoice has already been issued.',
      'Invoice draft not found.',
      'Draft changed. Reload before posting.',
      'Invoice total must be greater than zero.',
      'Party account not found.',
      'Confirm this is a new earned sale before posting.',
    ]

    return {
      ok: false as const,
      message: error && safeMessages.includes(error.message)
        ? error.message
        : error?.code === '55000'
          ? 'Posting blocked. Check the accounting period and invoice status.'
          : 'Unable to issue invoice. Check the details before retrying.',
    }
  }

  return {
    ok: true as const,
    invoiceNumber: String(data.invoice_number),
  }
}

export async function postSalesDirect(input:SalesDraft,partyId:string,earned:boolean) {
  const session=await financeSession()
  if(!session)return {ok:false as const,uncertain:false,message:'Finance access required.'}
  const {data,error}=await session.supabase.rpc('finance_save_post_18e',{
    p_id:input.id,p_version:input.version,p_party:partyId,p_customer:input.customer_name,
    p_date:input.invoice_date,p_channel:input.sales_channel,p_discount:input.discount,
    p_lines:input.lines,p_earned:earned
  })
  if(!error&&data?.invoice_number)return {ok:true as const,number:String(data.invoice_number)}
  const safe=[
    'Invalid invoice details.','Invalid invoice line.','Invalid service category.',
    'Invalid quantity or price.','Invalid invoice total or discount.',
    'Draft changed. Reload it before editing.','Invoice draft not found.',
    'Invoice has already been issued.','Draft changed. Reload before posting.',
    'Party details changed. Select the party again.','Party account not found.',
    'Invoice total must be greater than zero.','Finance access required.'
  ]
  const code=error?.code??''
  const known=['P0001','42501','55000','23505','23514','23503','22003','22P02','PGRST202','42883'].includes(code)
  const message=code==='55000'?'Check that the accounting period is open for this invoice date.':
    code==='PGRST202'||code==='42883'?'Apply the quick posting SQL in Supabase first.':
    error&&safe.includes(error.message)?error.message:'Check the invoice details and accounting period.'
  return {ok:false as const,uncertain:!known,message}
}
