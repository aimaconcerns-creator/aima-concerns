import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getStaffSession } from '@/lib/dashboard-staff-session'

export const dynamic = 'force-dynamic'

export default async function AccountsPage() {
  const { supabase, user, staff } = await getStaffSession()

  if (!user || !staff) {
    redirect('/admin-login')
  }

  const { data: allowed, error } =
    await supabase.rpc('can_access_accounts')

  if (error || allowed !== true) {
    redirect('/admin-login')
  }

  return (
    <main className="min-h-screen bg-[#f4f7f8] text-[#0d3b47]">

      <header className="border-b bg-white px-6 py-5">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <img
            src="/logo.png"
            alt="AIMA CONCERNS"
            className="h-16 w-auto object-contain"
          />

          <div className="text-right">
            <p className="font-semibold">
              {staff.full_name || 'Accounts Department'}
            </p>
            <p className="text-xs text-gray-500">
              {staff.role}
            </p>

            {staff.role === 'Super Admin' && (
              <Link
                href="/admin"
                className="text-xs font-medium text-[#2f7f7a]"
              >
                Back to Super Admin
              </Link>
            )}
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-7xl px-6 py-10">

        <div className="rounded-2xl bg-[#0d3b47] p-8 text-white">

          <p className="text-xs font-semibold tracking-widest text-[#d9a441]">
            AIMA CONCERNS
          </p>

          <h1 className="mt-3 text-3xl font-semibold">
            Accounts & Finance
          </h1>

          <p className="mt-3 text-sm text-white/70">
            Central financial management system
          </p>

        </div>

        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">

          {[
            'Sales',
            'Purchases',
            'Receivables',
            'Payables',
            'Bank & Cash',
            'Customer Wallets',
            'Travel Partner Accounts',
            'Party Ledgers',
            'Financial Reports',
          ].map(module => (
            <div
              key={module}
              className="rounded-xl border bg-white p-6 shadow-sm"
            >
              <h2 className="font-semibold">
                {module}
              </h2>

              <p className="mt-3 text-xs text-gray-400">
                Under development
              </p>
            </div>
          ))}

        </div>

      </section>
    </main>
  )
}
