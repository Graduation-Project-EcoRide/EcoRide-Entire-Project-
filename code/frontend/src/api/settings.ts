/** The settings every signed-in user may read (code/backend: GET /settings/public): the deposit, the driver minimum, the match radius, the rates and the commission. */
import { apiRequest } from "./client";

export async function getPublicSettings() {
  return (await apiRequest("get", "/settings/public")).data;
}

export type PublicSettings = Awaited<ReturnType<typeof getPublicSettings>>;
