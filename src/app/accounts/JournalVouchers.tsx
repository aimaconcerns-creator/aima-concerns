'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  mutateVoucher,
  loadVoucher,
  type JournalLine,
  type Voucher,
  type Reversal,
  type VoucherDetail,
} from './voucher-actions'
import PartyAutocomplete from './PartyAutocomplete'
import './journal-vouchers.css'

function partySide(code:number) {
  if (code===1200 || code===1210) return 'Receivable'
  if (code===2100 || code===2110) return 'Payable'
  return ''
}

type Account = {
  code: number
  name: string
  is_active: boolean
  is_postable: boolean
}

type Period = {
  month_start: string
  status: string
}

function blankLine(): JournalLine {
  return {
    account_code: 0,
    debit: '',
    credit: '',
    description: '',
  }
}

function cents(value: string): bigint | null {
  const text = value.trim() || '0'

  if (!/^\d{1,16}(\.\d{1,2})?$/.test(text)) return null

  const [whole, decimal = ''] = text.split('.')

  return BigInt(whole) * BigInt(100) +
    BigInt(decimal.padEnd(2, '0'))
}

function money(value: bigint) {
  return (value / BigInt(100)).toLocaleString('en-PK') +
    '.' + (value % BigInt(100)).toString().padStart(2, '0')
}

function amount(value: string) {
  const n = cents(value)
  return n === null ? 'Invalid amount' : money(n)
}

export default function JournalVouchers({
  accounts,
  periods,
  vouchers,
  reversals,
  today,
}: {
  accounts: Account[]
  periods: Period[]
  vouchers: Voucher[]
  reversals: Reversal[]
  today: string
}) {

  const router = useRouter()

  const [date, setDate] = useState(today)
  const [description, setDescription] = useState('')
  const [lines, setLines] = useState<JournalLine[]>([
    blankLine(), blankLine()
  ])

  const [month, setMonth] = useState(today.slice(0, 7))
  const [periodReason, setPeriodReason] = useState('')
  const [search, setSearch] = useState('')
  const [detail, setDetail] = useState<VoucherDetail | null>(null)
  const [deleteDate, setDeleteDate] = useState(today)
  const [deleteReason, setDeleteReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{
    ok: boolean
    message: string
  } | null>(null)

  const lock = useRef(false)
  const request = useRef<{ payload: string; id: string } | null>(null)

  const postingAccounts = accounts.filter(
    a => a.is_active && a.is_postable
  )

  const debit = lines.reduce(
    (sum, line) => sum + (cents(line.debit) ?? BigInt(0)),
    BigInt(0)
  )

  const credit = lines.reduce(
    (sum, line) => sum + (cents(line.credit) ?? BigInt(0)),
    BigInt(0)
  )

  const validLines = lines.every(line => {
    const d = cents(line.debit)
    const c = cents(line.credit)

    return postingAccounts.some(a => a.code === line.account_code)
      && Boolean(partySide(line.account_code)) === Boolean(line.jv_party_id)
      && d !== null && c !== null
      && (
        (d > BigInt(0) && c === BigInt(0)) ||
        (c > BigInt(0) && d === BigInt(0))
      )
  })

  const balanced = validLines &&
    debit > BigInt(0) && debit === credit

  const periodOpen = periods.some(
    p => p.month_start === date.slice(0, 7) + '-01'
      && p.status === 'Open'
  )

  const selectedPeriod = periods.find(
    p => p.month_start === month + '-01'
  )

  function updateLine(index: number, patch: Partial<JournalLine>) {
    setLines(previous =>
      previous.map((line, i) =>
        i === index ? { ...line, ...patch } : line
      )
    )
  }

  async function execute(
    input: Parameters<typeof mutateVoucher>[0],
    onSuccess?: () => void
  ) {

    if (lock.current) return

    lock.current = true
    setBusy(true)
    setNotice(null)

    try {
      const result = await mutateVoucher(input)

      setNotice(result)

      if (result.ok) {
        onSuccess?.()
        router.refresh()
      }

    } catch {
      setNotice({
        ok: false,
        message: 'Result uncertain. Check the register before retrying. Do not change the journal details until verified.',
      })
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function post() {

    if (!balanced || !periodOpen ||
      description.trim().length < 3 ||
      !date || date > today
    ) return

    const summary = lines.filter(l => l.jv_party_id).map(l =>
      partySide(l.account_code)+' · '+l.jv_party_name+' · '+
      ((cents(l.debit)??BigInt(0))>BigInt(0)?'Debit '+l.debit:'Credit '+l.credit)
    )
    if (!window.confirm(['Post this balanced journal voucher?', ...summary].join('\n'))) return

    const normalized = lines.map(line => ({
      account_code: line.account_code,
      description: line.description,
      jv_party_id: line.jv_party_id ?? null,
      debit: line.debit.trim() || '0',
      credit: line.credit.trim() || '0',
    }))

    const payload = JSON.stringify({
      date,
      description: description.trim(),
      normalized,
    })

    if (!request.current || request.current.payload !== payload) {
      request.current = {
        payload,
        id: crypto.randomUUID(),
      }
    }

    void execute({
      kind: 'post',
      date,
      description,
      lines: normalized,
      requestId: request.current.id,
    }, () => {
      request.current = null
      setDescription('')
      setLines([blankLine(), blankLine()])
    })
  }

  async function view(id: string) {

    if (lock.current) return

    lock.current = true
    setBusy(true)
    setDetail(null)

    try {
      const result = await loadVoucher(id)

      if (!result) {
        setNotice({ ok: false, message: 'Unable to load voucher.' })
      } else {
        setDetail(result)
        setDeleteReason('')
        setDeleteDate(today)
      }

    } catch {
      setNotice({ ok: false, message: 'Unable to load voucher.' })
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const visible = vouchers.filter(v =>
    `${v.source_reference} ${v.description} ${v.journal_date}`
      .toLowerCase().includes(search.trim().toLowerCase())
  )

  return (
    <div className="jv">

      {notice && (
        <div role="status" className={
          notice.ok ? 'jv-success' : 'jv-error'
        }>
          {notice.message}
        </div>
      )}

      <section className="fin-card jv-section jv-hide-print">
        <div className="jv-heading">
          <div>
            <h2>Financial Periods</h2>
            <p>Open, close or reopen monthly accounting periods.</p>
          </div>
          <strong>{selectedPeriod?.status || 'Not opened'}</strong>
        </div>

        <fieldset disabled={busy}>
          <div className="jv-period-grid">

            <label>
              Accounting month
              <input type="month" value={month}
                onChange={e => setMonth(e.target.value)} />
            </label>

            <label>
              Reason
              <input value={periodReason} maxLength={500}
                placeholder="Reason for period change"
                onChange={e => setPeriodReason(e.target.value)} />
            </label>

            <button
              disabled={!month || periodReason.trim().length < 3 ||
                selectedPeriod?.status === 'Open'}
              onClick={() => execute({
                kind: 'period',
                month,
                status: 'Open',
                reason: periodReason,
              }, () => setPeriodReason(''))}
            >
              Open / Reopen
            </button>

            <button className="jv-secondary"
              disabled={!month || periodReason.trim().length < 3 ||
                selectedPeriod?.status !== 'Open'}
              onClick={() => {
                if (window.confirm('Close this accounting period?')) {
                  void execute({
                    kind: 'period',
                    month,
                    status: 'Closed',
                    reason: periodReason,
                  }, () => setPeriodReason(''))
                }
              }}
            >
              Close period
            </button>

          </div>
        </fieldset>
      </section>

      <section className="fin-card jv-section jv-hide-print">
        <div className="jv-heading">
          <div>
            <h2>New Journal Voucher</h2>
            <p>Choose a receivable or payable account to search for a party on that line. Journal entries update statements without settling invoices.</p>
            <style>{'.jv .party-autocomplete-results{position:static;max-height:190px;margin-top:4px}.jv .party-autocomplete{margin-top:6px;min-width:245px}'}</style>
          </div>
        </div>

        <fieldset disabled={busy}>

          <div className="jv-form-grid">
            <label>
              Journal date
              <input type="date" value={date} max={today}
                onChange={e => setDate(e.target.value)} />
            </label>

            <label>
              Description
              <input value={description} maxLength={1000}
                placeholder="Enter transaction description"
                onChange={e => setDescription(e.target.value)} />
            </label>
          </div>

          {!periodOpen && (
            <p className="jv-warning">
              Open the financial period for this journal date before posting.
            </p>
          )}

          <div className="jv-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Account / Party</th>
                  <th>Line description</th>
                  <th>Debit (PKR)</th>
                  <th>Credit (PKR)</th>
                  <th></th>
                </tr>
              </thead>

              <tbody>
                {lines.map((line, index) => (
                  <tr key={index}>

                    <td>
                      <select
                        value={line.account_code || ''}
                        onChange={e => updateLine(index, {
                          account_code: Number(e.target.value), jv_party_id:null, jv_party_name:null
                        })}
                      >
                        <option value="">Select account</option>
                        {['Receivable','Payable',''].map(side=>{
                          const group=postingAccounts.filter(a=>partySide(a.code)===side)
                          return group.length>0 && <optgroup key={side||'other'} label={side?side+' · Party required':'Other accounts'}>
                            {group.map(a=><option key={a.code} value={a.code}>
                              {a.code} · {a.name}
                            </option>)}
                          </optgroup>
                        })}
                      </select>
                      {partySide(line.account_code) && <>
                        <small>{partySide(line.account_code)} · Party required</small>
                        <PartyAutocomplete
                          key={line.account_code}
                          disabled={busy}
                          value={line.jv_party_name??''}
                          selected={line.jv_party_id?{id:line.jv_party_id,name:line.jv_party_name??''}:null}
                          onChange={name=>updateLine(index,{jv_party_id:null,jv_party_name:name})}
                          onSelect={p=>updateLine(index,{jv_party_id:p.id,jv_party_name:p.name})}
                        />
                      </>}
                    </td>

                    <td>
                      <input value={line.description}
                        maxLength={500}
                        placeholder="Optional"
                        onChange={e => updateLine(index, {
                          description: e.target.value
                        })} />
                    </td>

                    <td>
                      <input inputMode="decimal" maxLength={19}
                        placeholder="0.00" value={line.debit}
                        onChange={e => updateLine(index, {
                          debit: e.target.value,
                          credit: e.target.value ? '' : line.credit,
                        })} />
                    </td>

                    <td>
                      <input inputMode="decimal" maxLength={19}
                        placeholder="0.00" value={line.credit}
                        onChange={e => updateLine(index, {
                          credit: e.target.value,
                          debit: e.target.value ? '' : line.debit,
                        })} />
                    </td>

                    <td>
                      <button className="jv-secondary"
                        disabled={lines.length <= 2}
                        aria-label={`Remove line ${index + 1}`}
                        onClick={() => setLines(old =>
                          old.filter((_, i) => i !== index)
                        )}
                      >×</button>
                    </td>

                  </tr>
                ))}
              </tbody>

              <tfoot>
                <tr>
                  <th colSpan={2}>Total</th>
                  <th>{money(debit)}</th>
                  <th>{money(credit)}</th>
                  <th></th>
                </tr>
              </tfoot>

            </table>
          </div>

          <div className="jv-bottom">
            <button className="jv-secondary"
              disabled={lines.length >= 100}
              onClick={() => setLines(old => [...old, blankLine()])}
            >
              + Add line
            </button>

            <span className={balanced ? 'jv-balanced' : 'jv-warning'}>
              {balanced ? 'Balanced journal' : 'Check accounts, party selections and balance'}
            </span>

            <button
              disabled={!balanced || !periodOpen ||
                description.trim().length < 3 || !date || date > today}
              onClick={post}
            >
              {busy ? 'Processing...' : 'Post Voucher'}
            </button>
          </div>

        </fieldset>
      </section>

      <section className="fin-card jv-section jv-hide-print">
        <div className="jv-heading">
          <div>
            <h2>Voucher Register</h2>
            <p>Latest 50 posted manual journals, including reversed vouchers.</p>
          </div>
        </div>

        <input placeholder="Search date, reference or description"
          value={search}
          onChange={e => setSearch(e.target.value)} />

        <div className="jv-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Reference</th>
                <th>Description</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {visible.map(v => {

                const reversal = reversals.find(
                  r => r.original_journal_id === v.id
                )

                return (
                  <tr key={v.id}>
                    <td>{v.journal_date}</td>
                    <td title={v.source_reference}>
                      {v.source_reference}
                    </td>
                    <td>{v.description}</td>
                    <td>{reversal ? 'Reversed' : 'Posted'}</td>
                    <td>
                      <button disabled={busy}
                        onClick={() => view(v.id)}
                      >View</button>
                    </td>
                  </tr>
                )
              })}

              {!visible.length && (
                <tr>
                  <td colSpan={5}>No matching journal vouchers.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {detail && (
        <section className="fin-card jv-section jv-print">
          <div className="jv-heading">
            <div>
              <h2>AIMA CONCERNS</h2>
              <p>Journal Voucher · {detail.journal.journal_date}</p>
              <p>{detail.journal.source_reference}</p>
            </div>

            <div className="jv-buttons jv-hide-print">
              <button disabled={busy} onClick={() => window.print()}>
                Print
              </button>
              <button className="jv-secondary"
                disabled={busy} onClick={() => setDetail(null)}>
                Close
              </button>
            </div>
          </div>

          <p>{detail.journal.description}</p>

          <p>
            Status: {detail.reversal &&
              detail.reversal.original_journal_id === detail.journal.id
              ? 'Reversed'
              : detail.journal.status}
          </p>

          <div className="jv-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Debit</th>
                  <th>Credit</th>
                </tr>
              </thead>

              <tbody>
                {detail.lines.map((line, i) => (
                  <tr key={i}>
                    <td>
                      {line.account_code} · {
                        accounts.find(a => a.code === line.account_code)?.name
                        || 'Account'
                      }
                      {line.jv_party_id && <small>{partySide(line.account_code)} · {line.jv_party_name}</small>}
                      {line.description && <small>{line.description}</small>}
                    </td>
                    <td>{amount(line.debit)}</td>
                    <td>{amount(line.credit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="jv-muted">
            Posted by staff ID: {detail.journal.posted_by}
          </p>

          <p className="jv-muted">
            Posted at: {detail.journal.posted_at}
          </p>

          {detail.reversal ? (
            <div className="jv-audit">
              <strong>Reversal Audit History</strong>
              <p>Reason: {detail.reversal.reason}</p>
              <p>Staff ID: {detail.reversal.reversed_by}</p>
              <p>Reversed at: {detail.reversal.reversed_at}</p>

              <button className="jv-hide-print" disabled={busy}
                onClick={() => view(
                  detail.reversal!.original_journal_id === detail.journal.id
                    ? detail.reversal!.reversal_journal_id
                    : detail.reversal!.original_journal_id
                )}
              >
                View linked voucher
              </button>
            </div>
          ) : detail.journal.source_type === 'Manual' &&
            detail.journal.status === 'Posted' ? (
            <div className="jv-delete jv-hide-print">

              <h3>Delete Posted Transaction</h3>

              <p>The original record will be preserved and its accounting impact reversed.</p>

              <fieldset disabled={busy}>
                <label>
                  Reversal date
                  <input type="date" value={deleteDate}
                    min={detail.journal.journal_date}
                    max={today}
                    onChange={e => setDeleteDate(e.target.value)} />
                </label>

                <label>
                  Reason for deletion
                  <input value={deleteReason} maxLength={500}
                    onChange={e => setDeleteReason(e.target.value)} />
                </label>

                <button className="jv-danger"
                  disabled={
                    deleteReason.trim().length < 3 ||
                    !deleteDate ||
                    deleteDate < detail.journal.journal_date ||
                    deleteDate > today ||
                    !periods.some(p =>
                      p.month_start === deleteDate.slice(0,7) + '-01'
                      && p.status === 'Open'
                    )
                  }
                  onClick={() => {
                    if (window.confirm(
                      'Delete this posted voucher by creating a permanent reversing entry?'
                    )) {
                      void execute({
                        kind: 'delete',
                        id: detail.journal.id,
                        date: deleteDate,
                        reason: deleteReason,
                      }, () => setDetail(null))
                    }
                  }}
                >
                  Delete / Reverse Voucher
                </button>
              </fieldset>

              <p className="jv-muted">An open reversal period is required.</p>

            </div>
          ) : null}

        </section>
      )}

    </div>
  )
}
