import { Table, Text } from '@mantine/core';
import { t } from '../i18n/en';
import { formatDateTime, formatMoney } from '../lib/format';

/** A ledger row; some endpoints describe the fields as optional, so every one may be missing. */
interface Row {
  id?: number;
  type?: string;
  amount?: string;
  status?: string;
  createdAt?: string;
}

const label = (words: Readonly<Record<string, string>>, value: string | undefined): string => (value === undefined ? '—' : (words[value] ?? value));

/** Ledger rows (wallet transactions) as the server sent them: the amount as a signed string, the type and status in words. */
export function LedgerTable({ label: tableLabel, rows, empty }: { label: string; rows: readonly Row[]; empty: string }) {
  const x = t.ledger;
  if (rows.length === 0) return <Text c="dimmed">{empty}</Text>;
  return (
    <Table.ScrollContainer minWidth={500}>
      <Table aria-label={tableLabel}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th scope="col">{x.columns.id}</Table.Th>
            <Table.Th scope="col">{x.columns.type}</Table.Th>
            <Table.Th scope="col">{x.columns.amount}</Table.Th>
            <Table.Th scope="col">{x.columns.status}</Table.Th>
            <Table.Th scope="col">{x.columns.when}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((row) => (
            <Table.Tr key={row.id ?? `${row.type ?? ""}-${row.createdAt ?? ""}`}>
              <Table.Td>{row.id}</Table.Td>
              <Table.Td>{label(x.types, row.type)}</Table.Td>
              <Table.Td>{formatMoney(row.amount)}</Table.Td>
              <Table.Td>{label(x.statuses, row.status)}</Table.Td>
              <Table.Td>{formatDateTime(row.createdAt)}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
