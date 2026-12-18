import { Alert, Badge, Button, Group, NativeSelect, Paper, SimpleGrid, Stack, Table, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../../api/errors';
import { queryKeys } from '../../api/queryKeys';
import type { components } from '../../api/generated/schema';
import { AppModal } from '../../components/AppModal';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { FileViewer } from '../../components/FileViewer';
import { ErrorState, LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { formatDate, formatDateTime } from '../../lib/format';
import { approveItem, fetchItem, rejectItem, REJECT_REASONS, verificationKeys, type RejectReason } from './api';

type Vehicle = components['schemas']['Vehicle'];
type DocumentType = keyof typeof t.verification.docTypes;

const isReason = (value: string): value is RejectReason => (REJECT_REASONS as readonly string[]).includes(value);

function VehicleCard({ title, vehicle }: { title: string; vehicle: Vehicle | null }) {
  const f = t.verification.vehicleFields;
  return (
    <Paper withBorder p="md" component="section" aria-label={title}>
      <Title order={3} size="h4" mb="xs">
        {title}
      </Title>
      {vehicle === null ? (
        <Text c="dimmed">{t.verification.noVehicle}</Text>
      ) : (
        <Table withRowBorders={false} aria-label={title}>
          <Table.Tbody>
            {(
              [
                [f.plateNumber, vehicle.plateNumber],
                [f.model, vehicle.model],
                [f.color, vehicle.color],
                [f.type, t.verification.vehicleTypes[vehicle.type]],
                [f.seatCapacity, String(vehicle.seatCapacity)],
              ] as const
            ).map(([label, value]) => (
              <Table.Tr key={label}>
                <Table.Th scope="row" w={160}>
                  {label}
                </Table.Th>
                <Table.Td>{value}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
    </Paper>
  );
}

/** One item of the Verification queue (roadmap A4, steps 2 and 3): the details, the documents and the decision. */
export function VerificationItemPage() {
  const params = useParams();
  const driverId = Number(params['driverId']);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [viewing, setViewing] = useState<{ path: string; name: string } | null>(null);
  const [approving, setApproving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState<RejectReason | ''>('');

  const item = useQuery({ queryKey: verificationKeys.item(driverId), queryFn: () => fetchItem(driverId), enabled: Number.isInteger(driverId) && driverId > 0, retry: false });

  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.verification });
    await queryClient.invalidateQueries({ queryKey: queryKeys.counts });
    void navigate('/verification');
  };
  const approve = useMutation({ mutationFn: (note: string) => approveItem(driverId, note) });
  const reject = useMutation({ mutationFn: ({ code, note }: { code: RejectReason; note: string }) => rejectItem(driverId, code, note) });

  const back = (
    <Button component={Link} to="/verification" variant="subtle" size="xs" w="fit-content">
      {t.verification.back}
    </Button>
  );

  if (item.isPending && item.fetchStatus !== 'idle') return <LoadingState />;
  if (item.isError || item.data === undefined) {
    const gone = item.error instanceof ApiError && item.error.status === 404;
    if (gone || item.error === null) {
      return (
        <Stack gap="md">
          {back}
          <Alert color="gray" title={t.verification.notWaitingTitle}>
            {t.verification.notWaitingText}
          </Alert>
        </Stack>
      );
    }
    return (
      <Stack gap="md">
        {back}
        <ErrorState error={item.error} onRetry={() => void item.refetch()} />
      </Stack>
    );
  }

  const data = item.data;
  const name = data.driver.fullName ?? `#${data.driverId}`;
  const kind = data.kind;
  const docName = (type: DocumentType | undefined) => (type ? t.verification.docTypes[type] : t.verification.documentFallback);

  return (
    <Stack gap="lg">
      {back}
      <Group justify="space-between" align="flex-start">
        <Stack gap={4}>
          <Title order={1}>{t.verification.itemTitle(name)}</Title>
          <Group gap="xs">
            <Badge variant="light" color="teal">
              {t.verification.kinds[kind]}
            </Badge>
            <Text size="sm" c="dimmed">
              {t.verification.kindHelp[kind]}
            </Text>
          </Group>
        </Stack>
        <Group>
          <Button color="red" variant="light" onClick={() => { setReason(''); setRejecting(true); }}>
            {t.verification.reject}
          </Button>
          <Button onClick={() => { setApproving(true); }}>{t.verification.approve}</Button>
        </Group>
      </Group>

      <Paper withBorder p="md" component="section" aria-label={t.verification.driverSection}>
        <Title order={2} size="h4" mb="xs">
          {t.verification.driverSection}
        </Title>
        <Table withRowBorders={false} aria-label={t.verification.driverSection}>
          <Table.Tbody>
            <Table.Tr>
              <Table.Th scope="row" w={160}>{t.verification.name}</Table.Th>
              <Table.Td>{name}</Table.Td>
            </Table.Tr>
            <Table.Tr>
              <Table.Th scope="row">{t.verification.phone}</Table.Th>
              <Table.Td>{data.driver.phone ?? '—'}</Table.Td>
            </Table.Tr>
            <Table.Tr>
              <Table.Th scope="row">{t.verification.status}</Table.Th>
              <Table.Td>{t.verification.statuses[data.driverStatus]}</Table.Td>
            </Table.Tr>
          </Table.Tbody>
        </Table>
      </Paper>

      <section aria-label={t.verification.vehicleSection}>
        <Title order={2} size="h4" mb="xs">
          {t.verification.vehicleSection}
        </Title>
        {kind === 'vehicle_change' ? (
          <SimpleGrid cols={{ base: 1, md: 2 }}>
            <VehicleCard title={t.verification.currentVehicle} vehicle={data.vehicle} />
            <VehicleCard title={t.verification.newVehicle} vehicle={data.pendingVehicle} />
          </SimpleGrid>
        ) : (
          <VehicleCard title={t.verification.currentVehicle} vehicle={data.vehicle} />
        )}
      </section>

      <section aria-label={t.verification.documentsSection}>
        <Title order={2} size="h4" mb="xs">
          {t.verification.documentsSection}
        </Title>
        <Table.ScrollContainer minWidth={600}>
          <Table aria-label={t.verification.documentsSection}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th scope="col">{t.verification.docColumns.type}</Table.Th>
                <Table.Th scope="col">{t.verification.docColumns.expiry}</Table.Th>
                <Table.Th scope="col">{t.verification.docColumns.submitted}</Table.Th>
                <Table.Th scope="col">{t.verification.docColumns.view}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data.documents.map((doc) => {
                const label = docName(doc.type);
                return (
                  <Table.Tr key={doc.id}>
                    <Table.Td>{label}</Table.Td>
                    <Table.Td>{doc.expiryDate ? formatDate(doc.expiryDate) : t.verification.noExpiry}</Table.Td>
                    <Table.Td>{formatDateTime(doc.submittedAt)}</Table.Td>
                    <Table.Td>
                      <Button size="xs" variant="light" aria-label={t.verification.view(label)} disabled={!doc.fileUrl} onClick={() => {
                          if (doc.fileUrl) setViewing({ path: doc.fileUrl, name: label });
                        }}>
                        {t.verification.viewButton}
                      </Button>
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </section>

      <section aria-label={t.verification.historySection}>
        <Title order={2} size="h4" mb="xs">
          {t.verification.historySection}
        </Title>
        {(data.history ?? []).length === 0 ? (
          <Text c="dimmed">{t.verification.noHistory}</Text>
        ) : (
          <Table.ScrollContainer minWidth={600}>
            <Table aria-label={t.verification.historySection}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th scope="col">{t.verification.historyColumns.type}</Table.Th>
                  <Table.Th scope="col">{t.verification.historyColumns.status}</Table.Th>
                  <Table.Th scope="col">{t.verification.historyColumns.submitted}</Table.Th>
                  <Table.Th scope="col">{t.verification.historyColumns.reason}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {(data.history ?? []).map((doc) => (
                  <Table.Tr key={doc.id}>
                    <Table.Td>{docName(doc.type)}</Table.Td>
                    <Table.Td>{t.verification.docStatuses[doc.status]}</Table.Td>
                    <Table.Td>{formatDateTime(doc.submittedAt)}</Table.Td>
                    <Table.Td>{doc.rejectReason ?? '—'}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </section>

      <AppModal opened={viewing !== null} onClose={() => { setViewing(null); }} title={viewing ? t.verification.viewerTitle(viewing.name) : ''}>
        {viewing ? <FileViewer path={viewing.path} name={viewing.name} /> : null}
      </AppModal>

      <ConfirmDialog
        opened={approving}
        title={t.verification.approveTitle}
        confirmLabel={t.verification.approveConfirm}
        reasonLabel={t.verification.approveNote}
        reasonRequired={false}
        maxReason={200}
        onClose={() => { setApproving(false); }}
        onConfirm={async (note) => {
          const result = await approve.mutateAsync(note);
          notifications.show({ color: 'teal', message: [t.verification.approvedToast(name), result.reverificationDate ? t.verification.reverification(result.reverificationDate) : ''].join(' ').trim() });
          await done();
        }}
      >
        <Text>{t.verification.approveEffect[kind](name)}</Text>
      </ConfirmDialog>

      <ConfirmDialog
        opened={rejecting}
        title={t.verification.rejectTitle}
        confirmLabel={t.verification.rejectConfirm}
        color="red"
        reasonLabel={reason === 'OTHER' ? t.verification.rejectNoteOther : t.verification.rejectNote}
        reasonRequired={reason === 'OTHER'}
        maxReason={200}
        confirmDisabled={reason === ''}
        onClose={() => { setRejecting(false); }}
        onConfirm={async (note) => {
          if (reason === '') return;
          await reject.mutateAsync({ code: reason, note });
          notifications.show({ color: 'teal', message: t.verification.rejectedToast(name) });
          await done();
        }}
      >
        <Stack gap="sm">
          <Text>{t.verification.rejectEffect[kind](name)}</Text>
          <NativeSelect
            label={t.verification.rejectReason}
            required
            value={reason}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setReason(isReason(value) ? value : '');
            }}
            data={[{ value: '', label: t.verification.rejectChoose }, ...REJECT_REASONS.map((code) => ({ value: code, label: t.verification.reasons[code] }))]}
          />
        </Stack>
      </ConfirmDialog>
    </Stack>
  );
}
