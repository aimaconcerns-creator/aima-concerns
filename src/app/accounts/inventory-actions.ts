'use server'

import {getStaffSession} from '@/lib/dashboard-staff-session'

export type InventoryInput = {
  id:string
  mode:'Purchase'|'Sold'|'Write Off'
  supplier:string
  supplierReference:string
  batchReference:string
  airline:string
  route:string
  date:string
  departure:string
  quantity:number
  unitCost:string
  batch:string
  invoice:string
  reference:string
}

export async function postInventory(input:InventoryInput){

  const {supabase,user,staff}=await getStaffSession()

  if(!user||!staff||
    !['Accounts Officer','Super Admin'].includes(staff.role))
    throw new Error('Finance access required.')

  const {data:allowed,error:authError}=
    await supabase.rpc('can_access_accounts')

  if(authError||allowed!==true)
    throw new Error('Finance access required.')

  if(!['Purchase','Sold','Write Off'].includes(input.mode))
    return {
      ok:false as const,
      uncertain:false,
      message:'Invalid inventory operation.'
    }

  let saleId:string|null=null

  if(input.mode==='Sold'){

    const {data,error}=await supabase
      .from('finance_sales_invoices')
      .select('id')
      .eq('invoice_number',input.invoice.trim().toUpperCase())
      .maybeSingle()

    if(error) throw new Error('Invoice lookup failed.')

    if(!data) return {
      ok:false as const,
      uncertain:false,
      message:'Issued sales invoice not found.'
    }

    saleId=data.id
  }

  const result=input.mode==='Purchase'
    ?await supabase.rpc('finance_purchase_inventory',{
      p_id:input.id,
      p_supplier:input.supplier,
      p_supplier_reference:input.supplierReference,
      p_batch_reference:input.batchReference,
      p_airline:input.airline,
      p_route:input.route,
      p_purchase_date:input.date,
      p_departure_date:input.departure,
      p_quantity:input.quantity,
      p_unit_cost:input.unitCost,
    })
    :await supabase.rpc('finance_post_inventory_movement',{
      p_id:input.id,
      p_batch:input.batch,
      p_type:input.mode,
      p_date:input.date,
      p_quantity:input.quantity,
      p_sales_invoice:saleId,
      p_reference:input.reference,
    })

  const number=input.mode==='Purchase'
    ?result.data?.number
    :result.data

  if(result.error||!number){

    const messages=[
      'Insufficient inventory quantity.',
      'Quantity exceeds unallocated airline invoice quantity.',
      'Cost date must match sales invoice date.',
      'Returned sales require manual review.',
      'Movement date precedes inventory purchase.',
      'Sale is after batch departure.',
      'Invalid inventory purchase details.',
      'Invalid inventory movement.',
    ]

    return {
      ok:false as const,
      uncertain:!result.error||![
        'P0001','23505','55000','23514',
        '42501','22003','22P02'
      ].includes(result.error.code),
      message:result.error?.code==='23505'
        ?'Duplicate inventory or supplier reference.'
        :result.error?.code==='55000'
          ?'Check the accounting period.'
          :result.error&&messages.includes(result.error.message)
            ?result.error.message
            :'Unable to confirm inventory posting.'
    }
  }

  return {ok:true as const,number:String(number)}
}
