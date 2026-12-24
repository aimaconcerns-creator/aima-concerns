import SalesInvoiceWorkspace from './SalesInvoiceWorkspace'
import './sales-sidebar.css'

export default function SalesNavigation({
  view,
}: {
  view?: string
}) {

  if (view === 'return') {
    return (
      <section className="fin-card">
        <h2>Sales Return</h2>
        <p>
          Sales returns, credit notes and refunds
          will be linked to issued sales invoices.
        </p>
        <p>
          Return posting is not yet enabled.
        </p>
      </section>
    )
  }

  return <SalesInvoiceWorkspace />
}
