import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Group, PasswordInput, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ApiError, errorText } from '../../api/errors';
import { AppModal } from '../../components/AppModal';
import { t } from '../../i18n/en';
import { useAuth } from './AuthContext';
import { changePasswordSchema, type ChangePasswordForm } from './passwordRules';

function Form({ onClose }: { onClose: () => void }) {
  const { changePassword } = useAuth();
  const [failure, setFailure] = useState<unknown>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordForm>({ resolver: zodResolver(changePasswordSchema), defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' } });

  const submit = handleSubmit(async ({ currentPassword, newPassword }) => {
    setFailure(null);
    try {
      await changePassword(currentPassword, newPassword);
      notifications.show({ color: 'teal', message: t.auth.passwordChanged });
      onClose();
    } catch (error) {
      // a wrong current password belongs under that field; anything else is the server's refusal for the whole form
      if (error instanceof ApiError && error.code === 'INVALID_PASSWORD') setError('currentPassword', { message: error.message });
      else setFailure(error);
    }
  });

  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          {t.auth.passwordRules}
        </Text>
        {failure !== null ? (
          <Alert color="red" role="alert">
            {errorText(failure)}
          </Alert>
        ) : null}
        <PasswordInput label={t.auth.currentPassword} autoComplete="current-password" data-autofocus error={errors.currentPassword?.message} {...register('currentPassword')} />
        <PasswordInput label={t.auth.newPassword} autoComplete="new-password" error={errors.newPassword?.message} {...register('newPassword')} />
        <PasswordInput label={t.auth.confirmPassword} autoComplete="new-password" error={errors.confirmPassword?.message} {...register('confirmPassword')} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={isSubmitting}>
            {t.dialog.cancel}
          </Button>
          <Button type="submit" loading={isSubmitting}>
            {t.auth.savePassword}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/** "Change my password" (`POST /admin/me/password`). The form is fresh every time the dialog opens. */
export function ChangePasswordModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  return (
    <AppModal opened={opened} onClose={onClose} title={t.auth.changePasswordTitle}>
      <Form onClose={onClose} />
    </AppModal>
  );
}
