'use server'

import {getStaffSession} from '@/lib/dashboard-staff-session'

async function session(){

  const s=await getStaffSession()

  if(!s.user||!s.staff||
    !['Accounts Officer','Super Admin'].includes(s.staff.role))
    throw new Error('Finance access required.')

  const {data,error}=await s.supabase.rpc(
    'can_access_accounts'
  )

  if(error||data!==true)
    throw new Error('Finance access required.')

  return s
}

export async function allocateMoneyLine(input:{
  line:string
  account:string
  note:string
}){

  const {supabase}=await session()

  const {data,error}=await supabase.rpc(
    'finance_allocate_money_line',
    {
      p_line:input.line,
      p_account:input.account,
      p_note:input.note,
    }
  )

  if(error||data!==true)
    return {
      ok:false as const,
      message:'Unable to allocate entry. Refresh and check its status.',
    }

  return {ok:true as const}
}

export async function saveBalanceComparison(input:{
  id:string
  account:string
  date:string
  actual:string
  reference:string
  notes:string
}){

  const {supabase}=await session()

  const {data,error}=await supabase.rpc(
    'finance_save_balance_comparison',
    {
      p_id:input.id,
      p_account:input.account,
      p_date:input.date,
      p_actual:input.actual,
      p_reference:input.reference,
      p_notes:input.notes,
    }
  )

  if(error||!data)
    return {
      ok:false as const,
      uncertain:!error||![
        'P0001','23505','23514',
        '42501','22P02','22003'
      ].includes(error.code),
      message:'Unable to confirm balance comparison.',
    }

  return {ok:true as const}
}
