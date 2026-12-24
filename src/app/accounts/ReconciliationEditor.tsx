'use client'

import {useRef,useState} from 'react'
import {useRouter} from 'next/navigation'
import Link from 'next/link'

import {
  allocateMoneyLine,
  saveBalanceComparison,
} from './reconciliation-actions'

import './party-ledgers.css'
import './party-profile.css'

type Account={
  id:string
  name:string
  account_type:string
  balance:string
}

type Line={
  id:string
  account_code:number
  journal_date:string
  source_reference:string
  description:string
  debit:string
  credit:string
}

type Comparison={
  id:string
  money_account_id:string
  comparison_date:string
  statement_balance:string
  book_balance:string
  difference:string
  unallocated_line_count:number
  reference:string
}

function money(value:string){

  const [whole,decimal='']=String(value).split('.')

  return whole.replace(
    /\B(?=(\d{3})+(?!\d))/g,','
  )+'.'+decimal.padEnd(2,'0')
}

export default function ReconciliationEditor({
  today,accounts,lines,lineCount,history,
}:{
  today:string
  accounts:Account[]
  lines:Line[]
  lineCount:number
  history:Comparison[]
}){

  const router=useRouter()

  const [lineId,setLineId]=useState('')
  const [allocationAccount,setAllocationAccount]=useState('')
  const [evidence,setEvidence]=useState('')

  const [account,setAccount]=useState('')
  const [date,setDate]=useState(today)
  const [actual,setActual]=useState('')
  const [reference,setReference]=useState('')
  const [notes,setNotes]=useState('')

  const [busy,setBusy]=useState(false)
  const [uncertain,setUncertain]=useState(false)
  const [notice,setNotice]=useState('')

  const lock=useRef(false)
  const request=useRef('')

  const selectedLine=lines.find(l=>l.id===lineId)

  const availableAccounts=accounts.filter(a=>
    selectedLine &&
    a.account_type===(
      selectedLine.account_code===1100?'Cash':'Bank'
    )
  )

  async function allocate(){

    if(lock.current||uncertain||
       !lineId||!allocationAccount||
       evidence.trim().length<3) return

    if(!window.confirm(
      'Confirm this journal entry belongs to the selected account. Allocation does not create a new transaction.'
    )) return

    lock.current=true
    setBusy(true)

    try{

      const result=await allocateMoneyLine({
        line:lineId,
        account:allocationAccount,
        note:evidence,
      })

      setNotice(result.ok
        ?'Journal line allocated successfully.'
        :result.message)

      if(result.ok){

        setLineId('')
        setAllocationAccount('')
        setEvidence('')
        router.refresh()

      }

    }catch{

      setNotice(
        'Allocation result uncertain. Refresh before proceeding.'
      )

    }finally{

      lock.current=false
      setBusy(false)

    }
  }

  async function compare(){

    if(lock.current||!account||!date||
       !reference.trim()||
       !/^-?\d{1,16}(\.\d{1,2})?$/.test(actual))
      return

    lock.current=true
    setBusy(true)

    request.current ||= crypto.randomUUID()

    try{

      const result=await saveBalanceComparison({
        id:request.current,
        account,date,actual,reference,notes,
      })

      if(result.ok){

        setNotice('Balance comparison saved successfully.')

        request.current=''
        setUncertain(false)
        setActual('')
        setReference('')
        setNotes('')
        router.refresh()

      }else{

        setNotice(result.message)
        setUncertain(result.uncertain)

        if(!result.uncertain)
          request.current=''

      }

    }catch{

      setUncertain(true)

      setNotice(
        'Save result uncertain. Retry the same comparison.'
      )

    }finally{

      lock.current=false
      setBusy(false)

    }
  }

  return (
    <div className="party-workspace party-profile">

      {notice&&(
        <section className="fin-card" role="status">
          {notice}
        </section>
      )}

      <section className="fin-card">

        <h2>Opening Balances</h2>

        <p className="party-warning">
          Opening balances must be supported by
          verified financial records and a balanced journal.
          Do not enter an opening balance twice.
        </p>

        <p>
          Existing posted cash and bank balances can be
          assigned to individual money accounts below.
          New historical opening journals should only
          be entered after agreeing the accounting cutover.
        </p>

        <div className="party-tabs">

          <Link href="/accounts?section=vouchers">
            Journal Vouchers
          </Link>

          <Link href="/accounts?section=bank">
            Bank & Cash Accounts
          </Link>

        </div>

      </section>

      <section className="fin-card">

        <h2>Allocate Existing Money Entries</h2>

        <p>
          {lineCount} unallocated posted entries.
          Showing up to 50.
        </p>

        <div className="party-table">

          <table>

            <thead>
              <tr>
                <th>Date</th>
                <th>Reference</th>
                <th>Account Type</th>
                <th>Description</th>
                <th>Debit (PKR)</th>
                <th>Credit (PKR)</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>

              {lines.map(l=>(
                <tr key={l.id}>

                  <td>{l.journal_date}</td>
                  <td>{l.source_reference}</td>

                  <td>
                    {l.account_code===1100?'Cash':'Bank'}
                  </td>

                  <td>{l.description}</td>
                  <td>{money(l.debit)}</td>
                  <td>{money(l.credit)}</td>

                  <td>
                    <button
                      disabled={busy||uncertain}
                      onClick={()=>{
                        setLineId(l.id)
                        setAllocationAccount('')
                        setEvidence('')
                      }}>

                      {lineId===l.id?'Selected':'Allocate'}

                    </button>
                  </td>

                </tr>
              ))}

              {!lines.length&&(
                <tr>
                  <td colSpan={7}>
                    No unallocated entries found.
                  </td>
                </tr>
              )}

            </tbody>

          </table>

        </div>

        {selectedLine&&(

          <fieldset disabled={busy||uncertain}>

            <h3>
              Allocate {selectedLine.source_reference}
            </h3>

            <div className="party-profile-grid">

              <label>

                Bank / Cash Account

                <select
                  value={allocationAccount}
                  onChange={e=>
                    setAllocationAccount(e.target.value)
                  }>

                  <option value="">Choose account</option>

                  {availableAccounts.map(a=>(
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}

                </select>

              </label>

              <label>

                Supporting Reference / Evidence

                <textarea
                  rows={3}
                  maxLength={500}
                  placeholder="Bank statement or cash voucher reference"
                  value={evidence}
                  onChange={e=>setEvidence(e.target.value)}
                />

              </label>

            </div>

            <button
              disabled={
                !allocationAccount||
                evidence.trim().length<3
              }
              onClick={allocate}>

              Confirm Allocation

            </button>

          </fieldset>

        )}

      </section>

      <section className="fin-card">

        <h2>Record Balance Comparison</h2>

        <p>
          Compare the actual bank statement or physical
          cash balance with the ERP book balance.
        </p>

        <fieldset disabled={busy||uncertain}>

          <div className="party-profile-grid">

            <label>

              Money Account

              <select value={account}
                onChange={e=>setAccount(e.target.value)}>

                <option value="">Select account</option>

                {accounts.map(a=>(
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}

              </select>

            </label>

            <label>

              Statement / Cash Count Date

              <input type="date"
                max={today}
                value={date}
                onChange={e=>setDate(e.target.value)}/>

            </label>

            <label>

              Actual Balance (PKR)

              <input
                inputMode="decimal"
                value={actual}
                onChange={e=>setActual(e.target.value)}/>

            </label>

            <label>

              Statement Reference

              <input
                maxLength={150}
                value={reference}
                onChange={e=>setReference(e.target.value)}/>

            </label>

            <label>

              Notes / Outstanding Items

              <textarea
                rows={3}
                maxLength={1000}
                value={notes}
                onChange={e=>setNotes(e.target.value)}/>

            </label>

          </div>

        </fieldset>

        <button
          disabled={
            busy||!account||!date||date>today||
            !reference.trim()||
            !/^-?\d{1,16}(\.\d{1,2})?$/.test(actual)
          }
          onClick={compare}>

          {busy?'Saving...':
            uncertain?'Retry Same Comparison':
            'Save Balance Comparison'}

        </button>

        <p className="party-warning">
          A comparison does not post a journal.
          Differences must be investigated separately.
        </p>

      </section>

      <section className="fin-card">

        <h2>Balance Comparison History</h2>

        <p>
          Latest 50 snapshots. Balances are calculated
          as of the selected statement date when saved.
        </p>

        <div className="party-table">

          <table>

            <thead>

              <tr>
                <th>Date</th>
                <th>Account</th>
                <th>Reference</th>
                <th>Book Balance</th>
                <th>Actual Balance</th>
                <th>Difference</th>
                <th>Unallocated Lines</th>
              </tr>

            </thead>

            <tbody>

              {history.map(h=>(
                <tr key={h.id}>

                  <td>{h.comparison_date}</td>

                  <td>
                    {accounts.find(
                      a=>a.id===h.money_account_id
                    )?.name||h.money_account_id}
                  </td>

                  <td>{h.reference}</td>

                  <td>{money(h.book_balance)}</td>
                  <td>{money(h.statement_balance)}</td>

                  <td style={{
                    color:Number(h.difference)===0
                      ?'#2f7f7a':'#b36b18',
                    fontWeight:700,
                  }}>
                    {money(h.difference)}
                  </td>

                  <td>{h.unallocated_line_count}</td>

                </tr>
              ))}

              {!history.length&&(
                <tr>
                  <td colSpan={7}>
                    No balance comparisons recorded.
                  </td>
                </tr>
              )}

            </tbody>

          </table>

        </div>

        <small>
          A zero difference does not establish complete
          bank reconciliation. Unallocated lines and
          outstanding transactions must also be reviewed.
        </small>

      </section>

    </div>
  )
}
