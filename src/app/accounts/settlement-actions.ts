'use server'

import { getStaffSession } from '@/lib/dashboard-staff-session'

async function financeSession() {

  const session = await getStaffSession()

  if (!session.user || !session.staff ||
      !['Accounts Officer','Super Admin']
        .includes(session.staff.role)) {
    throw new Error('Finance access required.')
  }

  const { data,error } = await session.supabase.rpc(
    'can_access_accounts'
  )

  if (error || data !== true) {
    throw new Error('Finance access required.')
  }

  return session
}

export type SettlementInvoice = {
  id: string
  number: string
  date: string
  party: string
  total: string
  settled: string
  returned: string
  outstanding: string
}

export type VoucherRecord = {
  id: string
  voucher_number: string
  voucher_date: string
  invoice_number: string
  party_name: string
  payment_method: string
  transaction_reference: string
  amount: string
}

export type VoucherInput = {
  id: string
  type: 'RV' | 'PV'
  invoice: string
  partyId?: string
  date: string
  method: 'Cash' | 'Bank'
  account: string
  reference: string
  amount: string
}

export async function findSettlementInvoice(
  type: 'RV'|'PV',
  number: string
) {

  const { supabase } = await financeSession()

  const { data,error } = await supabase.rpc(
    'finance_get_settlement_invoice',
    {
      p_type:type,
      p_number:number.trim().toUpperCase(),
    }
  )

  if (error) return {
    ok:false as const,
    message:'Invoice search failed.',
  }

  if (!data) return {
    ok:false as const,
    message:'Invoice not found.',
  }

  return {
    ok:true as const,
    invoice:data as SettlementInvoice,
  }
}

export async function postSettlementVoucher(
  input:VoucherInput
) {

  const { supabase } = await financeSession()

  const { data,error } = await supabase.rpc(
    input.partyId ? 'finance_post_party_voucher' : 'finance_post_named_settlement',
    {
      p_id:input.id,
      p_type:input.type,
      ...(input.partyId ? {p_party:input.partyId} : {p_invoice:input.invoice}),
      p_date:input.date,
      p_method:input.method,
      p_reference:input.reference,
      p_amount:input.amount,
      p_account:input.account,
    }
  )

  if (error || !data?.number) {

    const messages = [
      'Invalid voucher details.',
      'Party account not found.',
      'Select a valid bank or cash account.',
      'Voucher request already used.',
      'Amount exceeds outstanding balance.',
      'Sales invoice not found.',
      'Purchase invoice not found.',
      'Voucher date precedes an existing invoice transaction.',
    ]

    const known = !!error && [
      'P0001','23505','55000',
      '42501','22003','22P02','23514','23503'
    ].includes(error.code)

    return {
      ok:false as const,
      uncertain:!known,
      message:error?.code === '23505'
        ? 'Transaction reference already recorded.'
        :error?.code === '55000'
          ? 'Accounting period is closed or unavailable.'
          :error && messages.includes(error.message)
            ? error.message
            :'Unable to confirm voucher posting.',
    }
  }

  return {
    ok:true as const,
    number:String(data.number),
  }
}

export async function openPartyInvoices(mode:'RV'|'PV',party:string,page:number){
  const {supabase}=await financeSession()
  if(!Number.isSafeInteger(page)||page<0||page>100000||!['RV','PV'].includes(mode)) throw Error()
  const {data,error}=await supabase.from('finance_open_invoices')
    .select('invoice_id,invoice_number,invoice_date,outstanding:outstanding::text')
    .eq('party_id',party).eq('ledger_type',mode==='RV'?'AR':'AP')
    .gt('outstanding',0).order('invoice_date').order('invoice_number').order('invoice_id')
    .range(page*20,page*20+20)
  if(error||!data) throw Error()
  return data as {invoice_id:string,invoice_number:string,invoice_date:string,outstanding:string}[]
}
