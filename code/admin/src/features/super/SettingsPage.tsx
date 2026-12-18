import { Alert, Table, Stack, Text, TextInput, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorState, LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { ActionButton } from '../../components/ActionButton';
import { fetchSettings, SETTING_KEYS, SETTING_RULES, superKeys, updateSetting, type SettingKey } from './api';
import { useRefreshSuper } from './useRefresh';

function SettingRow({ settingKey, current }: { settingKey: SettingKey; current: string }) {
  const x = t.super.settings;
  const item = x.items[settingKey];
  const refresh = useRefreshSuper();
  const [value, setValue] = useState('');
  const rule = SETTING_RULES[settingKey];
  const trimmed = value.trim();
  const valid = rule.pattern.test(trimmed) && (!rule.positive || Number(trimmed) > 0);
  return (
    <Table.Tr>
      <Table.Td>{item.name}</Table.Td>
      <Table.Td>
        <strong>{current}</strong> {item.unit}
      </Table.Td>
      <Table.Td>{item.what}</Table.Td>
      <Table.Td>
        <ActionButton
          label={x.change}
          ariaLabel={x.changeLabel(item.name)}
          title={x.title2(item.name)}
          body={
            <>
              <Text>{x.body(item.name, current, item.unit)}</Text>
              {item.rate ? <Text mt="xs">{x.rateNote}</Text> : null}
            </>
          }
          confirmLabel={x.confirm}
          reasonLabel={t.support.reasonLabel}
          confirmDisabled={!valid}
          refresh={refresh}
          onOpen={() => { setValue(''); }}
          extra={
            <TextInput
              label={x.newValue}
              required
              inputMode="decimal"
              value={value}
              description={x.invalid(item.hint)}
              error={trimmed !== '' && !valid ? x.invalid(item.hint) : null}
              onChange={(e) => { setValue(e.currentTarget.value); }}
            />
          }
          run={async (reason) => {
            const done = await updateSetting(settingKey, trimmed, reason);
            return x.changed(item.name, done.previous, done.value, item.unit);
          }}
        />
      </Table.Td>
    </Table.Tr>
  );
}

/** The 8 settings (roadmap A7, step 2): the value, what it means, and a change with a reason. */
export function SettingsPage() {
  const x = t.super.settings;
  const settings = useQuery({ queryKey: superKeys.settings, queryFn: fetchSettings });
  return (
    <Stack gap="md">
      <Title order={1}>{x.title}</Title>
      <Text c="dimmed">{x.intro}</Text>
      <Alert color="gray">{x.rateNote}</Alert>
      {settings.isPending ? <LoadingState /> : null}
      {settings.isError ? <ErrorState error={settings.error} onRetry={() => void settings.refetch()} /> : null}
      {settings.isSuccess ? (
        <Table.ScrollContainer minWidth={560}>
          <Table striped aria-label={x.listLabel}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th scope="col">{x.columns.name}</Table.Th>
                <Table.Th scope="col">{x.columns.value}</Table.Th>
                <Table.Th scope="col">{x.columns.rule}</Table.Th>
                <Table.Th scope="col">{x.columns.actions}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {SETTING_KEYS.map((key) => (
                <SettingRow key={key} settingKey={key} current={settings.data[key] ?? '—'} />
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      ) : null}
    </Stack>
  );
}
