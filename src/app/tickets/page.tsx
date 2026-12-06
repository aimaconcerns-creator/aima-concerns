import Link from 'next/link'
import { montserrat } from '@/lib/local-montserrat'
import { createClient } from '@/utils/supabase/server'
import SiteHeader from '@/components/SiteHeader'
import { flightDuration, formatDuration } from '@/lib/flightTime'

export const dynamic = 'force-dynamic'

type SearchParams = {
  from?: string
  to?: string
  date?: string
  journey?: string
  airline?: string
  min?: string
  max?: string
  availability?: string
  time?: string
  sort?: string
}

type FlightLeg = {
  origin: string
  destination: string
  departure_datetime: string
  arrival_datetime: string
  flight_number?: string
}

type Airline = {
  name: string
  logo_url?: string | null
}

type Ticket = FlightLeg & {
  id: string
  airline_id: string
  airlines: Airline | Airline[] | null
  ticket_type: string
  price: number
  child_price?: number | null
  infant_price?: number | null
  available_seats: number
  status: string
  baggage_allowance?: string | null
  return_departure_datetime?: string | null
  return_arrival_datetime?: string | null
  return_flight_number?: string | null
  segments?: unknown
}

const WHATSAPP = '923224631622'

const airportCode = (label: string) =>
  label.match(/\(([A-Z]{3})\)/)?.[1] || label.trim()

const airportName = (label: string) =>
  label.replace(/\s*\([A-Z]{3}\)/, '').trim()

const clock = (value: string) => value?.slice(11, 16) || '—'

const dayLabel = (value: string) => {
  if (!value) return '—'

  const date = new Date(value.slice(0, 10) + 'T00:00:00Z')

  if (Number.isNaN(date.getTime())) return '—'

  return date.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
}

const money = (value: number) =>
  Number(value).toLocaleString('en-PK', {
    maximumFractionDigits: 0,
  })

function airlineOf(ticket: Ticket) {
  return Array.isArray(ticket.airlines)
    ? ticket.airlines[0]
    : ticket.airlines
}

function minutesOf(leg: FlightLeg) {
  const result = flightDuration(
    leg.origin,
    leg.departure_datetime,
    leg.destination,
    leg.arrival_datetime
  )

  return result !== null &&
    Number.isFinite(result) &&
    result > 0
    ? result
    : null
}

function nextDay(departure: string, arrival: string) {
  const days = Math.round(
    (
      Date.parse(arrival.slice(0, 10) + 'T00:00:00Z') -
      Date.parse(departure.slice(0, 10) + 'T00:00:00Z')
    ) / 86400000
  )

  return Number.isFinite(days) && days !== 0
    ? days > 0 ? `+${days}` : String(days)
    : ''
}

function isFlightLeg(value: unknown): value is FlightLeg {
  if (!value || typeof value !== 'object') return false

  const leg = value as Record<string, unknown>

  return [
    'origin',
    'destination',
    'departure_datetime',
    'arrival_datetime',
  ].every(
    key =>
      typeof leg[key] === 'string' &&
      (leg[key] as string).trim().length > 0
  )
}

function legsOf(ticket: Ticket): FlightLeg[] {
  const legs: FlightLeg[] = [ticket]

  if (
    ticket.ticket_type === 'Return' &&
    ticket.return_departure_datetime &&
    ticket.return_arrival_datetime
  ) {
    legs.push({
      origin: ticket.destination,
      destination: ticket.origin,
      departure_datetime: ticket.return_departure_datetime,
      arrival_datetime: ticket.return_arrival_datetime,
      flight_number: ticket.return_flight_number || undefined,
    })
  }

  if (
    ticket.ticket_type === 'Multi City' &&
    Array.isArray(ticket.segments)
  ) {
    legs.push(...ticket.segments.filter(isFlightLeg))
  }

  return legs
}

function totalDuration(ticket: Ticket) {
  const durations = legsOf(ticket).map(minutesOf)

  if (durations.some(value => value === null)) {
    return Number.POSITIVE_INFINITY
  }

  return durations.reduce<number>(
    (total, value) => total + (value || 0),
    0
  )
}

function isSoldOut(ticket: Ticket) {
  return (
    ticket.status === 'Sold Out' ||
    Number(ticket.available_seats) <= 0
  )
}

function canBook(ticket: Ticket) {
  return (
    ticket.status === 'Booking Open' &&
    !isSoldOut(ticket)
  )
}

function matchesAirport(label: string, search: string) {
  return label.toLowerCase().includes(
    search.trim().toLowerCase()
  )
}

function WhatsAppLink(ticket?: Ticket) {
  const message = ticket
    ? [
        'Hello AIMA CONCERNS,',
        '',
        'I need assistance with this flight:',
        `${ticket.origin} to ${ticket.destination}`,
        `Flight: ${ticket.flight_number || '—'}`,
        `Departure: ${dayLabel(ticket.departure_datetime)} ${clock(ticket.departure_datetime)}`,
        `Journey: ${ticket.ticket_type}`,
        '',
        `https://aimaconcerns.com/tickets/${ticket.id}`,
      ].join('\n')
    : 'Hello AIMA CONCERNS, I need assistance finding a flight.'

  return `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(message)}`
}

function Icon({
  name,
  size = 20,
}: {
  name: string
  size?: number
}) {
  const paths: Record<string, React.ReactNode> = {
    plane: (
      <>
        <path d="M17 21v-8l-5-3-5 3v8l5-3 5 3Z" />
        <path d="M12 2v16M3 12l9-6 9 6" />
      </>
    ),
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </>
    ),
    arrow: (
      <>
        <path d="M4 12h16" />
        <path d="m14 6 6 6-6 6" />
      </>
    ),
    chevron: <path d="m6 9 6 6 6-6" />,
    filter: (
      <>
        <path d="M4 7h16M4 17h16" />
        <circle cx="9" cy="7" r="2" fill="currentColor" />
        <circle cx="15" cy="17" r="2" fill="currentColor" />
      </>
    ),
    bag: (
      <>
        <rect x="5" y="7" width="14" height="14" rx="3" />
        <path d="M9 7V4h6v3M9 11v6M15 11v6" />
      </>
    ),
    shield: (
      <>
        <path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
    wallet: (
      <>
        <rect x="3" y="5" width="18" height="15" rx="3" />
        <path d="M21 10h-6v5h6" />
      </>
    ),
    message: (
      <path d="M20 11a8 8 0 0 1-8 8 9 9 0 0 1-3-.6L4 20l1.6-5A8 8 0 1 1 20 11Z" />
    ),
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="3" />
        <path d="M7 3v4M17 3v4M3 10h18" />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] || paths.plane}
    </svg>
  )
}

function FlightRoute({ leg }: { leg: FlightLeg }) {
  const duration = minutesOf(leg)

  return (
    <div className="af-route">
      <div className="af-airport">
        <strong>{clock(leg.departure_datetime)}</strong>
        <b>{airportCode(leg.origin)}</b>
        <span>{airportName(leg.origin)}</span>
        <small>{dayLabel(leg.departure_datetime)}</small>
      </div>

      <div className="af-route-middle">
        <span className="af-duration">
          {duration === null
            ? 'Duration unavailable'
            : formatDuration(duration)}
        </span>

        <div className="af-route-track">
          <i />
          <span />
          <svg
            viewBox="0 0 24 24"
            width="24"
            height="24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M22 12c0-.8-.6-1.4-1.4-1.4H15L8 3H5l4 7.6H4.5L2 8H0l2 4-2 4h2l2.5-2.6H9L5 21h3l7-7.6h5.6c.8 0 1.4-.6 1.4-1.4Z" />
          </svg>
          <span />
          <i />
        </div>

        <small>{leg.flight_number || 'Flight duration'}</small>
      </div>

      <div className="af-airport af-arrival">
        <strong>
          {clock(leg.arrival_datetime)}
          <sup>{nextDay(
            leg.departure_datetime,
            leg.arrival_datetime
          )}</sup>
        </strong>
        <b>{airportCode(leg.destination)}</b>
        <span>{airportName(leg.destination)}</span>
        <small>{dayLabel(leg.arrival_datetime)}</small>
      </div>
    </div>
  )
}

export default async function TicketsListPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const raw = await searchParams

  const get = (key: keyof SearchParams) =>
    typeof raw[key] === 'string'
      ? raw[key]!.trim()
      : ''

  const from = get('from')
  const to = get('to')
  const date = get('date')
  const journey = get('journey')
  const airline = get('airline')
  const min = get('min')
  const max = get('max')
  const availability = get('availability')
  const time = get('time')
  const sort = get('sort') || 'earliest'

  const supabase = await createClient()

  const { data, error } = await supabase
    .from('tickets')
    .select(`
      id,
      airline_id,
      origin,
      destination,
      flight_number,
      departure_datetime,
      arrival_datetime,
      ticket_type,
      price,
      child_price,
      infant_price,
      available_seats,
      status,
      baggage_allowance,
      return_departure_datetime,
      return_arrival_datetime,
      return_flight_number,
      segments,
      airlines(name, logo_url)
    `)
    .eq('is_hidden', false)
    .gte('departure_datetime', new Date().toISOString())
    .order('departure_datetime', { ascending: true })

  const allTickets = (data || []) as unknown as Ticket[]

  const airports = Array.from(
    new Set(
      allTickets.flatMap(ticket =>
        legsOf(ticket).flatMap(leg => [
          leg.origin,
          leg.destination,
        ])
      )
    )
  ).sort()

  const airlines = Array.from(
    new Map(
      allTickets
        .filter(ticket => ticket.airline_id)
        .map(ticket => [
          ticket.airline_id,
          airlineOf(ticket)?.name || 'Airline',
        ])
    ).entries()
  ).sort((a, b) => a[1].localeCompare(b[1]))

  const minValue = min !== '' ? Number(min) : null
  const maxValue = max !== '' ? Number(max) : null

  const tickets = allTickets.filter(ticket => {
    if (from && !matchesAirport(ticket.origin, from)) {
      return false
    }

    if (to && !matchesAirport(ticket.destination, to)) {
      return false
    }

    if (date && ticket.departure_datetime.slice(0, 10) !== date) {
      return false
    }

    if (journey && ticket.ticket_type !== journey) {
      return false
    }

    if (airline && ticket.airline_id !== airline) {
      return false
    }

    if (
      minValue !== null &&
      Number.isFinite(minValue) &&
      Number(ticket.price) < minValue
    ) {
      return false
    }

    if (
      maxValue !== null &&
      Number.isFinite(maxValue) &&
      Number(ticket.price) > maxValue
    ) {
      return false
    }

    if (availability === 'available' && !canBook(ticket)) {
      return false
    }

    if (time) {
      const hour = Number(
        ticket.departure_datetime.slice(11, 13)
      )

      if (time === 'morning' && !(hour >= 6 && hour < 12)) {
        return false
      }

      if (time === 'afternoon' && !(hour >= 12 && hour < 18)) {
        return false
      }

      if (time === 'evening' && !(hour >= 18 && hour < 24)) {
        return false
      }

      if (time === 'night' && !(hour >= 0 && hour < 6)) {
        return false
      }
    }

    return true
  })

  const byDeparture = (a: Ticket, b: Ticket) =>
    a.departure_datetime.localeCompare(b.departure_datetime)

  tickets.sort((a, b) => {
    if (sort === 'cheapest') {
      return Number(a.price) - Number(b.price) ||
        byDeparture(a, b)
    }

    if (sort === 'fastest') {
      return totalDuration(a) - totalDuration(b) ||
        byDeparture(a, b)
    }

    if (sort === 'recommended') {
      return Number(canBook(b)) - Number(canBook(a)) ||
        Number(a.price) - Number(b.price) ||
        byDeparture(a, b)
    }

    return byDeparture(a, b)
  })

  const availableTickets = tickets.filter(canBook)

  const cheapest = availableTickets.length
    ? Math.min(...availableTickets.map(ticket => Number(ticket.price)))
    : null

  const activeFilters = [
    journey,
    airline,
    min,
    max,
    availability,
    time,
  ].filter(Boolean).length

  const params: SearchParams = {
    from,
    to,
    date,
    journey,
    airline,
    min,
    max,
    availability,
    time,
    sort,
  }

  const href = (changes: Partial<SearchParams>) => {
    const next = { ...params, ...changes }
    const query = new URLSearchParams()

    Object.entries(next).forEach(([key, value]) => {
      if (value) query.set(key, value)
    })

    return `/tickets?${query.toString()}`
  }

  return (
    <div className={`${montserrat.className} af-page`}>

      <style>{`
        .af-page {
          --teal: #2f7f7a;
          --deep: #0d3b47;
          --jade: #5fae8c;
          --gold: #d9a441;
          --navy: #12335f;
          --muted: #60777c;
          --border: #dce7e5;
          background: #f3f7f6;
          color: var(--deep);
          min-height: 100vh;
        }

        .af-page *,
        .af-page *::before,
        .af-page *::after {
          box-sizing: border-box;
        }

        .af-page a {
          text-decoration: none;
        }

        .af-page button,
        .af-page input,
        .af-page select {
          font-family: inherit;
        }

        .af-hero {
          position: relative;
          overflow: hidden;
          background:
            radial-gradient(
              ellipse at 88% 20%,
              rgba(95,174,140,.3),
              transparent 42%
            ),
            linear-gradient(
              120deg,
              #0d3b47 5%,
              #205f63 100%
            );
          padding: 64px 24px 108px;
          color: #fff;
        }

        .af-hero::before,
        .af-hero::after {
          content: '';
          position: absolute;
          width: 600px;
          height: 600px;
          border: 1px solid rgba(255,255,255,.1);
          border-radius: 50%;
          pointer-events: none;
        }

        .af-hero::before {
          top: -320px;
          right: -100px;
        }

        .af-hero::after {
          top: -250px;
          right: -30px;
        }

        .af-hero-inner {
          position: relative;
          max-width: 1240px;
          margin: auto;
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          gap: 24px;
        }

        .af-eyebrow {
          display: flex;
          align-items: center;
          gap: 10px;
          font-size: 11px;
          font-weight: 700;
          color: #c5dfd4;
          letter-spacing: 2px;
          text-transform: uppercase;
          margin-bottom: 20px;
        }

        .af-eyebrow::before {
          content: '';
          width: 25px;
          height: 2px;
          background: #d9a441;
        }

        .af-hero h1 {
          margin: 0;
          font-size: clamp(34px, 4.4vw, 64px);
          font-weight: 700;
          letter-spacing: -2.8px;
          line-height: 1.08;
        }

        .af-hero h1 span {
          color: #a3d6bc;
        }

        .af-hero p {
          color: #d3e5e1;
          line-height: 1.8;
          font-size: 14px;
          margin: 18px 0 0;
          max-width: 550px;
        }

        .af-hero-stamp {
          flex-shrink: 0;
          border-left: 1px solid rgba(255,255,255,.3);
          padding: 10px 0 10px 24px;
        }

        .af-hero-stamp strong {
          display: block;
          font-size: 34px;
          color: #f0c675;
          font-weight: 600;
        }

        .af-hero-stamp span {
          color: #c5dfd4;
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 1px;
          text-transform: uppercase;
        }

        .af-wrap {
          position: relative;
          max-width: 1280px;
          margin: -62px auto 0;
          padding: 0 20px 64px;
        }

        .af-search {
          background: #fff;
          border: 1px solid var(--border);
          border-radius: 20px;
          padding: 24px;
          box-shadow: 0 18px 45px rgba(13,59,71,.10);
        }

        .af-search-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          margin-bottom: 22px;
        }

        .af-search-top h2 {
          font-size: 17px;
          font-weight: 750;
          margin: 0;
        }

        .af-journeys {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 6px;
        }

        .af-journey {
          position: relative;
          cursor: pointer;
        }

        .af-journey input {
          position: absolute;
          opacity: 0;
          width: 1px;
          height: 1px;
        }

        .af-journey span {
          display: block;
          padding: 9px 15px;
          border: 1px solid transparent;
          color: #60777c;
          border-radius: 9px;
          font-size: 12px;
          font-weight: 650;
          transition: background .15s;
        }

        .af-journey input:checked + span {
          background: #e5f2ed;
          color: #21645e;
          border-color: #cfe5db;
        }

        .af-journey input:focus-visible + span {
          outline: 2px solid var(--teal);
          outline-offset: 2px;
        }

        .af-search-grid {
          display: grid;
          grid-template-columns: 1.25fr 1.25fr 1fr auto;
          gap: 10px;
          align-items: stretch;
        }

        .af-search-field {
          border: 1px solid #dce7e5;
          border-radius: 12px;
          padding: 12px 15px;
          min-width: 0;
          transition: border-color .2s;
        }

        .af-search-field:focus-within {
          border-color: var(--teal);
          box-shadow: 0 0 0 3px rgba(47,127,122,.08);
        }

        .af-search-field label {
          display: block;
          color: var(--muted);
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 1px;
          text-transform: uppercase;
          margin-bottom: 7px;
        }

        .af-search-field input {
          width: 100%;
          min-width: 0;
          padding: 0;
          border: 0;
          outline: none;
          background: transparent;
          color: var(--deep);
          font-size: 16px;
          font-weight: 650;
        }

        .af-search-field input::placeholder {
          color: #91a19f;
          font-weight: 500;
        }

        .af-primary {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 10px;
          border: 0;
          border-radius: 10px;
          background: var(--teal);
          color: #fff;
          padding: 15px 24px;
          font-size: 13px;
          font-weight: 750;
          cursor: pointer;
          transition: background .2s, transform .2s;
        }

        .af-primary:hover {
          background: #205e5c;
          transform: translateY(-1px);
        }

        .af-search-hint {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 14px;
          font-size: 11px;
          color: #718581;
        }

        .af-clear {
          color: var(--teal);
          font-weight: 700;
          font-size: 12px;
        }

        .af-trust {
          display: flex;
          justify-content: center;
          align-items: center;
          flex-wrap: wrap;
          gap: 32px;
          padding: 24px 12px;
        }

        .af-trust span {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 11px;
          color: #52716b;
          font-weight: 600;
        }

        .af-trust svg {
          color: var(--teal);
        }

        .af-result-head {
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          gap: 16px;
          margin: 12px 0 22px;
        }

        .af-result-head h2 {
          font-size: clamp(22px, 3vw, 31px);
          font-weight: 750;
          letter-spacing: -1px;
          margin: 0 0 7px;
        }

        .af-result-head p {
          font-size: 12px;
          color: var(--muted);
          margin: 0;
          line-height: 1.6;
        }

        .af-starting {
          text-align: right;
          flex-shrink: 0;
        }

        .af-starting span {
          display: block;
          color: var(--muted);
          font-size: 11px;
          margin-bottom: 4px;
        }

        .af-starting strong {
          color: var(--teal);
          font-size: 23px;
          letter-spacing: -.8px;
        }

        .af-layout {
          display: grid;
          grid-template-columns: 246px minmax(0,1fr);
          gap: 24px;
          align-items: start;
        }

        .af-sidebar {
          background: #fff;
          border: 1px solid var(--border);
          border-radius: 16px;
          padding: 20px;
          position: sticky;
          top: 24px;
        }

        .af-filter-title {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          color: var(--deep);
          font-size: 14px;
          font-weight: 750;
          cursor: pointer;
          list-style: none;
        }

        .af-filter-title::-webkit-details-marker {
          display: none;
        }

        .af-filter-title > span {
          display: flex;
          align-items: center;
          gap: 9px;
        }

        .af-filter-count {
          color: var(--teal);
          font-size: 11px;
          font-weight: 700;
        }

        .af-filter-group {
          margin-top: 20px;
          padding-top: 18px;
          border-top: 1px solid #e6eeeb;
        }

        .af-filter-group label,
        .af-filter-group .af-label {
          display: block;
          font-size: 12px;
          font-weight: 700;
          margin-bottom: 10px;
          color: var(--deep);
        }

        .af-filter-group select,
        .af-filter-group input[type=number] {
          width: 100%;
          border: 1px solid var(--border);
          border-radius: 8px;
          background: #f9fbfa;
          color: var(--deep);
          padding: 11px 10px;
          outline: none;
          font-size: 12px;
          min-width: 0;
        }

        .af-filter-group select:focus,
        .af-filter-group input:focus {
          border-color: var(--teal);
        }

        .af-price-range {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 7px;
        }

        .af-sidebar .af-primary {
          width: 100%;
          margin-top: 20px;
          padding: 13px;
        }

        .af-filter-reset {
          display: block;
          text-align: center;
          color: var(--teal);
          margin-top: 13px;
          font-size: 11px;
          font-weight: 700;
        }

        .af-sidebar-help {
          border-radius: 10px;
          background: #eef6f2;
          margin-top: 24px;
          padding: 15px;
        }

        .af-sidebar-help strong {
          font-size: 12px;
          display: block;
          color: var(--deep);
        }

        .af-sidebar-help p {
          color: var(--muted);
          font-size: 11px;
          line-height: 1.7;
          margin: 7px 0 12px;
        }

        .af-sidebar-help a {
          display: flex;
          align-items: center;
          gap: 7px;
          color: var(--teal);
          font-size: 11px;
          font-weight: 750;
        }

        .af-sort {
          display: grid;
          grid-template-columns: repeat(4,minmax(0,1fr));
          background: #fff;
          border: 1px solid var(--border);
          border-radius: 13px;
          overflow: hidden;
          margin-bottom: 16px;
        }

        .af-sort a {
          position: relative;
          display: block;
          padding: 16px 12px;
          color: #60777c;
          border-right: 1px solid #e6eeeb;
          transition: background .2s;
        }

        .af-sort a:last-child {
          border-right: 0;
        }

        .af-sort a strong {
          display: block;
          font-size: 13px;
          font-weight: 750;
        }

        .af-sort a small {
          display: block;
          font-size: 10px;
          margin-top: 5px;
        }

        .af-sort a.active {
          background: #e8f4ef;
          color: var(--teal);
        }

        .af-sort a.active::after {
          content: '';
          position: absolute;
          height: 3px;
          background: var(--teal);
          bottom: 0;
          left: 0;
          right: 0;
        }

        .af-sort a:hover {
          background: #f0f7f3;
        }

        .af-ticket {
          background: #fff;
          border: 1px solid var(--border);
          border-radius: 17px;
          margin-bottom: 16px;
          overflow: hidden;
          transition: box-shadow .2s, border-color .2s;
        }

        .af-ticket:hover {
          border-color: #b1cec5;
          box-shadow: 0 8px 25px rgba(13,59,71,.07);
        }

        .af-ticket-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          padding: 18px 20px;
          border-bottom: 1px solid #edf2ef;
        }

        .af-airline {
          display: flex;
          gap: 12px;
          align-items: center;
          min-width: 0;
        }

        .af-logo {
          width: 46px;
          height: 46px;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 1px solid #e5eeea;
          background: #fff;
          color: var(--teal);
          border-radius: 11px;
          flex-shrink: 0;
          overflow: hidden;
        }

        .af-logo img {
          width: 37px;
          height: 37px;
          object-fit: contain;
        }

        .af-airline strong {
          display: block;
          font-size: 14px;
          font-weight: 750;
          overflow-wrap: anywhere;
        }

        .af-airline small {
          color: var(--muted);
          font-size: 11px;
          display: block;
          margin-top: 5px;
        }

        .af-ticket-meta {
          display: flex;
          align-items: center;
          justify-content: flex-end;
          flex-wrap: wrap;
          gap: 8px;
        }

        .af-status {
          display: inline-flex;
          gap: 6px;
          align-items: center;
          font-size: 10px;
          font-weight: 700;
          color: #287557;
          background: #e8f5ec;
          padding: 7px 10px;
          border-radius: 6px;
          white-space: nowrap;
        }

        .af-status::before {
          content: '';
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: currentColor;
        }

        .af-status.closed {
          color: #78817d;
          background: #eef1ef;
        }

        .af-status.low {
          background: #fff1dd;
          color: #986318;
        }

        .af-ticket-body {
          display: grid;
          grid-template-columns: minmax(0,1fr) 190px;
        }

        .af-itinerary {
          padding: 24px 20px;
          min-width: 0;
        }

        .af-route {
          display: grid;
          grid-template-columns:
            minmax(0,1fr)
            minmax(85px,.95fr)
            minmax(0,1fr);
          gap: 13px;
          align-items: center;
        }

        .af-airport {
          min-width: 0;
        }

        .af-airport strong {
          display: block;
          font-size: 32px;
          line-height: 1;
          font-weight: 750;
          letter-spacing: -1.5px;
          color: var(--deep);
          font-variant-numeric: tabular-nums;
        }

        .af-airport strong sup {
          color: #b06e39;
          font-size: 11px;
          letter-spacing: 0;
          margin-left: 3px;
        }

        .af-airport b {
          display: block;
          font-size: 14px;
          margin-top: 10px;
          font-weight: 750;
          overflow-wrap: anywhere;
        }

        .af-airport span {
          display: block;
          font-size: 12px;
          color: #55716f;
          margin-top: 4px;
          overflow-wrap: anywhere;
        }

        .af-airport small {
          color: var(--muted);
          font-size: 10px;
          display: block;
          margin-top: 8px;
        }

        .af-arrival {
          text-align: right;
        }

        .af-route-middle {
          text-align: center;
          min-width: 0;
        }

        .af-duration {
          color: #3e6662;
          font-size: 11px;
          font-weight: 700;
        }

        .af-route-track {
          display: flex;
          align-items: center;
          gap: 4px;
          color: var(--teal);
          margin: 9px 0;
        }

        .af-route-track i {
          width: 7px;
          height: 7px;
          border: 2px solid #6caaa0;
          border-radius: 50%;
          flex-shrink: 0;
        }

        .af-route-track span {
          flex: 1;
          border-top: 1px dashed #87b5ab;
        }

        .af-route-track svg {
          flex-shrink: 0;
          width: 21px;
        }

        .af-route-middle small {
          font-size: 10px;
          color: var(--muted);
        }

        .af-leg-label {
          display: inline-block;
          font-size: 10px;
          font-weight: 750;
          letter-spacing: .7px;
          text-transform: uppercase;
          color: var(--teal);
          margin-bottom: 14px;
        }

        .af-baggage {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 16px;
          margin-top: 20px;
        }

        .af-baggage span {
          display: inline-flex;
          gap: 6px;
          align-items: center;
          color: var(--muted);
          font-size: 11px;
        }

        .af-baggage svg {
          color: var(--teal);
        }

        .af-fare {
          background: #f8fbfa;
          border-left: 1px solid #e5eeea;
          padding: 22px 17px;
          display: flex;
          flex-direction: column;
          align-items: stretch;
          justify-content: center;
        }

        .af-fare-label {
          color: var(--muted);
          font-size: 10px;
          font-weight: 650;
        }

        .af-fare strong {
          margin: 7px 0;
          font-size: 27px;
          letter-spacing: -1.3px;
          font-weight: 750;
          color: var(--deep);
          white-space: nowrap;
        }

        .af-fare strong small {
          font-size: 12px;
          letter-spacing: 0;
          margin-right: 4px;
        }

        .af-fare-note {
          font-size: 10px;
          color: var(--muted);
          line-height: 1.5;
        }

        .af-select {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          background: var(--deep);
          color: #fff;
          font-size: 12px;
          font-weight: 750;
          padding: 13px 10px;
          border-radius: 9px;
          margin-top: 15px;
          transition: background .2s;
        }

        .af-select:hover {
          background: var(--teal);
        }

        .af-select.disabled {
          background: #e5ebe8;
          color: #73827b;
        }

        .af-details {
          border-top: 1px solid #edf2ef;
        }

        .af-details summary {
          cursor: pointer;
          list-style: none;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 15px 20px;
          color: var(--teal);
          font-size: 11px;
          font-weight: 700;
        }

        .af-details summary::-webkit-details-marker {
          display: none;
        }

        .af-details summary span {
          display: flex;
          align-items: center;
          gap: 7px;
        }

        .af-details[open] summary svg {
          transform: rotate(180deg);
        }

        .af-details-content {
          padding: 4px 20px 24px;
        }

        .af-detail-leg {
          border-top: 1px dashed var(--border);
          padding: 22px 0;
        }

        .af-detail-leg:first-child {
          border-top: 0;
        }

        .af-fare-breakdown {
          display: grid;
          grid-template-columns: repeat(3,minmax(0,1fr));
          gap: 10px;
          background: #f3f8f5;
          padding: 14px;
          border-radius: 10px;
          margin-bottom: 15px;
        }

        .af-fare-breakdown span {
          display: block;
          color: var(--muted);
          font-size: 10px;
        }

        .af-fare-breakdown strong {
          display: block;
          color: var(--deep);
          font-size: 14px;
          margin-top: 5px;
        }

        .af-local-note {
          color: var(--muted);
          line-height: 1.7;
          font-size: 10px;
        }

        .af-ticket-bottom {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 10px;
          background: #fcfdfc;
          border-top: 1px solid #edf2ef;
          padding: 12px 20px;
        }

        .af-ticket-bottom > span {
          color: var(--muted);
          font-size: 10px;
        }

        .af-ticket-bottom a {
          display: inline-flex;
          gap: 6px;
          align-items: center;
          color: #287557;
          font-size: 11px;
          font-weight: 700;
        }

        .af-empty {
          padding: 55px 24px;
          background: #fff;
          text-align: center;
          border: 1px solid var(--border);
          border-radius: 16px;
        }

        .af-empty-icon {
          width: 66px;
          height: 66px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: #eaf4ee;
          border-radius: 50%;
          color: var(--teal);
          margin: 0 auto 20px;
        }

        .af-empty h3 {
          font-size: 21px;
          margin: 0;
          letter-spacing: -.5px;
        }

        .af-empty p {
          font-size: 13px;
          color: var(--muted);
          line-height: 1.8;
          max-width: 370px;
          margin: 12px auto 22px;
        }

        .af-empty-actions {
          display: flex;
          justify-content: center;
          flex-wrap: wrap;
          gap: 10px;
        }

        .af-outline {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          border: 1px solid #b6d3c8;
          color: var(--teal);
          border-radius: 10px;
          font-size: 12px;
          font-weight: 700;
          padding: 12px 18px;
        }

        .af-assistance {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 20px;
          background: #e4efea;
          border-radius: 17px;
          padding: 26px;
          margin-top: 28px;
        }

        .af-assistance h3 {
          margin: 0 0 8px;
          font-size: 18px;
          font-weight: 750;
          letter-spacing: -.5px;
        }

        .af-assistance p {
          margin: 0;
          color: var(--muted);
          font-size: 12px;
          line-height: 1.7;
        }

        .af-assistance .af-primary {
          flex-shrink: 0;
        }

        @media (max-width: 1000px) {
          .af-layout {
            grid-template-columns: 210px minmax(0,1fr);
            gap: 15px;
          }

          .af-sidebar {
            padding: 16px;
          }

          .af-ticket-body {
            grid-template-columns: minmax(0,1fr) 170px;
          }

          .af-fare strong {
            font-size: 24px;
          }

          .af-airport strong {
            font-size: 26px;
          }

          .af-search-grid {
            grid-template-columns: 1fr 1fr 1fr;
          }

          .af-search-grid > .af-primary {
            grid-column: 1 / -1;
          }
        }

        @media (max-width: 760px) {
          .af-hero {
            padding: 40px 20px 95px;
          }

          .af-hero h1 {
            font-size: 38px;
            letter-spacing: -1.7px;
          }

          .af-hero-stamp {
            display: none;
          }

          .af-wrap {
            padding: 0 12px 35px;
          }

          .af-search {
            padding: 16px;
            border-radius: 15px;
          }

          .af-search-top {
            display: block;
            margin-bottom: 15px;
          }

          .af-search-top h2 {
            margin-bottom: 13px;
          }

          .af-journey span {
            padding: 8px 11px;
            font-size: 11px;
          }

          .af-search-grid {
            grid-template-columns: 1fr 1fr;
            gap: 8px;
          }

          .af-search-field {
            padding: 11px;
          }

          .af-search-field input {
            font-size: 14px;
          }

          .af-date {
            grid-column: 1 / -1;
          }

          .af-trust {
            padding: 20px 4px;
            gap: 14px;
          }

          .af-trust span {
            font-size: 9px;
            gap: 5px;
          }

          .af-trust svg {
            width: 15px;
            height: 15px;
          }

          .af-result-head {
            margin: 7px 0 17px;
          }

          .af-starting strong {
            font-size: 18px;
          }

          .af-layout {
            display: block;
          }

          .af-sidebar {
            position: static;
            margin-bottom: 14px;
          }

          .af-sidebar-help {
            display: none;
          }

          .af-sidebar form {
            display: grid;
            grid-template-columns: 1fr 1fr;
            column-gap: 13px;
          }

          .af-sidebar form .af-primary,
          .af-filter-reset {
            grid-column: 1 / -1;
          }

          .af-sort {
            margin-bottom: 12px;
          }

          .af-sort a {
            padding: 13px 7px;
            text-align: center;
          }

          .af-sort a strong {
            font-size: 11px;
          }

          .af-sort a small {
            font-size: 9px;
          }

          .af-ticket-body {
            display: block;
          }

          .af-ticket-top {
            padding: 14px;
            gap: 8px;
          }

          .af-logo {
            width: 38px;
            height: 38px;
          }

          .af-logo img {
            width: 31px;
            height: 31px;
          }

          .af-airline {
            gap: 9px;
          }

          .af-airline strong {
            font-size: 12px;
          }

          .af-airline small {
            font-size: 10px;
          }

          .af-status {
            font-size: 9px;
            padding: 6px 8px;
          }

          .af-itinerary {
            padding: 21px 14px;
          }

          .af-route {
            gap: 8px;
          }

          .af-airport strong {
            font-size: 28px;
          }

          .af-airport b {
            font-size: 13px;
          }

          .af-airport span {
            font-size: 11px;
          }

          .af-duration {
            font-size: 10px;
          }

          .af-fare {
            display: grid;
            grid-template-columns: 1fr 1fr;
            align-items: center;
            column-gap: 15px;
            border-left: 0;
            border-top: 1px solid #e5eeea;
            padding: 17px 14px;
          }

          .af-fare-label,
          .af-fare strong,
          .af-fare-note {
            grid-column: 1;
          }

          .af-select {
            grid-column: 2;
            grid-row: 1 / 4;
            margin: 0;
          }

          .af-details summary,
          .af-details-content,
          .af-ticket-bottom {
            padding-left: 14px;
            padding-right: 14px;
          }

          .af-assistance {
            padding: 20px;
            align-items: flex-start;
            flex-direction: column;
          }

          .af-assistance .af-primary {
            width: 100%;
          }
        }

        @media (max-width: 380px) {
          .af-hero h1 {
            font-size: 33px;
          }

          .af-airport strong {
            font-size: 24px;
          }

          .af-sort a strong {
            font-size: 10px;
          }

          .af-sort a small {
            display: none;
          }

          .af-fare strong {
            font-size: 22px;
          }

          .af-ticket-meta {
            max-width: 100px;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .af-page * {
            transition: none !important;
          }
        }
      `}</style>

      <SiteHeader />

      <header className="af-hero">
        <div className="af-hero-inner">
          <div>
            <div className="af-eyebrow">
              AIMA CONCERNS · Flight reservations
            </div>

            <h1>
              Your next journey
              <br />
              <span>begins here.</span>
            </h1>

            <p>
              Discover your next destination, compare available
              fares and reserve your flight with confidence.
            </p>
          </div>

          <div className="af-hero-stamp">
            <strong>1999</strong>
            <span>Established</span>
          </div>
        </div>
      </header>

      <main className="af-wrap">

        <form
          method="get"
          action="/tickets"
          className="af-search"
        >
          <div className="af-search-top">
            <h2>Find your flight</h2>

            <div className="af-journeys">
              {[
                ['', 'All flights'],
                ['One Way', 'One way'],
                ['Return', 'Return'],
                ['Multi City', 'Multi city'],
              ].map(([value, label]) => (
                <label
                  key={label}
                  className="af-journey"
                >
                  <input
                    type="radio"
                    name="journey"
                    value={value}
                    defaultChecked={journey === value}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>

          <datalist id="aima-airports">
            {airports.map(airport => (
              <option
                key={airport}
                value={airport}
              />
            ))}
          </datalist>

          <div className="af-search-grid">

            <div className="af-search-field">
              <label htmlFor="af-from">Flying from</label>
              <input
                id="af-from"
                name="from"
                type="text"
                list="aima-airports"
                defaultValue={from}
                placeholder="City or airport"
                autoComplete="off"
              />
            </div>

            <div className="af-search-field">
              <label htmlFor="af-to">Flying to</label>
              <input
                id="af-to"
                name="to"
                type="text"
                list="aima-airports"
                defaultValue={to}
                placeholder="City or airport"
                autoComplete="off"
              />
            </div>

            <div className="af-search-field af-date">
              <label htmlFor="af-date">
                Departure date
              </label>
              <input
                id="af-date"
                type="date"
                name="date"
                defaultValue={date}
              />
            </div>

            <input type="hidden" name="sort" value={sort} />
            <input type="hidden" name="airline" value={airline} />
            <input type="hidden" name="min" value={min} />
            <input type="hidden" name="max" value={max} />
            <input type="hidden" name="availability" value={availability} />
            <input type="hidden" name="time" value={time} />

            <button
              type="submit"
              className="af-primary"
            >
              <Icon name="search" size={18} />
              Search flights
            </button>
          </div>

          <div className="af-search-hint">
            <span>
              Leave departure date blank to explore all upcoming flights.
            </span>

            {(from || to || date || activeFilters > 0) && (
              <Link href="/tickets" className="af-clear">
                Clear search
              </Link>
            )}
          </div>
        </form>

        <div className="af-trust">
          <span>
            <Icon name="shield" size={18} />
            Secure reservations
          </span>
          <span>
            <Icon name="wallet" size={18} />
            Wallet payments
          </span>
          <span>
            <Icon name="check" size={18} />
            Established since 1999
          </span>
          <span>
            <Icon name="message" size={18} />
            Personal travel assistance
          </span>
        </div>

        <div className="af-result-head">
          <div>
            <h2>
              {from && to
                ? `${airportName(from)} to ${airportName(to)}`
                : 'Explore available flights'}
            </h2>

            <p>
              {error
                ? 'Flight availability could not be loaded.'
                : `${tickets.length} ${tickets.length === 1 ? 'flight' : 'flights'} found · ${availableTickets.length} available to book`}
              {date && ` · ${dayLabel(date)}`}
            </p>
          </div>

          {cheapest !== null && (
            <div className="af-starting">
              <span>Fares from</span>
              <strong>PKR {money(cheapest)}</strong>
            </div>
          )}
        </div>

        <div className="af-layout">

          <details className="af-sidebar" open>
            <summary className="af-filter-title">
              <span>
                <Icon name="filter" size={19} />
                Filter flights
              </span>

              <span className="af-filter-count">
                {activeFilters > 0
                  ? `${activeFilters} active`
                  : <Icon name="chevron" size={15} />}
              </span>
            </summary>

            <form action="/tickets" method="get">

              <input type="hidden" name="from" value={from} />
              <input type="hidden" name="to" value={to} />
              <input type="hidden" name="date" value={date} />
              <input type="hidden" name="sort" value={sort} />

              <div className="af-filter-group">
                <label htmlFor="af-journey">
                  Journey type
                </label>

                <select
                  id="af-journey"
                  name="journey"
                  defaultValue={journey}
                >
                  <option value="">All journeys</option>
                  <option value="One Way">One way</option>
                  <option value="Return">Return</option>
                  <option value="Multi City">Multi city</option>
                </select>
              </div>

              <div className="af-filter-group">
                <label htmlFor="af-airline">
                  Airline
                </label>

                <select
                  id="af-airline"
                  name="airline"
                  defaultValue={airline}
                >
                  <option value="">All airlines</option>
                  {airlines.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="af-filter-group">
                <span className="af-label">
                  Adult fare (PKR)
                </span>

                <div className="af-price-range">
                  <input
                    aria-label="Minimum fare"
                    type="number"
                    name="min"
                    min="0"
                    step="1"
                    defaultValue={min}
                    placeholder="Min"
                  />

                  <input
                    aria-label="Maximum fare"
                    type="number"
                    name="max"
                    min="0"
                    step="1"
                    defaultValue={max}
                    placeholder="Max"
                  />
                </div>
              </div>

              <div className="af-filter-group">
                <label htmlFor="af-time">
                  Departure time
                </label>

                <select
                  id="af-time"
                  name="time"
                  defaultValue={time}
                >
                  <option value="">Any time</option>
                  <option value="morning">Morning · 06–12</option>
                  <option value="afternoon">Afternoon · 12–18</option>
                  <option value="evening">Evening · 18–24</option>
                  <option value="night">Night · 00–06</option>
                </select>
              </div>

              <div className="af-filter-group">
                <label htmlFor="af-availability">
                  Availability
                </label>

                <select
                  id="af-availability"
                  name="availability"
                  defaultValue={availability}
                >
                  <option value="">All flights</option>
                  <option value="available">
                    Available to book
                  </option>
                </select>
              </div>

              <button
                type="submit"
                className="af-primary"
              >
                Apply filters
              </button>

              <Link
                href={href({
                  journey: '',
                  airline: '',
                  min: '',
                  max: '',
                  availability: '',
                  time: '',
                })}
                className="af-filter-reset"
              >
                Reset filters
              </Link>
            </form>

            <div className="af-sidebar-help">
              <strong>Need help choosing?</strong>
              <p>
                Our travel team can help you find the
                right flight for your journey.
              </p>
              <a
                href={WhatsAppLink()}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Icon name="message" size={16} />
                Talk to our team
              </a>
            </div>
          </details>

          <section aria-label="Flight search results">

            <nav
              className="af-sort"
              aria-label="Sort flights"
            >
              {[
                ['recommended', 'Recommended', 'Available & value'],
                ['cheapest', 'Cheapest', 'Lowest adult fare'],
                ['fastest', 'Fastest', 'Flying duration'],
                ['earliest', 'Earliest', 'Departure date'],
              ].map(([value, label, subtitle]) => (
                <Link
                  key={value}
                  href={href({ sort: value })}
                  className={sort === value ? 'active' : ''}
                  aria-current={sort === value ? 'page' : undefined}
                >
                  <strong>{label}</strong>
                  <small>{subtitle}</small>
                </Link>
              ))}
            </nav>

            {error && (
              <div className="af-empty" role="alert">
                <div className="af-empty-icon">
                  <Icon name="search" size={29} />
                </div>

                <h3>Unable to load flights</h3>

                <p>
                  We could not retrieve flight availability at
                  the moment. Please try again or contact our team.
                </p>

                <div className="af-empty-actions">
                  <Link
                    href="/tickets"
                    className="af-primary"
                  >
                    Try again
                  </Link>

                  <a
                    href={WhatsAppLink()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="af-outline"
                  >
                    Contact us
                  </a>
                </div>
              </div>
            )}

            {!error && tickets.length === 0 && (
              <div className="af-empty">
                <div className="af-empty-icon">
                  <Icon name="search" size={29} />
                </div>

                <h3>No matching flights</h3>

                <p>
                  Try a different departure date, airport
                  or filter. Our travel team can also assist
                  with your flight requirements.
                </p>

                <div className="af-empty-actions">
                  <Link
                    href="/tickets"
                    className="af-primary"
                  >
                    Explore all flights
                  </Link>

                  <a
                    href={WhatsAppLink()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="af-outline"
                  >
                    <Icon name="message" size={17} />
                    Ask our team
                  </a>
                </div>
              </div>
            )}

            {!error && tickets.map(ticket => {
              const airlineData = airlineOf(ticket)
              const available = canBook(ticket)
              const soldOut = isSoldOut(ticket)
              const low = available && ticket.available_seats <= 5
              const legs = legsOf(ticket)

              const status = soldOut
                ? 'Sold out'
                : !available
                ? 'Booking closed'
                : low
                ? `Only ${ticket.available_seats} seats left`
                : 'Booking open'

              return (
                <article
                  className="af-ticket"
                  key={ticket.id}
                >
                  <div className="af-ticket-top">

                    <div className="af-airline">
                      <div className="af-logo">
                        {airlineData?.logo_url ? (
                          <img
                            src={airlineData.logo_url}
                            alt={airlineData.name}
                            loading="lazy"
                          />
                        ) : (
                          <Icon name="plane" size={24} />
                        )}
                      </div>

                      <div>
                        <strong>
                          {airlineData?.name || 'Airline'}
                        </strong>
                        <small>
                          {ticket.flight_number || 'Flight'}
                          {' · '}
                          {ticket.ticket_type}
                        </small>
                      </div>
                    </div>

                    <div className="af-ticket-meta">
                      <span className={
                        `af-status ${!available ? 'closed' : low ? 'low' : ''}`
                      }>
                        {status}
                      </span>
                    </div>
                  </div>

                  <div className="af-ticket-body">

                    <div className="af-itinerary">

                      {ticket.ticket_type !== 'One Way' && (
                        <span className="af-leg-label">
                          {ticket.ticket_type === 'Return'
                            ? 'Outbound flight'
                            : 'Flight 1'}
                          {' · '}
                          {legs.length} flight legs
                        </span>
                      )}

                      <FlightRoute leg={ticket} />

                      <div className="af-baggage">
                        {ticket.baggage_allowance && (
                          <span>
                            <Icon name="bag" size={15} />
                            {ticket.baggage_allowance}
                          </span>
                        )}

                        <span>
                          <Icon name="clock" size={15} />
                          Local airport times
                        </span>
                      </div>

                    </div>

                    <div className="af-fare">
                      <span className="af-fare-label">
                        Fare per adult
                      </span>

                      <strong>
                        <small>PKR</small>
                        {money(ticket.price)}
                      </strong>

                      <span className="af-fare-note">
                        {ticket.ticket_type === 'Return'
                          ? 'Complete return journey'
                          : ticket.ticket_type === 'Multi City'
                          ? 'Complete multi-city journey'
                          : 'One-way journey'}
                      </span>

                      {available ? (
                        <Link
                          href={`/tickets/${ticket.id}`}
                          className="af-select"
                        >
                          Select flight
                          <Icon name="arrow" size={16} />
                        </Link>
                      ) : (
                        <span
                          className="af-select disabled"
                          aria-disabled="true"
                        >
                          {soldOut ? 'Sold out' : 'Booking closed'}
                        </span>
                      )}

                    </div>
                  </div>

                  <details className="af-details">
                    <summary>
                      <span>
                        Flight details
                        <Icon name="chevron" size={16} />
                      </span>

                      <span>
                        {legs.length === 1
                          ? 'Full itinerary & fares'
                          : `View all ${legs.length} flight legs`}
                      </span>
                    </summary>

                    <div className="af-details-content">

                      {legs.map((leg, index) => (
                        <div
                          className="af-detail-leg"
                          key={`${index}-${leg.departure_datetime}`}
                        >
                          <span className="af-leg-label">
                            {ticket.ticket_type === 'Return'
                              ? index === 0
                                ? 'Outbound flight'
                                : 'Return flight'
                              : `Flight ${index + 1}`}
                            {leg.flight_number
                              ? ` · ${leg.flight_number}`
                              : ''}
                          </span>

                          <FlightRoute leg={leg} />
                        </div>
                      ))}

                      <div className="af-fare-breakdown">
                        <div>
                          <span>Adult fare</span>
                          <strong>PKR {money(ticket.price)}</strong>
                        </div>

                        <div>
                          <span>Child fare</span>
                          <strong>
                            {ticket.child_price != null
                              ? `PKR ${money(ticket.child_price)}`
                              : 'Contact us'}
                          </strong>
                        </div>

                        <div>
                          <span>Infant fare</span>
                          <strong>
                            {ticket.infant_price != null
                              ? `PKR ${money(ticket.infant_price)}`
                              : 'Contact us'}
                          </strong>
                        </div>
                      </div>

                      <p className="af-local-note">
                        All departure and arrival times are local
                        to their respective airports. Fares and
                        availability are subject to the booking
                        conditions shown on the flight details page.
                      </p>
                    </div>
                  </details>

                  <div className="af-ticket-bottom">
                    <span>
                      {available
                        ? 'Reserve through your AIMA account'
                        : 'Contact our office for flight assistance'}
                    </span>

                    <a
                      href={WhatsAppLink(ticket)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Icon name="message" size={16} />
                      WhatsApp assistance
                    </a>
                  </div>
                </article>
              )
            })}

            <div className="af-assistance">
              <div>
                <h3>Your journey. Our expertise.</h3>
                <p>
                  Need help with routes, fares or travel dates?
                  Connect with our travel team.
                </p>
              </div>

              <a
                href={WhatsAppLink()}
                target="_blank"
                rel="noopener noreferrer"
                className="af-primary"
              >
                <Icon name="message" size={18} />
                Speak to an expert
              </a>
            </div>
          </section>
        </div>
      </main>
    </div>
  )
}
