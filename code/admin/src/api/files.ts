import { API_BASE_URL, getAuthToken, notifyUnauthorized, toApiError } from './client';
import { ApiError } from './errors';

/** A protected file (a CliQ proof, a driver document, ticket evidence): its bytes and the type the server gave it. */
export interface FetchedFile {
  blob: Blob;
  contentType: string;
}

/**
 * Downloads a protected file with the admin token in the Authorization header (roadmap A-2.9): the token never goes into an address,
 * and the address of the file is not usable without it. `path` is the path the backend gives, for example `/api/v1/admin/documents/3/file`.
 */
export async function fetchFile(path: string, signal?: AbortSignal): Promise<FetchedFile> {
  const token = getAuthToken();
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { headers: token === null ? {} : { Authorization: `Bearer ${token}` }, ...(signal ? { signal } : {}) });
  } catch (failure) {
    if (failure instanceof DOMException && failure.name === 'AbortError') throw failure;
    throw new ApiError(0, 'NETWORK_ERROR', 'The server cannot be reached.');
  }
  if (!response.ok) {
    if (response.status === 401 && token !== null) notifyUnauthorized();
    const body: unknown = await response.json().catch(() => null);
    throw toApiError(response.status, body);
  }
  const blob = await response.blob();
  return { blob, contentType: response.headers.get('Content-Type') ?? blob.type };
}
