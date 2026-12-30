import InvoiceRef from './InvoiceRef'
import Link from 'next/link'
import { getStaffSession } from '@/lib/dashboard-staff-session'
import LedgerExport from './LedgerExport'
import './general-ledger.css'

type Filters = {
  account?: string
  from?: string
  to?: string
  offset?: string
}

type LedgerData = {
  accounts: {
    code: number
    name: string
    active: boolean
  }[]

  selected: {
    code: number
    name: string
    opening: string
    debits: string
    credits: string
    closing: string
  }

  entries: {
    journal_id: string
    date: string
    reference: string
    description: string
    line_description: string | null
    status: string
    debit: string
    credit: string
    balance: string
  }[]

  entry_count: number

  trial_balance: {
    code: number
    name: string
    category: string
    opening: string
    debits: string
    credits: string
    closing_debit: string
    closing_credit: string
  }[]

  totals: {
    debits: string
    credits: string
    closing_debit: string
    closing_credit: string
    balanced: boolean
  }
}

function validDate(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) return false

  const parsed = new Date(value + 'T00:00:00Z')

  return !Number.isNaN(parsed.getTime())
    && parsed.toISOString().slice(0, 10) === value
}

function money(value: string) {
  const negative = value.startsWith('-')

  const [whole, decimal = ''] =
    value.replace(/^-/, '').split('.')

  return (negative ? '-' : '') +
    whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') +
    '.' + decimal.padEnd(2, '0')
}

function balance(value: string) {
  const absolute = value.replace(/^-/, '')

  if (!/[1-9]/.test(absolute)) return '0.00'

  return money(absolute) +
    (value.startsWith('-') ? ' Cr' : ' Dr')
}

export default async function LedgerWorkspace({
  filters,
}: {
  filters: Filters
}) {

  const { supabase, user, staff } =
    await getStaffSession()

  if (!user || !staff ||
    !['Super Admin', 'Accounts Officer'].includes(staff.role)
  ) return null

  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

  const from = filters.from ?? today.slice(0, 7) + '-01'
  const to = filters.to ?? today

  const account = filters.account === undefined
    ? 1100
    : Number(filters.account)

  const offset = filters.offset === undefined
    ? 0
    : Number(filters.offset)

  if (
    !validDate(from) ||
    !validDate(to) ||
    from > to ||
    !Number.isInteger(account) ||
    account < 1000 ||
    account > 7999 ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > 1000000
  ) {
    return (
      <section className="fin-card">
        <h2>Invalid reporting filters</h2>
        <Link href="/accounts?section=ledger">
          Reset General Ledger
        </Link>
      </section>
    )
  }

  const { data, error } = await supabase.rpc(
    'finance_get_ledger',
    {
      p_account: account,
      p_from: from,
      p_to: to,
      p_offset: offset,
    }
  )

  if (error || !data || !data.selected) {
    return (
      <section className="fin-card">
        <h2>Unable to load General Ledger</h2>
        <p>Check the selected account or contact your administrator.</p>
        <Link href="/accounts?section=ledger">
          Reset General Ledger
        </Link>
      </section>
    )
  }

  const report = data as LedgerData
  const selected = report.selected

  function pageLink(nextOffset: number) {
    const params = new URLSearchParams({
      section: 'ledger',
      account: String(account),
      from,
      to,
      offset: String(nextOffset),
    })

    return '/accounts?' + params.toString()
  }

  const statementCSV = [
    ['AIMA CONCERNS - General Ledger'],
    [String(account), selected.name],
    ['From', from, 'To', to],
    ['Scope', 'ERP posted journals only'],
    ['Opening balance', selected.opening],
    ['Period debits', selected.debits],
    ['Period credits', selected.credits],
    ['Closing balance', selected.closing],
    ['Date', 'Reference', 'Description', 'Status',
      'Debit', 'Credit', 'Running balance'],
    ...report.entries.map(row => [
      row.date,
      row.reference,
      row.line_description || row.description,
      row.status,
      row.debit,
      row.credit,
      row.balance,
    ]),
  ]

  const trialCSV = [
    ['AIMA CONCERNS - Trial Balance'],
    ['From', from, 'To', to],
    ['Scope', 'ERP posted journals only'],
    ['Code', 'Account', 'Opening balance', 'Period debit',
      'Period credit', 'Closing debit', 'Closing credit'],
    ...report.trial_balance.map(row => [
      String(row.code),
      row.name,
      row.opening,
      row.debits,
      row.credits,
      row.closing_debit,
      row.closing_credit,
    ]),
    ['TOTAL', '', '', report.totals.debits,
      report.totals.credits,
      report.totals.closing_debit,
      report.totals.closing_credit],
  ]

  return (
    <div className="gl">

      <section className="fin-card gl-scope">
        <strong>ERP Accounting Records</strong>
        <p>
          These reports include posted ERP journals only.
          Existing Office ledgers and historical opening
          balances have not yet been migrated.
        </p>
      </section>

      <section className="fin-card gl-no-print">

        <form action="/accounts" method="get" className="gl-filter">
          <input type="hidden" name="section" value="ledger" />

          <label>
            Ledger account
            <select name="account" defaultValue={account}>
              {report.accounts.map(a => (
                <option key={a.code} value={a.code}>
                  {a.code} · {a.name}
                  {!a.active ? ' (Inactive)' : ''}
                </option>
              ))}
            </select>
          </label>

          <label>
            From
            <input type="date" name="from"
              defaultValue={from} required />
          </label>

          <label>
            To
            <input type="date" name="to"
              defaultValue={to} required />
          </label>

          <button type="submit">Apply Filters</button>
        </form>

      </section>

      <section className="gl-report">

        <div className="gl-heading">
          <div>
            <h2>{selected.code} · {selected.name}</h2>
            <p>{from} to {to} · PKR</p>
          </div>
        </div>

        <div className="gl-metrics">
          {[
            ['Opening Balance', balance(selected.opening)],
            ['Total Debits', money(selected.debits)],
            ['Total Credits', money(selected.credits)],
            ['Closing Balance', balance(selected.closing)],
          ].map(([label, value]) => (
            <div className="fin-card gl-metric" key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </div>

        <section className="fin-card">

          <div className="gl-heading">
            <div>
              <h2>Account Statement</h2>
              <p>
                {report.entry_count} transaction lines ·
                Export includes the displayed page
              </p>
            </div>

            <LedgerExport
              filename={`ledger-${account}-${from}-${offset}.csv`}
              rows={statementCSV}
            />
          </div>

          <div className="gl-table-wrap">

            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Reference</th>
                  <th>Description</th>
                  <th>Status</th>
                  <th>Debit</th>
                  <th>Credit</th>
                  <th>Balance</th>
                </tr>
              </thead>

              <tbody>
                {report.entries.map((row, i) => (
                  <tr key={`${row.journal_id}-${i}`}>
                    <td>{row.date}</td>
                    <td><InvoiceRef value={row.reference}/></td>
                    <td>{row.line_description || row.description}</td>
                    <td>{row.status}</td>
                    <td className="gl-number">{money(row.debit)}</td>
                    <td className="gl-number">{money(row.credit)}</td>
                    <td className="gl-number">{balance(row.balance)}</td>
                  </tr>
                ))}

                {!report.entries.length && (
                  <tr>
                    <td colSpan={7} className="gl-empty">
                      No posted transaction lines on this page.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

          </div>

          <p className="gl-note">
            Reversal labels reflect current transaction status.
            Financial balances follow the selected accounting dates.
          </p>

          <div className="gl-pagination gl-no-print">

            <span>
              {report.entries.length
                ? `${offset + 1}–${offset + report.entries.length}`
                : '0'} of {report.entry_count}
            </span>

            {offset > 0 && (
              <Link href={pageLink(Math.max(0, offset - 100))}>
                Previous
              </Link>
            )}

            {offset + 100 < report.entry_count &&
              offset < 1000000 && (
              <Link href={pageLink(offset + 100)}>
                Next
              </Link>
            )}

          </div>

        </section>
      </section>

      <section className="fin-card gl-report">

        <div className="gl-heading">

          <div>
            <h2>Trial Balance</h2>
            <p>All posting accounts · {from} to {to}</p>
          </div>

          <LedgerExport
            filename={`trial-balance-${from}-${to}.csv`}
            rows={trialCSV}
          />

        </div>

        <div className={
          report.totals.balanced
            ? 'gl-balanced'
            : 'gl-unbalanced'
        }>
          {report.totals.balanced
            ? 'ERP trial balance reconciled'
            : 'Warning: ERP trial balance does not reconcile'}
        </div>

        <div className="gl-table-wrap">

          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Account</th>
                <th>Opening</th>
                <th>Period Debit</th>
                <th>Period Credit</th>
                <th>Closing Debit</th>
                <th>Closing Credit</th>
              </tr>
            </thead>

            <tbody>

              {report.trial_balance.map(row => (
                <tr key={row.code}>
                  <td>
                    <Link href={
                      `/accounts?section=ledger&account=${row.code}&from=${from}&to=${to}`
                    }>
                      {row.code}
                    </Link>
                  </td>
                  <td>{row.name}</td>
                  <td className="gl-number">{balance(row.opening)}</td>
                  <td className="gl-number">{money(row.debits)}</td>
                  <td className="gl-number">{money(row.credits)}</td>
                  <td className="gl-number">{money(row.closing_debit)}</td>
                  <td className="gl-number">{money(row.closing_credit)}</td>
                </tr>
              ))}

            </tbody>

            <tfoot>
              <tr>
                <th colSpan={3}>Total</th>
                <th>{money(report.totals.debits)}</th>
                <th>{money(report.totals.credits)}</th>
                <th>{money(report.totals.closing_debit)}</th>
                <th>{money(report.totals.closing_credit)}</th>
              </tr>
            </tfoot>

          </table>

        </div>

      </section>

    </div>
  )
}
