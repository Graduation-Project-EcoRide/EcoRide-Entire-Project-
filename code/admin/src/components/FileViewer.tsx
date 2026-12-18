import { ActionIcon, Group, Stack, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { fetchFile } from '../api/files';
import { t } from '../i18n/en';
import { ErrorState, LoadingState } from './PageState';

const STEP = 0.25;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;

/**
 * Shows a protected file (roadmap A-2.9): it is downloaded with the token, shown from an object URL (an image with zoom, or a PDF
 * in a frame), and the URL is revoked when the viewer closes. `name` says what the file is, for the screen reader and the title.
 */
export function FileViewer({ path, name }: { path: string; name: string }) {
  const file = useQuery({
    queryKey: ['file', path],
    queryFn: ({ signal }) => fetchFile(path, signal),
    gcTime: 0, // the bytes are not kept in the cache after the viewer closes
    staleTime: Infinity,
    retry: false,
  });
  const [url, setUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const blob = file.data?.blob;

  useEffect(() => {
    if (!blob) return undefined;
    const created = URL.createObjectURL(blob);
    setUrl(created); // eslint-disable-line react-hooks/set-state-in-effect -- the object URL is a resource made from the blob and released with it
    return () => {
      URL.revokeObjectURL(created);
      setUrl(null);
    };
  }, [blob]);

  if (file.isPending) return <LoadingState label={t.file.loading} />;
  if (file.isError) return <ErrorState error={file.error} onRetry={() => void file.refetch()} />;

  const type = file.data.contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (url === null) return <LoadingState label={t.file.loading} />;

  if (type === 'application/pdf') {
    return (
      <Stack gap="xs">
        <iframe src={url} title={t.file.pdfTitle(name)} style={{ width: '100%', height: '70vh', border: 0 }} />
        <a href={url} target="_blank" rel="noreferrer">
          {t.file.openInTab}
        </a>
      </Stack>
    );
  }
  if (type.startsWith('image/')) {
    const percent = Math.round(zoom * 100);
    return (
      <Stack gap="xs">
        <Group gap="xs">
          <ActionIcon variant="default" aria-label={t.file.zoomOut} onClick={() => { setZoom((z) => Math.max(MIN_ZOOM, z - STEP)); }} disabled={zoom <= MIN_ZOOM}>
            −
          </ActionIcon>
          <ActionIcon variant="default" aria-label={t.file.zoomIn} onClick={() => { setZoom((z) => Math.min(MAX_ZOOM, z + STEP)); }} disabled={zoom >= MAX_ZOOM}>
            +
          </ActionIcon>
          <ActionIcon variant="default" aria-label={t.file.zoomReset} onClick={() => { setZoom(1); }} disabled={zoom === 1}>
            ⤢
          </ActionIcon>
          <Text size="sm" role="status">
            {t.file.zoomLevel(percent)}
          </Text>
        </Group>
        {/* a scrollable region reachable by keyboard, so a zoomed image can be panned without a mouse */}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- axe requires a scrollable region to be keyboard focusable */}
        <div tabIndex={0} role="region" aria-label={name} style={{ overflow: 'auto', maxHeight: '65vh', border: '1px solid var(--mantine-color-gray-4)' }}>
          <img src={url} alt={t.file.imageAlt(name)} style={{ width: `${percent}%`, maxWidth: 'none', display: 'block' }} />
        </div>
      </Stack>
    );
  }
  return <Text>{t.file.unsupported}</Text>;
}
