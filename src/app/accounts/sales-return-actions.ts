'use server'

import type {ReturnReview} from './ReturnUnits'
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
    'finance_return_review_17t',
    { p_number: number }
  )

  if (error) return {
    ok: false as const,
    message: error.message==='Costed ticket requires inventory review.' ? error.message : 'Unable to search invoice.',
  }

  if (!data) return {
    ok: false as const,
    message: 'Invoice not found.',
  }

  const {data:units,error:failed}=await supabase.rpc('finance_return_units_19',{p_kind:'SR',p_id:data.id})
  if(failed||!Array.isArray(units?.rows))throw Error('Return review unavailable')
  return {
    ok: true as const,
    invoice: {...data,review:units} as {
      review:ReturnReview
      id: string
      invoice_number: string
      invoice_date: string
      customer_name: string
      total: string
      returned: string
      remaining: string
      min_date: string
      outstanding: string
      destinations: {id:string;method:string;label:string}[]
      snapshot: string
    },
  }
}

export async function postSalesReturn(input: {
  units?:number[]
  requestId: string
  invoiceId: string
  date: string
  amount: string
  fee:string
  reference:string
  destination:string
  snapshot:string
  reason: string
  confirmed: boolean
}) {

  const { supabase } = await session()

  const { data, error } = await supabase.rpc(
    input.units?'finance_sales_units_19':'finance_return_post_17t',
    {
      ...(input.units?{p_units:input.units}:{}),
      p_request: input.requestId,
      p_invoice: input.invoiceId,
      p_date: input.date,
      p_gross: input.amount, p_fee:input.fee, p_route:input.destination, p_reference:input.reference,p_snapshot:input.snapshot,
      p_reason: input.reason,
      p_confirm: input.confirmed,
    }
  )

  if (error || !data?.return_number) {

    const messages = [
      'Quantity exceeds remaining units. Reload the invoice.',
      'Credit exceeds the unpaid purchase balance.',
      'Return exceeds available inventory.',
      'Reload the original invoice.',
      'Check or shorten the return reason.',
      'Reload invoice and review balances.',
      'Check refund destination and reference.',
      'Costed ticket requires inventory review.',
      'Return no longer matches invoice.',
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
          : error?.code==='23505' ? 'Reference or request already used. Check the register.' : 'Posting unconfirmed. Check the register before retrying.',
    }
  }

  return {
    ok: true as const,
    number: String(data.return_number),
  }
}
