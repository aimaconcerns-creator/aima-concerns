'use client'

import {useRef,useState} from 'react'
import {useRouter} from 'next/navigation'
import Link from 'next/link'

import {
  postExpense,
  type ExpenseInput,
} from './expense-actions'

import './party-ledgers.css'
import './party-profile.css'

const categories=[
  {code:6100,name:'Salaries & Wages'},
  {code:6200,name:'Office Rent'},
  {code:6300,name:'Utilities'},
  {code:6400,name:'Marketing & Advertising'},
  {code:6500,name:'Bank Charges'},
  {code:6600,name:'Office Expenses'},
  {code:6700,name:'Internet & Communication'},
  {code:6900,name:'Miscellaneous Expenses'},
]

type Account={
  id:string
  name:string
  account_type:string
  balance:string
}

type Expense={
  id:string
  voucher_number:string
  voucher_type:string
  expense_date:string
  account_code:number
  money_account_id:string
  payee:string
  description:string
  salary_month:string|null
  amount:string
  transaction_reference:string
}

function money(value:string){

  const [whole,decimal='']=String(value).split('.')

  return whole.replace(
    /\B(?=(\d{3})+(?!\d))/g,','
  )+'.'+decimal.padEnd(2,'0')
}

export default function ExpenseEditor({
  today,accounts,expenses,summary,
}:{
  today:string
  accounts:Account[]
  expenses:Expense[]
  summary:{
    total_expenses:string
    total_salaries:string
    other_expenses:string
    voucher_count:number
  }
}){

  const router=useRouter()

  const [mode,setMode]=useState<'EV'|'SV'>('EV')
  const [code,setCode]=useState(6600)
  const [date,setDate]=useState(today)
  const [account,setAccount]=useState('')
  const [payee,setPayee]=useState('')
  const [description,setDescription]=useState('')
  const [amount,setAmount]=useState('')
  const [reference,setReference]=useState('')

  const [salaryMonth,setSalaryMonth]=useState(
    today.slice(0,7)
  )

  const [confirmed,setConfirmed]=useState(false)
  const [busy,setBusy]=useState(false)
  const [uncertain,setUncertain]=useState(false)
  const [notice,setNotice]=useState('')
  const [search,setSearch]=useState('')

  const lock=useRef(false)

  const pending=useRef<ExpenseInput|null>(null)

  const valid=
    confirmed&&
    !!date&&date<=today&&
    accounts.some(a=>a.id===account)&&
    payee.trim().length>=2&&
    description.trim().length>=3&&
    reference.trim().length>0&&
    /^\d{1,16}(\.\d{1,2})?$/.test(amount)&&
    Number(amount)>0&&
    (
      mode==='EV'||
      (
        /^\d{4}-\d{2}$/.test(salaryMonth)&&
        salaryMonth<=date.slice(0,7)
      )
    )

  function switchMode(next:'EV'|'SV'){

    if(busy||uncertain) return

    setMode(next)
    setCode(next==='SV'?6100:6600)
    setConfirmed(false)
    setPayee('')
    setDescription('')
    setAmount('')
    setReference('')
    setNotice('')
  }

  async function post(){

    if(lock.current||!valid) return

    if(!window.confirm(
      'Confirm that this expense has actually been paid and is not already recorded.'
    )) return

    lock.current=true
    setBusy(true)

    pending.current ??= {
      id:crypto.randomUUID(),
      date,
      code:mode==='SV'?6100:code,
      account,
      payee,
      description,
      amount,
      reference,
      salaryMonth:mode==='SV'
        ?salaryMonth+'-01':null,
    }

    try{

      const result=await postExpense(
        pending.current
      )

      if(result.ok){

        setNotice(result.number+' posted successfully.')

        pending.current=null

        setUncertain(false)
        setConfirmed(false)
        setPayee('')
        setDescription('')
        setAmount('')
        setReference('')

        router.refresh()

      }else{

        setNotice(result.message)
        setUncertain(result.uncertain)

        if(!result.uncertain)
          pending.current=null

      }

    }catch{

      setUncertain(true)

      setNotice(
        'Posting result uncertain. Retry the same voucher without changing its details.'
      )

    }finally{

      lock.current=false
      setBusy(false)

    }
  }

  const rows=expenses.filter(e=>
    e.voucher_type===mode&&
    `${e.voucher_number} ${e.payee} ${e.description} ${e.transaction_reference}`
      .toLowerCase().includes(search.toLowerCase())
  )

  return (
    <div className="party-workspace party-profile">

      <section className="fin-card">

        <h2>Monthly Expense Summary</h2>
        <p>{today.slice(0,7)} · PKR</p>

        <div className="party-summary-grid">

          <div>
            <small>Total Paid Expenses</small>
            <strong>
              PKR {money(summary.total_expenses)}
            </strong>
          </div>

          <div>
            <small>Salaries Paid</small>
            <strong>
              PKR {money(summary.total_salaries)}
            </strong>
          </div>

          <div>
            <small>Other Expenses</small>
            <strong>
              PKR {money(summary.other_expenses)}
            </strong>
          </div>

        </div>

        <p>
          {summary.voucher_count} posted expense and salary vouchers.
        </p>

        <small>
          Voucher totals only. Manual expenses and
          historical balances are not included here.
        </small>

      </section>

      <section className="fin-card">

        <div className="party-profile-buttons">

          <button
            disabled={busy||uncertain}
            className={mode==='EV'
              ?'':'party-profile-secondary'}
            onClick={()=>switchMode('EV')}>
            Expense Voucher
          </button>

          <button
            disabled={busy||uncertain}
            className={mode==='SV'
              ?'':'party-profile-secondary'}
            onClick={()=>switchMode('SV')}>
            Salary Voucher
          </button>

        </div>

        <h2>
          {mode==='SV'
            ?'New Salary Payment'
            :'New Expense Voucher'}
        </h2>

        {notice&&(
          <p role="status"
            className="party-profile-notice">
            {notice}
          </p>
        )}

        {!accounts.length&&(
          <p className="party-warning">
            Create a payment account first.
            {' '}
            <Link href="/accounts?section=bank">
              Bank & Cash Accounts
            </Link>
          </p>
        )}

        <fieldset disabled={busy||uncertain}>

          <div className="party-profile-grid">

            <label>

              Payment Date

              <input
                type="date"
                max={today}
                value={date}
                onChange={e=>{
                  setDate(e.target.value)
                  setConfirmed(false)
                }}/>

            </label>

            {mode==='EV'?(
              <label>

                Expense Category

                <select value={code}
                  onChange={e=>{
                    setCode(Number(e.target.value))
                    setConfirmed(false)
                  }}>

                  {categories.filter(c=>c.code!==6100)
                    .map(c=>(
                      <option key={c.code} value={c.code}>
                        {c.name}
                      </option>
                    ))}

                </select>

              </label>
            ):(
              <label>

                Salary Month

                <input
                  type="month"
                  max={date.slice(0,7)}
                  value={salaryMonth}
                  onChange={e=>{
                    setSalaryMonth(e.target.value)
                    setConfirmed(false)
                  }}/>

              </label>
            )}

            <label>

              {mode==='SV'
                ?'Employee Name'
                :'Paid To / Payee'}

              <input
                maxLength={200}
                value={payee}
                onChange={e=>{
                  setPayee(e.target.value)
                  setConfirmed(false)
                }}/>

            </label>

            <label>

              Payment Account

              <select value={account}
                onChange={e=>{
                  setAccount(e.target.value)
                  setConfirmed(false)
                }}>

                <option value="">Select bank or cash</option>

                {accounts.map(a=>(
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.account_type})
                  </option>
                ))}

              </select>

              {account&&(
                <small>
                  Allocated ERP balance:
                  {' PKR '}
                  {money(
                    accounts.find(a=>a.id===account)
                      ?.balance||'0'
                  )}
                </small>
              )}

            </label>

            <label>

              Amount (PKR)

              <input
                inputMode="decimal"
                value={amount}
                onChange={e=>{
                  setAmount(e.target.value)
                  setConfirmed(false)
                }}/>

            </label>

            <label>

              Unique Transaction Reference

              <input
                maxLength={150}
                value={reference}
                onChange={e=>{
                  setReference(e.target.value)
                  setConfirmed(false)
                }}/>

            </label>

            <label>

              Description / Particulars

              <textarea
                rows={3}
                maxLength={500}
                value={description}
                onChange={e=>{
                  setDescription(e.target.value)
                  setConfirmed(false)
                }}/>

            </label>

          </div>

          <label style={{
            display:'flex',
            alignItems:'flex-start',
            gap:10,
            marginBottom:20,
          }}>

            <input type="checkbox"
              style={{width:'auto'}}
              checked={confirmed}
              onChange={e=>
                setConfirmed(e.target.checked)
              }/>

            <span>
              I confirm this is a genuine paid expense
              which has not already been posted or
              accrued in the General Ledger.
            </span>

          </label>

        </fieldset>

        <button
          disabled={!valid||busy}
          onClick={post}>

          {busy?'Posting...':
            uncertain?'Retry Same Voucher':
            mode==='SV'
              ?'Post Salary Voucher'
              :'Post Expense Voucher'}

        </button>

      </section>

      <section className="fin-card">

        <h2>
          {mode==='SV'
            ?'Salary Payment Register'
            :'Expense Voucher Register'}
        </h2>

        <p>Filtered from the latest 100 vouchers.</p>

        <input
          placeholder="Search voucher, payee or reference"
          value={search}
          onChange={e=>setSearch(e.target.value)}
        />

        <div className="party-table">

          <table>

            <thead>

              <tr>
                <th>Voucher No.</th>
                <th>Date</th>
                <th>Payee</th>
                <th>
                  {mode==='SV'
                    ?'Salary Month':'Category'}
                </th>
                <th>Description</th>
                <th>Payment Account</th>
                <th>Reference</th>
                <th>Amount (PKR)</th>
              </tr>

            </thead>

            <tbody>

              {rows.map(e=>(
                <tr key={e.id}>

                  <td>{e.voucher_number}</td>
                  <td>{e.expense_date}</td>
                  <td>{e.payee}</td>

                  <td>
                    {e.salary_month
                      ?e.salary_month.slice(0,7)
                      :categories.find(
                        c=>c.code===e.account_code
                      )?.name||e.account_code}
                  </td>

                  <td>{e.description}</td>

                  <td>
                    {accounts.find(
                      a=>a.id===e.money_account_id
                    )?.name||e.money_account_id}
                  </td>

                  <td>{e.transaction_reference}</td>

                  <td className="party-balance">
                    {money(e.amount)}
                  </td>

                </tr>
              ))}

              {!rows.length&&(
                <tr>
                  <td colSpan={8}>
                    No matching vouchers.
                  </td>
                </tr>
              )}

            </tbody>

          </table>

        </div>

      </section>

    </div>
  )
}
