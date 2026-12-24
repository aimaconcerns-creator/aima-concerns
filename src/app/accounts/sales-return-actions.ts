'use server'

import { getStaffSession } from '@/lib/dashboard-staff-session'

async function session() {
  const s = await getStaffSession()

  if (!s.user || !s.staff ||
    !['Super Admin', 'Accounts Officer'].includes(s.staff.role)
  ) throw new Error('Finance access required.')

  return s
}

export async function findReturnInvoice(number: string) {

  const { supabase } = await session()

  const { data, error } = await supabase.rpc(
    'finance_get_return_invoice',
    { p_number: number }
  )

  if (error) return {
    ok: false as const,
    message: 'Unable to search invoice.',
  }

  if (!data) return {
    ok: false as const,
    message: 'Invoice not found.',
  }

  return {
    ok: true as const,
    invoice: data as {
      id: string
      invoice_number: string
      invoice_date: string
      customer_name: string
      total: string
      returned: string
      remaining: string
    },
  }
}

export async function postSalesReturn(input: {
  requestId: string
  invoiceId: string
  date: string
  amount: string
  reason: string
  confirmed: boolean
}) {

  const { supabase } = await session()

  const { data, error } = await supabase.rpc(
    'finance_post_sales_return',
    {
      p_request_id: input.requestId,
      p_invoice_id: input.invoiceId,
      p_date: input.date,
      p_amount: input.amount,
      p_reason: input.reason,
      p_confirm_unpaid: input.confirmed,
    }
  )

  if (error || !data?.return_number) {

    const messages = [
      'Invalid return details.',
      'Return request already used.',
      'Original invoice not found.',
      'Return date cannot precede invoice date.',
      'Return exceeds available invoice balance.',
    ]

    return {
      ok: false as const,
      message: error && messages.includes(error.message)
        ? error.message
        : error?.code === '55000'
          ? 'Posting blocked. Check the accounting period.'
          : 'Unable to post sales return.',
    }
  }

  return {
    ok: true as const,
    number: String(data.return_number),
  }
}
