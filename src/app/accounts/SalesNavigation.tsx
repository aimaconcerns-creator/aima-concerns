import SalesInvoiceWorkspace from './SalesInvoiceWorkspace'
import SalesReturnWorkspace from './SalesReturnWorkspace'
import './sales-sidebar.css'

export default function SalesNavigation({
  view,
}: {
  view?: string
}) {

  if (view === 'return') {
    return <SalesReturnWorkspace />
  }

  return <SalesInvoiceWorkspace />
}
