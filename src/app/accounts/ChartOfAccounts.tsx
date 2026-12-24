'use client'

import { useState } from 'react'
import './chart-of-accounts.css'

export type FinanceAccount = {
  code: number
  name: string
  category: string
  parent_code: number | null
  normal_side: 'Debit' | 'Credit' | null
  is_postable: boolean
  is_active: boolean
}

export default function ChartOfAccounts({
  accounts,
}: {
  accounts: FinanceAccount[]
}) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [status, setStatus] = useState('all')
  const [collapsed, setCollapsed] = useState<number[]>([])

  const groups = accounts.filter(a => !a.is_postable)
  const posting = accounts.filter(a => a.is_postable)
  const active = posting.filter(a => a.is_active)

  const term = search.trim().toLowerCase()

  const visibleGroups = groups
    .filter(g => category === 'all' || String(g.code) === category)
    .map(group => ({
      ...group,
      children: posting.filter(a =>
        a.parent_code === group.code &&
        (status === 'all' ||
          (status === 'active' ? a.is_active : !a.is_active)) &&
        (!term ||
          String(a.code).includes(term) ||
          a.name.toLowerCase().includes(term) ||
          group.name.toLowerCase().includes(term) ||
          String(group.code).includes(term))
      ),
    }))
    .filter(g => g.children.length > 0)

  const visibleCount = visibleGroups.reduce(
    (total, g) => total + g.children.length, 0
  )

  function toggle(code: number) {
    setCollapsed(previous =>
      previous.includes(code)
        ? previous.filter(c => c !== code)
        : [...previous, code]
    )
  }

  function reset() {
    setSearch('')
    setCategory('all')
    setStatus('all')
    setCollapsed([])
  }

  return (
    <div className="coa">

      <div className="coa-stats">
        {[
          ['Total Accounts', accounts.length],
          ['Account Groups', groups.length],
          ['Posting Accounts', posting.length],
          ['Active Posting Accounts', active.length],
        ].map(([label, value]) => (
          <div className="fin-card coa-stat" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>

      <section className="fin-card coa-controls">

        <div className="coa-control-heading">
          <div>
            <h2>Account Directory</h2>
            <p>Central accounting classification structure</p>
          </div>
          <span className="coa-readonly">Read only</span>
        </div>

        <div className="coa-filters">
          <label>
            Search accounts
            <input
              value={search}
              placeholder="Account code or name"
              onChange={e => setSearch(e.target.value)}
            />
          </label>

          <label>
            Account category
            <select
              value={category}
              onChange={e => setCategory(e.target.value)}
            >
              <option value="all">All categories</option>
              {groups.map(g => (
                <option key={g.code} value={g.code}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>

          <label>
            Account status
            <select
              value={status}
              onChange={e => setStatus(e.target.value)}
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>

          <button onClick={reset}>Reset</button>
        </div>

        <div className="coa-toolbar">
          <span>
            Showing {visibleCount} of {posting.length} posting accounts
          </span>

          <div>
            <button onClick={() => setCollapsed([])}>
              Expand all
            </button>

            <button onClick={() =>
              setCollapsed(groups.map(g => g.code))
            }>
              Collapse all
            </button>
          </div>
        </div>
      </section>

      {visibleGroups.length === 0 && (
        <section className="fin-card coa-empty">
          No accounts match your filters.
        </section>
      )}

      {visibleGroups.map(group => (
        <section className="fin-card coa-group" key={group.code}>

          <button
            className="coa-group-header"
            onClick={() => toggle(group.code)}
            aria-expanded={!collapsed.includes(group.code)}
          >
            <span className="coa-group-code">{group.code}</span>

            <span className="coa-group-name">
              {group.name}
            </span>

            <span className="coa-group-count">
              {group.children.length} accounts
            </span>

            <span>
              {collapsed.includes(group.code) ? '+' : '−'}
            </span>
          </button>

          {!collapsed.includes(group.code) && (
            <div className="coa-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Account Code</th>
                    <th>Account Name</th>
                    <th>Normal Side</th>
                    <th>Type</th>
                    <th>Status</th>
                  </tr>
                </thead>

                <tbody>
                  {group.children.map(account => (
                    <tr key={account.code}>

                      <td className="coa-code">
                        {account.code}
                      </td>

                      <td className="coa-name">
                        {account.name}
                      </td>

                      <td>
                        <span className={
                          account.normal_side === 'Debit'
                            ? 'coa-debit'
                            : 'coa-credit'
                        }>
                          {account.normal_side || '—'}
                        </span>
                      </td>

                      <td>Posting</td>

                      <td>
                        <span className={
                          account.is_active
                            ? 'coa-active'
                            : 'coa-inactive'
                        }>
                          {account.is_active
                            ? 'Active'
                            : 'Inactive'}
                        </span>
                      </td>

                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

        </section>
      ))}

      <div className="coa-note">
        Account balances will be available after journal
        and opening balance integration.
      </div>

    </div>
  )
}
