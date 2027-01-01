import { cache } from 'react'
import { getStaffSession } from '@/lib/dashboard-staff-session'

// React shares this result only within the current server render.
export const financeAccess=cache(async()=>{
  const {supabase,user,staff}=await getStaffSession()
  if(!user||!staff||!['Super Admin','Accounts Officer'].includes(staff.role))return false
  const {data,error}=await supabase.rpc('can_access_accounts')
  return !error&&data===true
})
