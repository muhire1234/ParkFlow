import { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { useLot } from '@/context/LotContext.jsx';
import { downloadCsv } from '@/utils/csv.js';
import { formatDate, formatDateTime, formatDuration, formatMoney } from '@/utils/format.js';
import PageHeader from '@/components/common/PageHeader.jsx';
import Button from '@/components/ui/Button.jsx';
import Card, { CardTitle } from '@/components/ui/Card.jsx';
import DataTable from '@/components/tables/DataTable.jsx';
import StatusBadge from '@/components/common/StatusBadge.jsx';
import Money from '@/components/common/Money.jsx';
import { Field, Input, Select } from '@/components/forms/Field.jsx';
import { EmptyState, NoResults } from '@/components/feedback/States.jsx';
import { KpiCard } from '@/features/dashboard/components/parts.jsx';

/*
  Frontend mock data for the reports interface.
  Real database queries and revenue calculations are not required.
*/
const LOT_CAPACITY = {
  l1: { name: 'Downtown Lot A', total: 36, occupied: 13, available: 21 },
  l2: { name: 'Airport Road Lot', total: 14, occupied: 3, available: 10 },
};

const REPORT_ROWS = [
  { id: 'r1',  date: '2026-12-15', ticket: 'PKG-20261215-000147', plate: 'RAD 123 A', vehicleType: 'Car',        lotId: 'l1', lot: 'Downtown Lot A',   slot: 'A-001', entryTime: '2026-12-15T08:12:00Z', exitTime: null,                    durationMinutes: null, amount: null, status: 'ACTIVE',          attendant: 'Jean Bosco Niyonzima' },
  { id: 'r2',  date: '2026-12-15', ticket: 'PKG-20261215-000148', plate: 'RAE 482 K', vehicleType: 'Car',        lotId: 'l1', lot: 'Downtown Lot A',   slot: 'A-012', entryTime: '2026-12-15T06:30:00Z', exitTime: '2026-12-15T10:36:00Z',   durationMinutes: 246,  amount: 1700, status: 'EXIT_PENDING',    attendant: 'Jean Bosco Niyonzima' },
  { id: 'r3',  date: '2026-12-15', ticket: 'PKG-20261215-000149', plate: 'RAC 901 M', vehicleType: 'Car',        lotId: 'l1', lot: 'Downtown Lot A',   slot: 'A-013', entryTime: '2026-12-15T07:50:00Z', exitTime: '2026-12-15T09:58:00Z',   durationMinutes: 128,  amount: 1100, status: 'PAYMENT_FAILED',  attendant: 'Patrick Nsengimana' },
  { id: 'r4',  date: '2026-12-15', ticket: 'PKG-20261215-000150', plate: 'RBF 334 C', vehicleType: 'Motorcycle', lotId: 'l1', lot: 'Downtown Lot A',   slot: 'B-001', entryTime: '2026-12-15T09:05:00Z', exitTime: null,                    durationMinutes: null, amount: null, status: 'ACTIVE',          attendant: 'Patrick Nsengimana' },
  { id: 'r5',  date: '2026-12-14', ticket: 'PKG-20261214-000141', plate: 'RAD 778 Q', vehicleType: 'Car',        lotId: 'l1', lot: 'Downtown Lot A',   slot: 'A-004', entryTime: '2026-12-14T08:10:00Z', exitTime: '2026-12-14T11:40:00Z',   durationMinutes: 210,  amount: 1400, status: 'COMPLETED',       attendant: 'Jean Bosco Niyonzima' },
  { id: 'r6',  date: '2026-12-14', ticket: 'PKG-20261214-000142', plate: 'RAH 220 B', vehicleType: 'Truck',      lotId: 'l1', lot: 'Downtown Lot A',   slot: 'C-001', entryTime: '2026-12-14T07:20:00Z', exitTime: '2026-12-14T09:30:00Z',   durationMinutes: 130,  amount: 2200, status: 'COMPLETED',       attendant: 'Patrick Nsengimana' },
  { id: 'r7',  date: '2026-12-14', ticket: 'PKG-20261214-000143', plate: 'RCA 509 D', vehicleType: 'Car',        lotId: 'l2', lot: 'Airport Road Lot', slot: 'D-001', entryTime: '2026-12-14T10:00:00Z', exitTime: '2026-12-14T10:50:00Z',   durationMinutes: 50,   amount: 600,  status: 'COMPLETED',       attendant: 'Jean Bosco Niyonzima' },
  { id: 'r8',  date: '2026-12-13', ticket: 'PKG-20261213-000136', plate: 'RAB 610 T', vehicleType: 'Car',        lotId: 'l1', lot: 'Downtown Lot A',   slot: 'A-009', entryTime: '2026-12-13T09:15:00Z', exitTime: '2026-12-13T10:00:00Z',   durationMinutes: 45,   amount: 500,  status: 'COMPLETED',       attendant: 'Jean Bosco Niyonzima' },
  { id: 'r9',  date: '2026-12-13', ticket: 'PKG-20261213-000137', plate: 'RAC 333 P', vehicleType: 'Motorcycle', lotId: 'l1', lot: 'Downtown Lot A',   slot: 'B-002', entryTime: '2026-12-13T11:30:00Z', exitTime: '2026-12-13T15:00:00Z',   durationMinutes: 210,  amount: 500,  status: 'COMPLETED',       attendant: 'Patrick Nsengimana' },
  { id: 'r10', date: '2026-12-13', ticket: 'PKG-20261213-000138', plate: 'RAE 118 N', vehicleType: 'Car',        lotId: 'l2', lot: 'Airport Road Lot', slot: 'D-002', entryTime: '2026-12-13T13:40:00Z', exitTime: '2026-12-13T16:50:00Z',   durationMinutes: 190,  amount: 1400, status: 'COMPLETED',       attendant: 'Jean Bosco Niyonzima' },
  { id: 'r11', date: '2026-12-12', ticket: 'PKG-20261212-000129', plate: 'RAD 455 J', vehicleType: 'Car',        lotId: 'l1', lot: 'Downtown Lot A',   slot: 'A-010', entryTime: '2026-12-12T08:45:00Z', exitTime: '2026-12-12T10:00:00Z',   durationMinutes: 75,   amount: 800,  status: 'COMPLETED',       attendant: 'Patrick Nsengimana' },
  { id: 'r12', date: '2026-12-12', ticket: 'PKG-20261212-000130', plate: 'RAF 902 L', vehicleType: 'Car',        lotId: 'l2', lot: 'Airport Road Lot', slot: 'D-004', entryTime: '2026-12-12T12:05:00Z', exitTime: null,                    durationMinutes: null, amount: null, status: 'ACTIVE',          attendant: 'Jean Bosco Niyonzima' },
  { id: 'r13', date: '2026-12-11', ticket: 'PKG-20261211-000121', plate: 'RAG 271 H', vehicleType: 'Truck',      lotId: 'l2', lot: 'Airport Road Lot', slot: 'D-006', entryTime: '2026-12-11T06:50:00Z', exitTime: '2026-12-11T12:10:00Z',   durationMinutes: 320,  amount: 4000, status: 'COMPLETED',       attendant: 'Patrick Nsengimana' },
  { id: 'r14', date: '2026-12-10', ticket: 'PKG-20261210-000115', plate: 'RAK 014 S', vehicleType: 'Motorcycle', lotId: 'l1', lot: 'Downtown Lot A',   slot: 'B-004', entryTime: '2026-12-10T14:00:00Z', exitTime: '2026-12-10T15:10:00Z',   durationMinutes: 70,   amount: 200,  status: 'COMPLETED',       attendant: 'Jean Bosco Niyonzima' },
];

const inRange = (date, from, to) => (!from || date >= from) && (!to || date <= to);

function buildSummary(rows, lotId) {
  const totalSessions = rows.length;
  const activeSessions = rows.filter((r) => r.status === 'ACTIVE').length;

  const lots = lotId === 'all'
    ? Object.values(LOT_CAPACITY)
    : LOT_CAPACITY[lotId]
      ? [LOT_CAPACITY[lotId]]
      : Object.values(LOT_CAPACITY);

  const availableSpaces = lots.reduce((sum, l) => sum + l.available, 0);
  const occupiedSpaces = lots.reduce((sum, l) => sum + l.occupied, 0);
  const totalSpaces = lots.reduce((sum, l) => sum + l.total, 0);
  const occupancyPercentage = totalSpaces ? Math.round((occupiedSpaces / totalSpaces) * 100) : 0;

  return { totalSessions, activeSessions, availableSpaces, occupiedSpaces, occupancyPercentage };
}

export default function ReportsPage() {
  const { lots } = useLot();
  const [lotFilter, setLotFilter] = useState('all');
  const [from, setFrom] = useState('2026-12-09');
  const [to, setTo] = useState('2026-12-15');
  const [search, setSearch] = useState('');

  const lotOptions = useMemo(() => {
    const base = lots.length ? lots.map((l) => ({ id: l.id, name: l.name })) : Object.entries(LOT_CAPACITY).map(([id, v]) => ({ id, name: v.name }));
    return [{ id: 'all', name: 'All parking lots' }, ...base];
  }, [lots]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return REPORT_ROWS.filter((row) => {
      if (lotFilter !== 'all' && row.lotId !== lotFilter) return false;
      if (!inRange(row.date, from, to)) return false;
      if (!q) return true;
      const hay = [row.ticket, row.plate, row.lot, row.slot, row.vehicleType, row.status, row.attendant, row.date].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }, [lotFilter, from, to, search]);

  const summary = useMemo(() => buildSummary(filteredRows, lotFilter), [filteredRows, lotFilter]);
  const selectedLotName = lotOptions.find((l) => l.id === lotFilter)?.name ?? 'All parking lots';

  const exportReportCsv = () => {
    downloadCsv(
      `parking-report_${from || 'start'}_${to || 'end'}.csv`,
      [
        { label: 'Date', value: (r) => r.date },
        { label: 'Ticket', value: (r) => r.ticket },
        { label: 'Plate number', value: (r) => r.plate },
        { label: 'Vehicle type', value: (r) => r.vehicleType },
        { label: 'Parking lot', value: (r) => r.lot },
        { label: 'Slot', value: (r) => r.slot },
        { label: 'Entry time', value: (r) => formatDateTime(r.entryTime) },
        { label: 'Exit time', value: (r) => (r.exitTime ? formatDateTime(r.exitTime) : '') },
        { label: 'Duration (minutes)', value: (r) => r.durationMinutes ?? '' },
        { label: 'Amount (RWF)', value: (r) => r.amount ?? '' },
        { label: 'Status', value: (r) => r.status },
        { label: 'Attendant', value: (r) => r.attendant },
      ],
      filteredRows,
      [
        `Report: Parking sessions report`,
        `Parking lot: ${selectedLotName}`,
        `Period: ${from || 'Any'} to ${to || 'Any'}`,
        `Generated from: Frontend mock data`,
      ],
    );
  };

  return (
    <>
      <PageHeader
        title="Reports"
        description={`Parking activity report for ${selectedLotName}.`}
        actions={<Button variant="secondary" icon={Download} onClick={exportReportCsv}>Export CSV</Button>}
      />

      <Card className="mb-4">
        <CardTitle>Filters</CardTitle>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="From">
            {(p) => <Input {...p} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}
          </Field>
          <Field label="To">
            {(p) => <Input {...p} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}
          </Field>
          <Field label="Parking lot">
            {(p) => (
              <Select {...p} value={lotFilter} onChange={(e) => setLotFilter(e.target.value)}>
                {lotOptions.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Search">
            {(p) => (
              <div className="relative">
                <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <Input {...p} type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Ticket, plate, attendant..." className="pl-9" />
              </div>
            )}
          </Field>
        </div>
      </Card>

      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-5">
        <KpiCard label="Total sessions" value={summary.totalSessions} hint="Sessions in selected period" />
        <KpiCard label="Active sessions" value={summary.activeSessions} hint="Currently parked" tone={summary.activeSessions > 0 ? 'warning' : undefined} />
        <KpiCard label="Available spaces" value={summary.availableSpaces} hint={selectedLotName} />
        <KpiCard label="Occupied spaces" value={summary.occupiedSpaces} hint={selectedLotName} />
        <KpiCard label="Occupancy" value={`${summary.occupancyPercentage}%`} hint="Occupied / total spaces" />
      </div>

      <Card>
        <CardTitle action={<span className="text-sm text-muted">{filteredRows.length} record{filteredRows.length === 1 ? '' : 's'}</span>}>Session report</CardTitle>
        {REPORT_ROWS.length === 0 ? (
          <EmptyState title="No report records available">Report data will appear here when parking sessions are recorded.</EmptyState>
        ) : filteredRows.length === 0 ? (
          <NoResults action={<Button variant="ghost" onClick={() => { setSearch(''); setLotFilter('all'); setFrom('2026-12-09'); setTo('2026-12-15'); }}>Clear filters</Button>}>
            No records match the selected date range, parking lot, or search.
          </NoResults>
        ) : (
          <DataTable
            caption="Parking session report"
            rows={filteredRows}
            rowKey={(r) => r.id}
            columns={[
              { key: 'date', header: 'Date', primary: true, cell: (r) => formatDate(r.date) },
              { key: 'ticket', header: 'Ticket', cell: (r) => <span className="font-mono text-xs">{r.ticket}</span> },
              { key: 'plate', header: 'Plate', cell: (r) => <span className="font-semibold">{r.plate}</span> },
              { key: 'vehicle', header: 'Vehicle', cell: (r) => r.vehicleType, hideOnMobile: true },
              { key: 'lot', header: 'Parking lot', cell: (r) => r.lot, hideOnMobile: true },
              { key: 'slot', header: 'Slot', cell: (r) => r.slot },
              { key: 'entry', header: 'Entry', cell: (r) => formatDateTime(r.entryTime), hideOnMobile: true },
              { key: 'exit', header: 'Exit', cell: (r) => (r.exitTime ? formatDateTime(r.exitTime) : <span className="text-muted">-</span>), hideOnMobile: true },
              { key: 'duration', header: 'Duration', cell: (r) => (r.durationMinutes == null ? <span className="text-muted">-</span> : formatDuration(r.durationMinutes)), hideOnMobile: true },
              { key: 'amount', header: 'Amount', className: 'text-right', cell: (r) => (r.amount == null ? <span className="text-muted">-</span> : <Money amount={r.amount} />) },
              { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
              { key: 'attendant', header: 'Attendant', cell: (r) => r.attendant, hideOnMobile: true },
            ]}
          />
        )}
      </Card>

      <p className="mt-3 text-xs text-muted">
        Showing {filteredRows.length} of {REPORT_ROWS.length} records. This report uses frontend mock data for demonstration.
      </p>
    </>
  );
}
