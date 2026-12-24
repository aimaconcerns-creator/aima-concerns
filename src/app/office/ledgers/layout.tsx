import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { getStaffSession } from '@/lib/dashboard-staff-session'

export default async function FinanceProtectionLayout({
  children,
}: {
  children: ReactNode
}) {
  const { user, staff } = await getStaffSession()

  if (!user || !staff) {
    redirect('/admin-login')
  }

  if (staff.role === 'Office') {
    redirect('/office')
  }

  if (staff.role !== 'Super Admin') {
    redirect('/admin-login')
  }

  return <>{children}</>
}
