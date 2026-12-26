'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

import {
  saveSalesDraft,
  postSalesDirect,
  loadSalesDraft,
  addSalesCategory,
  type SalesLine,
  type SalesDraft,
} from './sales-actions'

import PartyAutocomplete, { type SelectedParty } from './PartyAutocomplete'
import './sales-invoices.css'

type DraftSummary = {
  id: string
  customer_name: string
  invoice_date: string
  sales_channel: string
  version: number
  total: string
}

function emptyLine(): SalesLine {
  return {
    description: '',
    category: '',
    quantity: '1',
    unit_price: '',
  }
}

function emptyDraft(today: string): SalesDraft {
  return {
    id: '',
    version: 0,
    customer_name: '',
    invoice_date: today,
    sales_channel: 'Office',
    discount: '0',
    lines: [emptyLine()],
  }
}

function cents(value: string, maxDigits = 16): bigint | null {

  const pattern = new RegExp(
    '^\\d{1,' + maxDigits + '}(\\.\\d{1,2})?$'
  )

  if (!pattern.test(value)) return null

  const [whole, decimal = ''] = value.split('.')

  return BigInt(whole) * BigInt(100)
    + BigInt(decimal.padEnd(2, '0'))
}

function formatMoney(value: bigint) {
  return (value / BigInt(100)).toLocaleString('en-PK')
    + '.'
    + (value % BigInt(100)).toString().padStart(2, '0')
}

function lineAmount(line: SalesLine): bigint | null {

  if (!/^\d{1,5}$/.test(line.quantity)) return null

  const quantity = BigInt(line.quantity)
  const price = cents(line.unit_price, 12)

  if (quantity <= BigInt(0) || price === null) return null

  return quantity * price
}

export default function SalesInvoiceEditor({
  categories,
  drafts,
  today,
}: {
  categories: string[]
  drafts: DraftSummary[]
  today: string
}) {

  const router = useRouter()

  const [draft, setDraft] = useState(() => emptyDraft(today))
  const [customCategories, setCustomCategories] = useState<string[]>([])
  const [categoryName, setCategoryName] = useState('')
  const [search, setSearch] = useState('')
  const [preview, setPreview] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [selectedParty, setSelectedParty] = useState<SelectedParty | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const lock = useRef(false)
  const [retry,setRetry]=useState<{payload:SalesDraft;party:string;print:boolean}|null>(null)
  const frozen=busy||!!retry

  const allCategories = Array.from(
    new Set([...categories, ...customCategories])
  ).sort()

  const subtotal = draft.lines.reduce(
    (sum, line) => sum + (lineAmount(line) ?? BigInt(0)),
    BigInt(0)
  )

  const discount = cents(draft.discount || '0')

  const total = subtotal - (discount ?? BigInt(0))

  const valid =
    draft.customer_name.trim().length >= 2 &&
    Boolean(draft.invoice_date) &&
    draft.invoice_date <= today &&
    draft.lines.length >= 1 &&
    draft.lines.length <= 100 &&
    draft.lines.every(line =>
      line.description.trim().length >= 1 &&
      allCategories.includes(line.category) &&
      lineAmount(line) !== null
    ) &&
    subtotal <= BigInt('999999999999999999') &&
    discount !== null &&
    total >= BigInt(0)

  function change(patch: Partial<SalesDraft>) {
    setDraft(old => ({ ...old, ...patch }))
    setDirty(true)
    setPreview(false)
  }

  function updateLine(index: number, patch: Partial<SalesLine>) {
    setDraft(old => ({
      ...old,
      lines: old.lines.map((line, i) =>
        i === index ? { ...line, ...patch } : line
      ),
    }))
    setDirty(true)
    setPreview(false)
  }

  async function save() {

    if (!valid || lock.current) return

    lock.current = true
    setBusy(true)
    setNotice('')

    const id = draft.id || crypto.randomUUID()
    const payload = {
      ...draft,
      id,
      discount: draft.discount || '0',
    }

    setDraft(payload)

    try {

      const result = await saveSalesDraft(payload)

      if (result.ok) {
        setDraft(old => ({
          ...old,
          version: result.version,
        }))
        setDirty(false)
        setNotice('Invoice draft saved successfully.')
        router.refresh()
      } else {
        setNotice(result.message)
      }

    } catch {
      setNotice(
        'Save result uncertain. Retry the same draft or reload it from the register.'
      )
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const canPost=valid&&!!selectedParty&&total>BigInt(0)
  async function issue(print:boolean) {
    if(lock.current||(!retry&&!canPost))return
    const attempt=retry??{
      payload:{...draft,id:draft.id||crypto.randomUUID(),discount:draft.discount||'0'},
      party:selectedParty!.id,print
    }
    lock.current=true
    setBusy(true)
    setNotice('')
    setDraft(attempt.payload)
    const uncertain=()=>{
      setRetry(attempt)
      setNotice('Posting result unknown. Retry this same invoice or check the register before entering another sale.')
    }
    try{
      const result=await postSalesDirect(attempt.payload,attempt.party,true)
      if(result.ok){
        setNotice('Posted '+result.number+'. Opening invoice…')
        setRetry(null)
        setDirty(false)
        setPreview(false)
        window.location.assign('/accounts/sales-invoice/'+attempt.payload.id+(attempt.print?'#print':''))
        return
      }
      if(result.uncertain)uncertain()
      else setNotice(result.message)
    }catch{uncertain()}
    lock.current=false
    setBusy(false)
  }

  async function openDraft(id: string) {

    if (lock.current || retry) return

    if (dirty && !window.confirm(
      'Discard unsaved changes and open another invoice?'
    )) return

    lock.current = true
    setBusy(true)

    try {
      const result = await loadSalesDraft(id)

      if (result) {
        setSelectedParty(null)
        setDraft(result)
        setDirty(false)
        setPreview(false)
        setNotice('Draft opened. Select the billing party to post.')
      } else {
        setNotice('Unable to open this invoice.')
      }
    } catch {
      setNotice('Unable to open this invoice.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function createCategory() {

    if (lock.current || categoryName.trim().length < 2) return

    lock.current = true
    setBusy(true)

    try {
      const result = await addSalesCategory(categoryName)

      if (result.ok) {
        setCustomCategories(old => [...old, result.name])
        setCategoryName('')
        setNotice('Service category added.')
        router.refresh()
      } else {
        setNotice(result.message)
      }
    } catch {
      setNotice('Unable to create category. Refresh before retrying.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const visibleDrafts = drafts.filter(d =>
    `${d.customer_name} ${d.invoice_date} ${d.sales_channel}`
      .toLowerCase().includes(search.toLowerCase().trim())
  )

  return (
    <div className="si">

      <section className="fin-card si-no-print">

        <div className="si-heading">
          <div>
            <h2>{draft.version ? 'Edit Sales Draft' : 'New Sales Invoice'}</h2>
            <p>Multi-service invoice · PKR</p>
          </div>

          <button disabled={frozen} onClick={() => {

            if (dirty && !window.confirm(
              'Discard unsaved invoice changes?'
            )) return

            setSelectedParty(null)
            setDraft(emptyDraft(today))
            setDirty(false)
            setNotice('')
            setPreview(false)

          }}>{dirty||draft.id?'Cancel':'New Invoice'}</button>
        </div>

        {notice && <p role="status" className="si-notice">{notice}</p>}

        {retry&&<button disabled={busy} type="button" onClick={()=>issue(retry.print)}>Retry same invoice</button>}
        <fieldset disabled={frozen}>

          <div className="si-fields">

            <label>
              Customer / Billing Party
              <PartyAutocomplete
                value={draft.customer_name}
                selected={selectedParty}
                disabled={frozen}
                onChange={value => {
                  setSelectedParty(null)
                  change({ customer_name: value })
                }}
                onSelect={party => {
                  setSelectedParty(party)
                  change({ customer_name: party.name })
                }}
              />
            </label>

            <label>
              Invoice Date
              <input type="date"
                value={draft.invoice_date}
                max={today}
                onChange={e => change({
                  invoice_date: e.target.value
                })}
              />
            </label>

            <label>
              Sales Channel
              <select
                value={draft.sales_channel}
                onChange={e => change({
                  sales_channel: e.target.value
                })}
              >
                <option>Office</option>
                <option>B2C</option>
                <option>B2B</option>
              </select>
            </label>

          </div>

          <div className="si-table">

            <table>
              <thead>
                <tr>
                  <th>S.No.</th>
                  <th>Description</th>
                  <th>Service Category</th>
                  <th>Qty</th>
                  <th>Unit Price</th>
                  <th>Amount</th>
                  <th></th>
                </tr>
              </thead>

              <tbody>

                {draft.lines.map((line, i) => (
                  <tr key={i}>

                    <td>{i + 1}</td>

                    <td>
                      <textarea rows={2}
                        maxLength={500}
                        placeholder="Enter service or passenger details"
                        value={line.description}
                        onChange={e => updateLine(i, {
                          description: e.target.value
                        })}
                      />
                    </td>

                    <td>
                      <select
                        value={line.category}
                        onChange={e => updateLine(i, {
                          category: e.target.value
                        })}
                      >
                        <option value="">Select category</option>

                        {allCategories.map(category => (
                          <option key={category}>{category}</option>
                        ))}
                      </select>
                    </td>

                    <td>
                      <input inputMode="numeric"
                        maxLength={5}
                        value={line.quantity}
                        onChange={e => updateLine(i, {
                          quantity: e.target.value
                        })}
                      />
                    </td>

                    <td>
                      <input inputMode="decimal"
                        maxLength={15}
                        value={line.unit_price}
                        placeholder="0.00"
                        onChange={e => updateLine(i, {
                          unit_price: e.target.value
                        })}
                      />
                    </td>

                    <td className="si-number">
                      {lineAmount(line) === null
                        ? '—'
                        : formatMoney(lineAmount(line)!)}
                    </td>

                    <td>
                      <button className="si-secondary"
                        disabled={draft.lines.length === 1}
                        aria-label={`Remove line ${i + 1}`}
                        onClick={() => change({
                          lines: draft.lines.filter((_, n) => n !== i)
                        })}
                      >×</button>
                    </td>

                  </tr>
                ))}

              </tbody>
            </table>

          </div>

          <button className="si-secondary"
            disabled={draft.lines.length >= 100}
            onClick={() => change({
              lines: [...draft.lines, emptyLine()]
            })}
          >+ Add Service Line</button>

          <div className="si-totals">

            <div>
              <span>Subtotal</span>
              <strong>PKR {formatMoney(subtotal)}</strong>
            </div>

            <label>
              Discount (PKR)
              <input inputMode="decimal"
                maxLength={19}
                value={draft.discount}
                onChange={e => change({
                  discount: e.target.value
                })}
              />
            </label>

            <div className="si-grand-total">
              <span>Invoice Total</span>
              <strong>
                {discount !== null && total >= BigInt(0)
                  ? `PKR ${formatMoney(total)}`
                  : 'Invalid discount'}
              </strong>
            </div>

          </div>

          <p role="status" style={{margin:'14px 0',fontSize:13,color:'#21535a'}}>
            {!selectedParty?'Select a billing party from the search results to post.':
             !valid?'Check the date, description, category, quantity, price and discount.':
             total<=BigInt(0)?'The invoice total must be positive to post.':
             'Posting permanently records a new earned sale for '+selectedParty.name+' · PKR '+formatMoney(total)+'. Use only for sales you have not already recorded.'}
          </p>
          <div className="si-buttons" style={{flexWrap:'wrap'}}>
            <button type="button" className="si-secondary" disabled={!valid} onClick={()=>setPreview(true)}>Preview</button>
            <button type="button" className="si-secondary" disabled={!valid} onClick={save}>Save Draft</button>
            <button type="button" disabled={!canPost} onClick={()=>issue(false)}>Save &amp; Post Invoice</button>
            <button type="button" disabled={!canPost} onClick={()=>issue(true)}>Save, Post &amp; Print</button>
          </div>
          {busy&&<p role="status">Processing…</p>}
          {notice&&<p role="status" className="si-notice">{notice}</p>}
        </fieldset>

      </section>

      <section className="fin-card si-no-print">
        <h2>Service Categories</h2>
        <p>Add new services to the invoice dropdown.</p>

        <div className="si-category-form">
          <input placeholder="New service category"
            maxLength={100}
            value={categoryName}
            disabled={frozen}
            onChange={e => setCategoryName(e.target.value)}
          />

          <button
            disabled={frozen || categoryName.trim().length < 2}
            onClick={createCategory}
          >Add Category</button>
        </div>

        <div className="si-categories">
          {allCategories.map(category => (
            <span key={category}>{category}</span>
          ))}
        </div>
      </section>

      <section className="fin-card si-no-print">

        <h2>Saved Invoice Drafts</h2>
        <p>Latest 50 saved drafts.</p>

        <input placeholder="Search customer, date or channel"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />

        <div className="si-table">

          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Customer</th>
                <th>Channel</th>
                <th>Invoice Total</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {visibleDrafts.map(item => (
                <tr key={item.id}>
                  <td>{item.invoice_date}</td>
                  <td>{item.customer_name}</td>
                  <td>{item.sales_channel}</td>
                  <td>
                    PKR {formatMoney(cents(item.total) ?? BigInt(0))}
                  </td>
                  <td>Draft</td>
                  <td>
                    <button disabled={frozen}
                      onClick={() => openDraft(item.id)}
                    >Open / Edit</button>
                  </td>
                </tr>
              ))}

              {!visibleDrafts.length && (
                <tr>
                  <td colSpan={6}>No matching saved invoices.</td>
                </tr>
              )}
            </tbody>
          </table>

        </div>

      </section>

      {preview && valid && (

        <section className="fin-card si-preview">

          <div className="si-heading">

            <div>
              <img src="/logo.png" alt="AIMA CONCERNS"
                className="si-logo" />

              <h2>AIMA CONCERNS</h2>

              <p>Travel & Tours · Since 1999</p>

              <p>102–103 Eden Heights, Jail Road, Lahore</p>
            </div>

            <div>
              <h2>INVOICE DRAFT</h2>
              <p>{draft.invoice_date}</p>
              <p>Currency: PKR</p>
            </div>

          </div>

          <p className="si-draft-warning">
            DRAFT — NOT AN ISSUED INVOICE
          </p>

          <p>Bill to: <strong>{draft.customer_name}</strong></p>

          <div className="si-table">

            <table>
              <thead>
                <tr>
                  <th>S.No.</th>
                  <th>Description</th>
                  <th>Service Category</th>
                  <th>Qty</th>
                  <th>Unit Price</th>
                  <th>Amount</th>
                </tr>
              </thead>

              <tbody>

                {draft.lines.map((line, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>{line.description}</td>
                    <td>{line.category}</td>
                    <td>{line.quantity}</td>
                    <td>{formatMoney(cents(line.unit_price)!)}</td>
                    <td>{formatMoney(lineAmount(line)!)}</td>
                  </tr>
                ))}

              </tbody>
            </table>

          </div>

          <div className="si-totals">

            <div>
              <span>Subtotal</span>
              <strong>PKR {formatMoney(subtotal)}</strong>
            </div>

            <div>
              <span>Discount</span>
              <strong>PKR {formatMoney(discount!)}</strong>
            </div>

            <div className="si-grand-total">
              <span>Total</span>
              <strong>PKR {formatMoney(total)}</strong>
            </div>

          </div>

          <p>Thank you for choosing AIMA CONCERNS.</p>

          <div className="si-buttons si-no-print">
            <button onClick={() => window.print()}>
              Print / Save as PDF
            </button>
            <button className="si-secondary"
              onClick={() => setPreview(false)}>
              Close Preview
            </button>
          </div>

        </section>

      )}

    </div>
  )
}
