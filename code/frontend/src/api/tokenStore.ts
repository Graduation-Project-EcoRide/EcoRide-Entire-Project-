/** The login token, kept encrypted on the device (expo-secure-store; docs/REFACTORING_HISTORY.md). Never logged. */
import * as SecureStore from "expo-secure-store";

const KEY = "ecoride.userToken";

export const loadToken = (): Promise<string | null> => SecureStore.getItemAsync(KEY);
export const saveToken = (token: string): Promise<void> => SecureStore.setItemAsync(KEY, token);
export const clearToken = (): Promise<void> => SecureStore.deleteItemAsync(KEY);
