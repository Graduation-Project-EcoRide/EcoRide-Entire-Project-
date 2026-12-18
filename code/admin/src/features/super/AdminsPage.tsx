import { Badge, Button, Group, NativeSelect, Paper, PasswordInput, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { z } from 'zod';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { newPasswordSchema } from '../auth/passwordRules';
import { useAuth } from '../auth/AuthContext';
import { ReasonAction } from '../support/ReasonAction';
import { ADMIN_ROLES, createAdmin, deactivateAdmin, fetchAdmins, superKeys, type AdminRole } from './api';
import { useRefreshSuper } from './useRefresh';

const isRole = (v: string): v is AdminRole => (ADMIN_ROLES as readonly string[]).includes(v);

const formSchema = z.object({
  fullName: z.string().trim().min(1, t.super.admins.fullNameRequired).max(100),
  username: z.string().regex(/^[a-z0-9_.]{3,50}$/, t.super.admins.usernameRule),
  password: newPasswordSchema,
  role: z.enum(ADMIN_ROLES),
});

/** The admin accounts (roadmap A7, step 1): list, create and deactivate. */
export function AdminsPage() {
  const x = t.super.admins;
  const auth = useAuth();
  const me = auth.state.status === 'signedIn' ? auth.state.admin.id : null;
  const refresh = useRefreshSuper();
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: superKeys.admins(page), queryFn: () => fetchAdmins(page), placeholderData: keepPreviousData });
  const rows = list.data?.data ?? [];

  const [form, setForm] = useState({ fullName: '', username: '', password: '', role: 'support' as AdminRole });
  const [errors, setErrors] = useState<Partial<Record<'fullName' | 'username' | 'password', string>>>({});
  const [confirm, setConfirm] = useState(false);

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const parsed = formSchema.safeParse(form);
    if (parsed.success) {
      setErrors({});
      setConfirm(true);
      return;
    }
    const next: typeof errors = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0];
      if ((field === 'fullName' || field === 'username' || field === 'password') && next[field] === undefined) next[field] = issue.message;
    }
    setErrors(next);
  };

  return (
    <Stack gap="lg">
      <Title order={1}>{x.title}</Title>
      <Text c="dimmed">{x.intro}</Text>

      {list.isPending ? <LoadingState /> : null}
      {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : null}
      {list.isSuccess ? (
        rows.length === 0 ? (
          <EmptyState>{x.empty}</EmptyState>
        ) : (
          <Table.ScrollContainer minWidth={560}>
            <Table striped aria-label={x.listLabel}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th scope="col">{x.columns.name}</Table.Th>
                  <Table.Th scope="col">{x.columns.username}</Table.Th>
                  <Table.Th scope="col">{x.columns.role}</Table.Th>
                  <Table.Th scope="col">{x.columns.status}</Table.Th>
                  <Table.Th scope="col">{x.columns.actions}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map((row) => (
                  <Table.Tr key={row.id}>
                    <Table.Td>
                      {row.fullName} {row.id === me ? <Text span size="xs" c="dimmed">{x.you}</Text> : null}
                    </Table.Td>
                    <Table.Td>{row.username}</Table.Td>
                    <Table.Td>{t.roles[row.role]}</Table.Td>
                    <Table.Td>
                      <Badge variant="light" color={row.isActive ? 'teal' : 'gray'}>
                        {row.isActive ? x.active : x.inactive}
                      </Badge>
                    </Table.Td>
                    <Table.Td>
                      {row.isActive && row.id !== me ? (
                        <ReasonAction
                          label={x.deactivate}
                          ariaLabel={x.deactivateLabel(row.fullName)}
                          title={x.deactivateTitle}
                          body={<Text>{x.deactivateBody(row.fullName, row.username)}</Text>}
                          confirmLabel={x.deactivateConfirm}
                          color="red"
                          reasonLabel={t.support.reasonLabel}
                          refreshWith={refresh}
                          run={async (reason) => {
                            await deactivateAdmin(row.id, reason);
                            return x.deactivated(row.fullName);
                          }}
                        />
                      ) : null}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )
      ) : null}
      {list.isSuccess && (page > 1 || list.data.meta.hasMore) ? (
        <Group>
          <Button variant="default" size="xs" disabled={page <= 1} onClick={() => { setPage((p) => Math.max(1, p - 1)); }}>
            {t.super.previous}
          </Button>
          <Text size="sm">{t.super.page(page)}</Text>
          <Button variant="default" size="xs" disabled={!list.data.meta.hasMore} onClick={() => { setPage((p) => p + 1); }}>
            {t.super.next}
          </Button>
        </Group>
      ) : null}

      <Paper withBorder p="md" component="section" aria-label={x.create}>
        <Title order={2} size="h4" mb="xs">
          {x.create}
        </Title>
        <Text size="sm" c="dimmed" mb="sm">
          {x.createHelp}
        </Text>
        <form onSubmit={submit} noValidate>
          <Stack gap="sm" maw={420}>
            <TextInput label={x.fullName} required value={form.fullName} error={errors.fullName ?? null} onChange={(e) => { setForm({ ...form, fullName: e.currentTarget.value }); }} />
            <TextInput label={x.username} required autoComplete="off" value={form.username} error={errors.username ?? null} onChange={(e) => { setForm({ ...form, username: e.currentTarget.value }); }} />
            <PasswordInput label={x.password} required autoComplete="new-password" value={form.password} error={errors.password ?? null} onChange={(e) => { setForm({ ...form, password: e.currentTarget.value }); }} />
            <NativeSelect label={x.role} value={form.role} onChange={(e) => { if (isRole(e.currentTarget.value)) setForm({ ...form, role: e.currentTarget.value }); }} data={ADMIN_ROLES.map((r) => ({ value: r, label: t.roles[r] }))} />
            <Button type="submit" w="fit-content">
              {x.createButton}
            </Button>
          </Stack>
        </form>
      </Paper>

      <ConfirmDialog
        opened={confirm}
        title={x.createTitle}
        confirmLabel={x.createConfirm}
        onClose={() => { setConfirm(false); }}
        onConfirm={async () => {
          await createAdmin(form);
          await refresh();
          notifications.show({ color: 'teal', autoClose: 10_000, message: x.created(form.fullName.trim(), form.username) });
          setForm({ fullName: '', username: '', password: '', role: 'support' });
        }}
      >
        <Text>{x.createBody(form.fullName.trim(), form.username, t.roles[form.role])}</Text>
      </ConfirmDialog>
    </Stack>
  );
}
