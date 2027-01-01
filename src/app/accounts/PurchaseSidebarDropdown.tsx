'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import './sales-sidebar.css'

export default function PurchaseSidebarDropdown() {

  const params = useSearchParams()

  const register = usePathname() === '/accounts/invoice-register' && params.get('kind') === 'purchase'
  const active = register || params.get('section') === 'purchases'

  const view = params.get('purchaseView')

  return (
    <details className="fin-sales-menu" open={active}>

      <summary className="fin-nav-link">

        <svg width="18" height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6">
          <path d="M4 7h16l1 14H3L4 7Z"/>
          <path d="M8 9V6a4 4 0 0 1 8 0v3"/>
        </svg>

        <span>Purchases</span>

        <span className="fin-sales-chevron">›</span>

      </summary>

      <div className="fin-sales-submenu">

        <Link
          href="/accounts?section=purchases&purchaseView=invoice"
          className={`fin-sales-child ${
            active && !register && view !== 'return' && view !== 'inventory' ? 'selected' : ''
          }`}
        >
          Purchase Invoice
        </Link>
        <Link aria-current={register?'page':undefined} className={register?'fin-sales-child selected':'fin-sales-child'} href="/accounts/invoice-register?kind=purchase">Purchase Invoice Register</Link>

        <Link
          href="/accounts?section=purchases&purchaseView=return"
          className={`fin-sales-child ${
            active && view === 'return' ? 'selected' : ''
          }`}
        >
          Purchase Return
        </Link>

        <Link
          href="/accounts?section=purchases&purchaseView=inventory"
          className={`fin-sales-child ${
            active && view === 'inventory' ? 'selected' : ''
          }`}
        >
          Airline Seat Inventory
        </Link>

      </div>

    </details>
  )
}
