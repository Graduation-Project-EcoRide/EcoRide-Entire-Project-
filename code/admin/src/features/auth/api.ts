import { client, unwrap } from '../../api/client';

// The four admin-auth calls of the backend (F20, F39). The wrong-password answers are ApiErrors the pages show with errorText().
export const login = (username: string, password: string) => unwrap(client.POST('/api/v1/admin/auth/login', { body: { username, password } }));
export const fetchMe = () => unwrap(client.GET('/api/v1/admin/me'));
export const changeOwnPassword = (currentPassword: string, newPassword: string) =>
  unwrap(client.POST('/api/v1/admin/me/password', { body: { currentPassword, newPassword } }));
export const logoutEverywhere = () => unwrap(client.POST('/api/v1/admin/auth/logout-all'));
