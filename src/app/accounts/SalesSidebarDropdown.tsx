'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import './sales-sidebar.css'

export default function SalesSidebarDropdown() {

  const params = useSearchParams()
  const register = usePathname() === '/accounts/invoice-register' && params.get('kind') === 'sales'
  const active = register || params.get('section') === 'sales'
  const view = params.get('salesView')


  return (
    <details className="fin-sales-menu" open={active}>

      <summary className={`fin-nav-link ${
        active ? 'active' : ''
      }`}>

        <svg width="18" height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round">
          <path d="M3 3h2l2 12h13l2-9H6"/>
          <circle cx="9" cy="20" r="1"/>
          <circle cx="19" cy="20" r="1"/>
        </svg>

        <span>Sales</span>

        <svg className="fin-sales-chevron"
          width="14" height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2">
          <path d="m9 18 6-6-6-6"/>
        </svg>

      </summary>

      <div className="fin-sales-submenu">

        <Link
          href="/accounts?section=sales&salesView=invoice"
          className={`fin-sales-child ${
            active && !register && view !== 'return' ? 'selected' : ''
          }`}
          aria-current={
            active && !register && view !== 'return' ? 'page' : undefined
          }
        >
          Sales Invoice
        </Link>
        <Link aria-current={register?'page':undefined} className={register?'fin-sales-child selected':'fin-sales-child'} href="/accounts/invoice-register?kind=sales">Sales Invoice Register</Link>

        <Link
          href="/accounts?section=sales&salesView=return"
          className={`fin-sales-child ${
            active && view === 'return' ? 'selected' : ''
          }`}
          aria-current={
            active && view === 'return' ? 'page' : undefined
          }
        >
          Sales Return
        </Link>

      </div>

    </details>
  )
}

