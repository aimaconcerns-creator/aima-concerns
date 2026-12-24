'use server'

import { getStaffSession } from '@/lib/dashboard-staff-session'

export type PartyProfile = {
  id: string
  version: number
  party_code: string
  name: string
  category: string
  contact_person: string
  phone: string
  email: string
  address: string
  tax_number: string
  note: string
  payment_terms: number
  credit_limit: string
}

export async function savePartyProfile(
  profile: PartyProfile
) {

  const {supabase,user,staff}=await getStaffSession()

  if (!user || !staff ||
      !['Accounts Officer','Super Admin']
        .includes(staff.role)) {

    return {
      ok:false as const,
      message:'Finance access required.',
    }
  }

  const {data,error}=await supabase.rpc(
    'finance_save_party_profile',
    {
      p_id:profile.id,
      p_version:profile.version,
      p_profile:profile,
    }
  )

  if(error||!data) {

    const messages=[
      'Invalid party profile.',
      'Invalid party details.',
      'Invalid payment terms.',
      'Party not found.',
      'A party with this name already exists.',
      'Party profile changed. Reload before editing.',
      'Party request already exists. Search before retrying.',
    ]

    return {
      ok:false as const,
      message:error&&messages.includes(error.message)
        ?error.message
        :'Unable to save party profile. Search before retrying.',
    }
  }

  return {
    ok:true as const,
    profile:data as PartyProfile,
  }
}
