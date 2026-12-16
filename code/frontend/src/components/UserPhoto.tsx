import { useState } from "react";
import { Image } from "expo-image";
import { authorizationHeader, serverOrigin } from "../api/client";
import { Avatar } from "./shared";

/**
 * A person's profile photo, or their initials when there is none (or it cannot be loaded). Photos are private: the
 * image is fetched with the `Authorization` header (expo-image sends it; React Native's own Image does not in Expo
 * Go). `version` makes the picture load again after it changed (the photo's URL stays the same).
 */
export function UserPhoto({
  photoUrl,
  initials,
  size = 42,
  tone,
  version = 0,
}: {
  photoUrl: string | null | undefined;
  initials: string;
  size?: number;
  tone?: "green" | "teal";
  version?: number;
}) {
  const uri = photoUrl ? `${serverOrigin()}${photoUrl}?v=${version}` : null;
  const [failedUri, setFailedUri] = useState<string | null>(null);
  if (!uri || failedUri === uri) return <Avatar initials={initials} size={size} {...(tone ? { tone } : {})} />;
  return (
    <Image
      source={{ uri, headers: authorizationHeader() }}
      style={{ width: size, height: size, borderRadius: size / 2 }}
      contentFit="cover"
      onError={() => setFailedUri(uri)}
      testID="user-photo"
    />
  );
}
