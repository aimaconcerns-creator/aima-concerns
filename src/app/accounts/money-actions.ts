'use server'

import {getStaffSession} from '@/lib/dashboard-staff-session'

async function session() {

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

export async function createMoneyAccount(input:{
  name:string
  type:'Bank'|'Cash'
  bank:string
  reference:string
}) {

  const {supabase}=await session()

  const {data,error}=await supabase.rpc(
    'finance_create_money_account',
    {
      p_name:input.name,
      p_type:input.type,
      p_bank:input.bank,
      p_reference:input.reference,
    }
  )

  if(error||!data) return {
    ok:false as const,
    message:error?.code==='23505'
      ?'Account name already exists.'
      :'Unable to create account. Check the details.',
  }

  return {ok:true as const}
}

export async function postMoneyTransfer(input:{
  id:string
  from:string
  to:string
  date:string
  amount:string
  reference:string
}) {

  const {supabase}=await session()

  const {data,error}=await supabase.rpc(
    'finance_post_money_transfer',
    {
      p_id:input.id,
      p_from:input.from,
      p_to:input.to,
      p_date:input.date,
      p_amount:input.amount,
      p_reference:input.reference,
    }
  )

  if(error||!data) return {
    ok:false as const,
    uncertain:!error||![
      'P0001','23505','55000',
      '23514','42501','22P02'
    ].includes(error.code),
    message:error?.code==='55000'
      ?'Check the accounting period.'
      :'Unable to confirm transfer.',
  }

  return {
    ok:true as const,
    number:String(data),
  }
}
