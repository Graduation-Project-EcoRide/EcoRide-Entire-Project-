import { BarChart } from '@mantine/charts';
import { Alert, Button, Group, Paper, SimpleGrid, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode, type SyntheticEvent } from 'react';
import { ErrorState, LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { formatDate, formatMoney, jordanDay, jordanDayStart } from '../../lib/format';
import { useAuth } from '../auth/AuthContext';
import { fetchActiveUsers, fetchCarbon, fetchCompletedRides, fetchRevenue, reportKeys } from './api';
import { downloadCsv, toCsv, type Cell } from './csv';
import { isDay, lastMonth, monthsOf, thisMonth, thisYear, type DateRange } from './ranges';

const MAX_MONTHS = 24;

/** A report's frame: its title, what it means, the CSV button and a place for the 4 states (loading, error, no data, data). */
function Section({ title, what, csv, children }: { title: string; what: string; csv: (() => { filename: string; header: string[]; rows: Cell[][] }) | null; children: ReactNode }) {
  return (
    <Paper withBorder p="md" component="section" aria-label={title}>
      <Group justify="space-between" align="flex-start" mb="xs">
        <Stack gap={2}>
          <Title order={2} size="h4">
            {title}
          </Title>
          <Text size="sm" c="dimmed">
            {what}
          </Text>
        </Stack>
        {csv ? (
          <Button
            variant="default"
            size="xs"
            aria-label={t.reportsPage.csvLabel(title)}
            onClick={() => {
              const { filename, header, rows } = csv();
              downloadCsv(filename, toCsv(header, rows));
            }}
          >
            {t.reportsPage.csv}
          </Button>
        ) : null}
      </Group>
      {children}
    </Paper>
  );
}

const Chart = ({ label, children }: { label: string; children: ReactNode }) => (
  <div role="img" aria-label={label}>
    {children}
  </div>
);

function Facts({ items }: { items: [string, string][] }) {
  return (
    <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }} mb="sm">
      {items.map(([label, value]) => (
        <Paper key={label} withBorder p="sm">
          <Text size="xs" c="dimmed">
            {label}
          </Text>
          <Text fw={700} size="lg">
            {value}
          </Text>
        </Paper>
      ))}
    </SimpleGrid>
  );
}

function RevenueReport({ range }: { range: DateRange }) {
  const x = t.reportsPage.revenue;
  const total = useQuery({ queryKey: reportKeys.revenue(range), queryFn: () => fetchRevenue(range) });
  const months = monthsOf(range);
  const byMonth = months.length <= MAX_MONTHS;
  const monthly = useQueries({ queries: (byMonth ? months : []).map((m) => ({ queryKey: reportKeys.revenue(m), queryFn: () => fetchRevenue(m) })) });
  const data = total.data;
  const rows = monthly.map((q, i) => ({ month: months[i]?.label ?? '', data: q.data, failed: q.isError, loading: q.isPending }));
  const loadedRows = rows.filter((r) => r.data);

  return (
    <Section
      title={x.title}
      what={x.what}
      csv={
        data && !data.noData
          ? () => ({
              filename: `revenue-${range.from}-to-${range.to}.csv`,
              header: [x.month, x.revenue, x.gross, x.reversed, x.ridesCharged, x.reversals],
              rows: [
                ...loadedRows.map((r): Cell[] => [r.month, r.data?.revenue ?? '', r.data?.gross ?? '', r.data?.reversed ?? '', r.data?.ridesCharged ?? 0, r.data?.reversals ?? 0]),
                [`${range.from} to ${range.to}`, data.revenue, data.gross, data.reversed, data.ridesCharged, data.reversals],
              ],
            })
          : null
      }
    >
      {total.isPending ? <LoadingState /> : null}
      {total.isError ? <ErrorState error={total.error} onRetry={() => void total.refetch()} /> : null}
      {data ? (
        data.noData ? (
          <Text>{t.reportsPage.noData}</Text>
        ) : (
          <>
            <Facts
              items={[
                [x.revenue, formatMoney(data.revenue)],
                [x.gross, formatMoney(data.gross)],
                [x.reversed, formatMoney(data.reversed)],
                [x.ridesCharged, String(data.ridesCharged)],
              ]}
            />
            {!byMonth ? <Alert color="gray">{x.tooLong}</Alert> : null}
            {byMonth && rows.some((r) => r.failed) ? <Alert color="red">{x.monthFailed}</Alert> : null}
            {byMonth && loadedRows.length > 0 ? (
              <>
                <Chart label={t.reportsPage.chartLabel(x.title)}>
                  {/* the chart draws numbers; the table beside it shows the amounts exactly as the server sent them */}
                  <BarChart h={220} data={loadedRows.map((r) => ({ month: r.month, [x.revenue]: Number(r.data?.revenue ?? 0) }))} dataKey="month" series={[{ name: x.revenue, color: 'teal.6' }]} />
                </Chart>
                <Table aria-label={x.byMonth} mt="sm">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th scope="col">{x.month}</Table.Th>
                      <Table.Th scope="col">{x.revenue}</Table.Th>
                      <Table.Th scope="col">{x.gross}</Table.Th>
                      <Table.Th scope="col">{x.reversed}</Table.Th>
                      <Table.Th scope="col">{x.ridesCharged}</Table.Th>
                      <Table.Th scope="col">{x.reversals}</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {loadedRows.map((r) => (
                      <Table.Tr key={r.month}>
                        <Table.Td>{r.month}</Table.Td>
                        <Table.Td>{formatMoney(r.data?.revenue)}</Table.Td>
                        <Table.Td>{formatMoney(r.data?.gross)}</Table.Td>
                        <Table.Td>{formatMoney(r.data?.reversed)}</Table.Td>
                        <Table.Td>{r.data?.ridesCharged}</Table.Td>
                        <Table.Td>{r.data?.reversals}</Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </>
            ) : null}
          </>
        )
      ) : null}
    </Section>
  );
}

function ActiveUsersReport({ range }: { range: DateRange }) {
  const x = t.reportsPage.activeUsers;
  const q = useQuery({ queryKey: reportKeys.activeUsers(range), queryFn: () => fetchActiveUsers(range) });
  const data = q.data;
  return (
    <Section
      title={x.title}
      what={x.what(range.from, range.to)}
      csv={data && !data.noData ? () => ({ filename: `active-users-${range.from}-to-${range.to}.csv`, header: [x.count, x.window, x.windowEnd], rows: [[data.activeUsers, jordanDay(new Date(data.windowStart)), data.to]] }) : null}
    >
      {q.isPending ? <LoadingState /> : null}
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      {data ? (
        data.noData ? (
          <Text>{t.reportsPage.noData}</Text>
        ) : (
          <Facts items={[[x.count, String(data.activeUsers)], [x.window, formatDate(data.windowStart)], [x.windowEnd, formatDate(jordanDayStart(data.to))]]} />
        )
      ) : null}
    </Section>
  );
}

function CompletedRidesReport({ range }: { range: DateRange }) {
  const x = t.reportsPage.completedRides;
  const q = useQuery({ queryKey: reportKeys.completedRides(range), queryFn: () => fetchCompletedRides(range) });
  const data = q.data;
  const electric = data?.byVehicleType.electric ?? 0;
  const hybrid = data?.byVehicleType.hybrid ?? 0;
  return (
    <Section
      title={x.title}
      what={x.what}
      csv={data && !data.noData ? () => ({ filename: `completed-rides-${range.from}-to-${range.to}.csv`, header: [x.type, x.count], rows: [[x.electric, electric], [x.hybrid, hybrid], [x.total, data.total]] }) : null}
    >
      {q.isPending ? <LoadingState /> : null}
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      {data ? (
        data.noData ? (
          <Text>{t.reportsPage.noData}</Text>
        ) : (
          <>
            <Facts items={[[x.total, String(data.total)], [x.electric, String(electric)], [x.hybrid, String(hybrid)]]} />
            <Chart label={t.reportsPage.chartLabel(x.title)}>
              <BarChart h={180} data={[{ type: x.electric, [x.count]: electric }, { type: x.hybrid, [x.count]: hybrid }]} dataKey="type" series={[{ name: x.count, color: 'teal.6' }]} />
            </Chart>
            <Table aria-label={x.title} mt="sm">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th scope="col">{x.type}</Table.Th>
                  <Table.Th scope="col">{x.count}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                <Table.Tr><Table.Td>{x.electric}</Table.Td><Table.Td>{electric}</Table.Td></Table.Tr>
                <Table.Tr><Table.Td>{x.hybrid}</Table.Td><Table.Td>{hybrid}</Table.Td></Table.Tr>
                <Table.Tr><Table.Th scope="row">{x.total}</Table.Th><Table.Td>{data.total}</Table.Td></Table.Tr>
              </Table.Tbody>
            </Table>
          </>
        )
      ) : null}
    </Section>
  );
}

const num = (v: number | undefined): string => (v === undefined ? '—' : String(v));

function CarbonReport({ range }: { range: DateRange }) {
  const x = t.reportsPage.carbon;
  const q = useQuery({ queryKey: reportKeys.carbon(range), queryFn: () => fetchCarbon(range) });
  const data = q.data;
  const totals = data?.totals;
  return (
    <Section
      title={x.title}
      what={x.what}
      csv={
        data && !data.noData
          ? () => ({
              filename: `carbon-${range.from}-to-${range.to}.csv`,
              header: [x.ride, x.vehicle, x.actualKm, x.passengerKm, x.personKm, x.baselineKg, x.actualKg, x.avoidedKg],
              rows: data.rides.map((r): Cell[] => [r.rideId ?? '', r.vehicleType ?? '', r.actualKm ?? '', r.passengerKm ?? '', r.personKm ?? '', r.baselineKg ?? '', r.actualKg ?? '', r.avoidedKg ?? '']),
            })
          : null
      }
    >
      {q.isPending ? <LoadingState /> : null}
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      {data && totals ? (
        data.noData ? (
          <Text>{t.reportsPage.noData}</Text>
        ) : (
          <>
            <Text size="sm" mb="xs">
              {x.factors(data.factors.ef_petrol ?? '—', data.factors.ef_hybrid ?? '—', data.factors.ef_electric ?? '—')}
            </Text>
            <Facts items={[[x.avoidedKg, num(totals.avoidedKg)], [x.percentBelowPetrol, totals.percentBelowPetrol === undefined ? '—' : totals.percentBelowPetrol.toFixed(1)], [x.rides, num(totals.rides)], [x.personKm, num(totals.personKm)]]} />
            <Chart label={t.reportsPage.chartLabel(x.title)}>
              <BarChart h={180} data={[{ name: x.chartTitle, [x.baselineKg]: totals.baselineKg ?? 0, [x.actualKg]: totals.actualKg ?? 0 }]} dataKey="name" withLegend series={[{ name: x.baselineKg, color: 'gray.6' }, { name: x.actualKg, color: 'teal.6' }]} />
            </Chart>
            <Table aria-label={x.totals} mt="sm">
              <Table.Tbody>
                {([[x.actualKm, totals.actualKm], [x.passengerKm, totals.passengerKm], [x.personKm, totals.personKm], [x.baselineKg, totals.baselineKg], [x.actualKg, totals.actualKg], [x.avoidedKg, totals.avoidedKg]] as const).map(([k, v]) => (
                  <Table.Tr key={k}>
                    <Table.Th scope="row">{k}</Table.Th>
                    <Table.Td>{num(v)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            <Title order={3} size="h5" mt="md" mb="xs">
              {x.perRide}
            </Title>
            {data.rides.length < (totals.rides ?? 0) ? (
              <Text size="sm" c="dimmed" mb="xs">
                {x.firstOnly(data.rides.length, totals.rides ?? 0)}
              </Text>
            ) : null}
            <Table.ScrollContainer minWidth={520}>
              <Table aria-label={x.perRide} striped>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th scope="col">{x.ride}</Table.Th>
                    <Table.Th scope="col">{x.vehicle}</Table.Th>
                    <Table.Th scope="col">{x.personKm}</Table.Th>
                    <Table.Th scope="col">{x.baselineKg}</Table.Th>
                    <Table.Th scope="col">{x.actualKg}</Table.Th>
                    <Table.Th scope="col">{x.avoidedKg}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {data.rides.map((r) => (
                    <Table.Tr key={r.rideId}>
                      <Table.Td>{r.rideId}</Table.Td>
                      <Table.Td>{r.vehicleType}</Table.Td>
                      <Table.Td>{num(r.personKm)}</Table.Td>
                      <Table.Td>{num(r.baselineKg)}</Table.Td>
                      <Table.Td>{num(r.actualKg)}</Table.Td>
                      <Table.Td>{num(r.avoidedKg)}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </>
        )
      ) : null}
    </Section>
  );
}

/** The reports (roadmap A8): a Jordan date range, quick choices, and the reports this role may read. */
export function ReportsPage() {
  const x = t.reportsPage;
  const auth = useAuth();
  const role = auth.state.status === 'signedIn' ? auth.state.admin.role : null;
  const [today] = useState(() => jordanDay(new Date()));
  const [range, setRange] = useState<DateRange>(() => thisMonth(today));
  const [draft, setDraft] = useState<DateRange>(range);
  const [error, setError] = useState<string | null>(null);

  const choose = (next: DateRange) => {
    setDraft(next);
    setRange(next);
    setError(null);
  };
  const apply = (event: SyntheticEvent) => {
    event.preventDefault();
    if (!isDay(draft.from) || !isDay(draft.to)) setError(x.invalidDate);
    else if (draft.from > draft.to) setError(x.invalidRange);
    else {
      setError(null);
      setRange(draft);
    }
  };

  return (
    <Stack gap="lg">
      <Title order={1}>{x.title}</Title>
      <Text c="dimmed">{x.intro}</Text>
      <form onSubmit={apply} noValidate aria-label={x.title}>
        <Group align="flex-end">
          <TextInput label={x.from} type="date" value={draft.from} onChange={(e) => { setDraft({ ...draft, from: e.currentTarget.value }); }} />
          <TextInput label={x.to} type="date" value={draft.to} onChange={(e) => { setDraft({ ...draft, to: e.currentTarget.value }); }} />
          <Button type="submit">{x.show}</Button>
        </Group>
        {error ? (
          <Text c="red" size="sm" role="alert" mt="xs">
            {error}
          </Text>
        ) : null}
      </form>
      <Group role="group" aria-label={x.quick}>
        <Button variant="light" size="xs" onClick={() => { choose(thisMonth(today)); }}>{x.thisMonth}</Button>
        <Button variant="light" size="xs" onClick={() => { choose(lastMonth(today)); }}>{x.lastMonth}</Button>
        <Button variant="light" size="xs" onClick={() => { choose(thisYear(today)); }}>{x.thisYear}</Button>
      </Group>
      <Text size="sm" role="status">
        {range.from} to {range.to}
      </Text>
      {role === 'finance' || role === 'super_admin' ? <RevenueReport range={range} /> : null}
      <ActiveUsersReport range={range} />
      <CompletedRidesReport range={range} />
      <CarbonReport range={range} />
    </Stack>
  );
}
