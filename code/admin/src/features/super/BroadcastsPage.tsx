import { Button, Group, Paper, Stack, Text, Textarea, TextInput, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { t } from '../../i18n/en';
import { formatDateTime, jordanDateTime } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import { sendBroadcast } from './api';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const MIN_NOTICE_MS = 24 * 3600 * 1000;

/** The maintenance announcement (roadmap A7, step 3): the start time is picked in Jordan time and sent as UTC. */
export function BroadcastsPage() {
  const x = t.super.broadcasts;
  const [message, setMessage] = useState('');
  const [day, setDay] = useState('');
  const [time, setTime] = useState('');
  const [confirm, setConfirm] = useState(false);
  const now = useNow(30_000);

  const startsAt = DAY.test(day) && TIME.test(time) ? jordanDateTime(day, time) : null;
  const text = message.trim();
  const tooSoon = startsAt !== null && Date.parse(startsAt) < now.getTime() + MIN_NOTICE_MS;
  const ready = text !== '' && startsAt !== null && !tooSoon;
  const when = startsAt === null ? '' : formatDateTime(startsAt);

  return (
    <Stack gap="md" maw={640}>
      <Title order={1}>{x.title}</Title>
      <Text c="dimmed">{x.intro}</Text>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) setConfirm(true);
        }}
      >
        <Stack gap="sm">
          <Textarea label={x.message} required maxLength={300} autosize minRows={3} value={message} description={x.count(message.length)} onChange={(e) => { setMessage(e.currentTarget.value); }} />
          <Group align="flex-start">
            <TextInput label={x.day} required type="date" value={day} onChange={(e) => { setDay(e.currentTarget.value); }} />
            <TextInput label={x.time} required type="time" value={time} onChange={(e) => { setTime(e.currentTarget.value); }} />
          </Group>
          {tooSoon ? (
            <Text c="red" role="alert" size="sm">
              {x.tooSoon}
            </Text>
          ) : null}
          <Button type="submit" w="fit-content" disabled={!ready}>
            {x.send}
          </Button>
        </Stack>
      </form>
      <Paper withBorder p="md" component="section" aria-label={x.preview}>
        <Title order={2} size="h5" mb="xs">
          {x.preview}
        </Title>
        <Text>{text !== '' && startsAt !== null ? x.previewText(when, text) : x.previewEmpty}</Text>
      </Paper>
      <ConfirmDialog
        opened={confirm}
        title={x.title2}
        confirmLabel={x.confirm}
        color="red"
        onClose={() => { setConfirm(false); }}
        onConfirm={async () => {
          if (startsAt === null) return;
          const sent = await sendBroadcast(text, startsAt);
          notifications.show({ color: 'teal', autoClose: 10_000, message: x.sent(sent.recipients ?? 0) });
          setMessage('');
          setDay('');
          setTime('');
        }}
      >
        <Text>{x.body(when)}</Text>
      </ConfirmDialog>
    </Stack>
  );
}
