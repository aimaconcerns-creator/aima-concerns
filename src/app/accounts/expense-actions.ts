'use server'

import {getStaffSession} from '@/lib/dashboard-staff-session'

export type ExpenseInput={
  id:string
  date:string
  code:number
  account:string
  payee:string
  description:string
  amount:string
  reference:string
  salaryMonth:string|null
}

export async function postExpense(input:ExpenseInput){

  const {supabase,user,staff}=await getStaffSession()

  if(!user||!staff||
     !['Accounts Officer','Super Admin'].includes(staff.role))
    throw new Error('Finance access required.')

  const {data:allowed,error:authError}=
    await supabase.rpc('can_access_accounts')

  if(authError||allowed!==true)
    throw new Error('Finance access required.')

  const {data,error}=await supabase.rpc(
    'finance_post_expense',
    {
      p_id:input.id,
      p_date:input.date,
      p_code:input.code,
      p_money_account:input.account,
      p_payee:input.payee,
      p_description:input.description,
      p_amount:input.amount,
      p_reference:input.reference,
      p_salary_month:input.salaryMonth,
    }
  )

  if(error||!data){

    const messages=[
      'Invalid expense details.',
      'Invalid salary month.',
      'Invalid payment account.',
      'Expense request already used.',
    ]

    return {
      ok:false as const,
      uncertain:!error||![
        'P0001','23505','55000',
        '23514','42501','22003','22P02'
      ].includes(error.code),
      message:error?.code==='23505'
        ?'This payment reference already exists for the account.'
        :error?.code==='55000'
          ?'Check the accounting period.'
          :error&&messages.includes(error.message)
            ?error.message
            :'Unable to confirm expense posting.',
    }
  }

  return {
    ok:true as const,
    number:String(data),
  }
}
