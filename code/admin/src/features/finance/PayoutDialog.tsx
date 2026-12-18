import { Stack, Text, TextInput } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { t } from '../../i18n/en';
import { payoutBannedUser } from './api';
import { isFullLegalName } from './names';
import { useRefreshFinance } from './useRefresh';

/** The payout of the whole balance of a banned user (roadmap A5, step 4). The server decides whether it is allowed and refuses with its own text. */
export function PayoutDialog({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const x = t.finance.transactions.payout;
  const refresh = useRefreshFinance();
  const [userId, setUserId] = useState('');
  const [name, setName] = useState('');
  const [alias, setAlias] = useState('');
  const id = Number(userId);
  const valid = Number.isInteger(id) && id >= 1 && isFullLegalName(name) && alias.trim() !== '';

  return (
    <ConfirmDialog
      opened={opened}
      title={x.title}
      confirmLabel={x.confirm}
      color="red"
      reasonLabel={x.reason}
      confirmDisabled={!valid}
      onClose={onClose}
      onConfirm={async (reason) => {
        const result = await payoutBannedUser(id, { payoutName: name.trim(), payoutAlias: alias.trim(), reason });
        await refresh();
        notifications.show({ color: 'teal', message: x.done(result.amount ?? '—', id) });
        setUserId('');
        setName('');
        setAlias('');
      }}
    >
      <Stack gap="sm">
        <Text>{x.body}</Text>
        <TextInput label={x.userId} required inputMode="numeric" value={userId} onChange={(e) => { setUserId(e.currentTarget.value); }} />
        <TextInput label={x.name} required maxLength={150} value={name} error={name !== '' && !isFullLegalName(name) ? x.nameHint : null} onChange={(e) => { setName(e.currentTarget.value); }} />
        <TextInput label={x.alias} required value={alias} onChange={(e) => { setAlias(e.currentTarget.value); }} />
      </Stack>
    </ConfirmDialog>
  );
}
