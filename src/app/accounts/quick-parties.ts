import { createClient } from '@/utils/supabase/client'

export type LookupParty={id:string;name:string}
export async function lookupParties(search:string,signal?:AbortSignal){
  const request=createClient().rpc('finance_get_sales_parties',{p_search:search,p_offset:0})
  const {data,error}=await (signal?request.abortSignal(signal):request)
  if(error||!Array.isArray(data))throw new Error('Party lookup unavailable')
  return data.map((row:LookupParty)=>({id:row.id,name:row.name}))
}
export function filterParties(rows:LookupParty[],search:string){
  const key=search.trim().toLowerCase()
  return key?rows.filter(row=>row.name.toLowerCase().includes(key)):rows
}
