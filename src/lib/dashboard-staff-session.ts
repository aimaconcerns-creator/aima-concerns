import { cache } from 'react'
import { createClient } from '@/utils/supabase/server'

export const getStaffSession = cache(async () => {
  const supabase = await createClient()

  const { data: { user }, error } =
    await supabase.auth.getUser()

  if (error || !user) {
    return { supabase, user: null, staff: null }
  }

  const { data: staff } = await supabase
    .from('staff')
    .select('*')
    .eq('id', user.id)
    .single()

  return { supabase, user, staff }
})
