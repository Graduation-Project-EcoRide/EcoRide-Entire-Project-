import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Center, Paper, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Navigate, useLocation } from 'react-router-dom';
import { z } from 'zod';
import { errorText } from '../../api/errors';
import { LoadingState } from '../../components/PageState';
import { t } from '../../i18n/en';
import { useAuth } from './AuthContext';

const schema = z.object({
  username: z.string().min(1, t.auth.usernameRequired).max(50),
  password: z.string().min(1, t.auth.passwordRequired).max(72),
});
type SignInForm = z.infer<typeof schema>;

/** Where to go after signing in: the page that sent the admin here, if it was one of ours. */
function returnPath(state: unknown): string {
  if (typeof state === 'object' && state !== null && 'from' in state && typeof state.from === 'string') {
    if (state.from.startsWith('/') && !state.from.startsWith('//') && !state.from.startsWith('/sign-in')) return state.from;
  }
  return '/';
}

export function SignInPage() {
  const auth = useAuth();
  const location = useLocation();
  const [failure, setFailure] = useState<unknown>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInForm>({ resolver: zodResolver(schema), defaultValues: { username: '', password: '' } });

  if (auth.state.status === 'restoring') return <LoadingState label={t.auth.restoring} />;
  if (auth.state.status === 'signedIn') return <Navigate to={returnPath(location.state)} replace />;

  const notice = auth.state.status === 'signedOut' ? auth.state.notice : null;
  const submit = handleSubmit(async ({ username, password }) => {
    setFailure(null);
    try {
      await auth.signIn(username, password);
    } catch (error) {
      setFailure(error);
    }
  });

  return (
    <Center mih="100vh" p="md" bg="gray.0">
      <Paper component="main" withBorder shadow="sm" radius="md" p="xl" w="100%" maw={420}>
        <form onSubmit={(event) => void submit(event)} noValidate>
          <Stack gap="md">
            <div>
              <Text c="teal.7" fw={700}>
                {t.app.name}
              </Text>
              <Title order={1} size="h2">
                {t.auth.signInTitle}
              </Title>
              <Text c="dimmed" size="sm" mt={4}>
                {t.auth.signInIntro}
              </Text>
            </div>
            {notice !== null && failure === null ? (
              <Alert color="blue" variant="light" role="status">
                {notice}
              </Alert>
            ) : null}
            {failure !== null ? (
              <Alert color="red" role="alert">
                {errorText(failure)}
              </Alert>
            ) : null}
            <TextInput label={t.auth.username} autoComplete="username" autoCapitalize="none" spellCheck={false} data-autofocus error={errors.username?.message} {...register('username')} />
            <PasswordInput label={t.auth.password} autoComplete="current-password" error={errors.password?.message} {...register('password')} />
            <Button type="submit" loading={isSubmitting}>
              {isSubmitting ? t.auth.signingIn : t.auth.signInButton}
            </Button>
          </Stack>
        </form>
      </Paper>
    </Center>
  );
}
