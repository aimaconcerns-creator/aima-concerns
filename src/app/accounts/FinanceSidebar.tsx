import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import SalesSidebarDropdown from './SalesSidebarDropdown'
import PurchaseSidebarDropdown from './PurchaseSidebarDropdown'

export const groups = [
  {
    title: 'WORKSPACE',
    items: [
      { id: 'overview', name: 'Overview', icon: '01' },
      { id: 'sales', name: 'Sales', icon: '02' },
      { id: 'purchases', name: 'Purchases', icon: '03' },
      { id: 'receivables', name: 'Receivables', icon: '04' },
      { id: 'payables', name: 'Payables', icon: '05' },
      { id: 'bank', name: 'Bank & Cash', icon: '06' },
    ],
  },
  {
    title: 'ACCOUNTING',
    items: [
      { id: 'vouchers', name: 'Vouchers', icon: '07' },
      { id: 'ledger', name: 'General Ledger', icon: '08' },
      { id: 'parties', name: 'Party Management', icon: '09' },
      { id: 'wallets', name: 'Customer Wallets', icon: '10' },
      { id: 'agencies', name: 'Agency Accounts', icon: '11' },
      { id: 'expenses', name: 'Expenses', icon: '12' },
    ],
  },
  {
    title: 'CONTROL & REPORTING',
    items: [
      { id: 'chart', name: 'Chart of Accounts', icon: '13' },
      { id: 'reconciliation', name: 'Reconciliation', icon: '14' },
      { id: 'reports', name: 'Financial Reports', icon: '15' },
      { id: 'audit', name: 'Audit Logs', icon: '16' },
    ],
  },
]

async function logout() {
  'use server'

  const supabase = await createClient()
  const { error } = await supabase.auth.signOut({ scope: 'local' })

  if (error) {
    throw new Error('Unable to sign out. Please try again.')
  }

  redirect('/admin-login')
}

export default function FinanceSidebar({
  selected,
  name,
  role,
}: {
  selected: string
  name: string
  role: string
}) {
  return (
    <aside className="fin-sidebar">
      <div className="fin-brand">
        <div className="fin-logo">
          <img src="/logo.png" alt="AIMA CONCERNS" />
        </div>
        <strong>AIMA CONCERNS</strong>
        <small>FINANCE ERP</small>
      </div>

      <nav className="fin-nav">
        {groups.map(group => (
          <div className="fin-group" key={group.title}>
            <div className="fin-group-title">{group.title}</div>

            {group.items.map(item => (
              item.id === 'sales' ? (
    <SalesSidebarDropdown
      key={item.id}

    />
  ) : (item.id === 'purchases' ? (
    <PurchaseSidebarDropdown key={item.id} />
  ) :
    <Link
                key={item.id}
                href={item.id === 'overview'
                  ? '/accounts'
                  : `/accounts?section=${item.id}`}
                className={`fin-nav-link ${
                  selected === item.id ? 'active' : ''
                }`}
                aria-current={selected === item.id ? 'page' : undefined}
              >
                <span className="fin-nav-number">{item.icon}</span>
                {item.name}
              </Link>
  )
            ))}
          </div>
        ))}
      </nav>

      <div className="fin-sidebar-bottom">
        <div className="fin-profile">
          <div className="fin-avatar">
            {name.charAt(0).toUpperCase()}
          </div>
          <div>
            <strong>{name}</strong>
            <small>{role}</small>
          </div>
        </div>

        {role === 'Super Admin' && (
          <Link className="fin-back" href="/admin">
            Return to Super Admin
          </Link>
        )}

        <form action={logout}>
          <button className="fin-logout" type="submit">
            Sign out
          </button>
        </form>
      </div>
    </aside>
  )
}
