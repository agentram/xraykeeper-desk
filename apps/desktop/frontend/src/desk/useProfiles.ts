import { useEffect, useState } from "react";
import { backend } from "../api";
import type { CoreProfile } from "./profileModel";

/** The enabled profiles of a server, and its ports that differ from the usual ones. */
export interface ProfileList {
  enabled: string[];
  ports?: string;
}

/** The profiles of Core for each list of enabled ones, with their ports; null until they are read. */
export function useProfileLists(lists: ProfileList[]) {
  const key = JSON.stringify(lists);
  const [read, setRead] = useState<{ key: string; profiles: CoreProfile[][] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    Promise.all((JSON.parse(key) as ProfileList[]).map(({ enabled, ports }) => backend.connectionProfiles(enabled, ports)))
      .then((profiles) => alive && setRead({ key, profiles }))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [key]);
  return { profiles: read?.profiles ?? null, current: read?.key === key, failed };
}

export function useProfiles(enabled: string[], ports?: string) {
  const { profiles, failed } = useProfileLists([{ enabled, ports }]);
  return { profiles: profiles?.[0] ?? null, failed };
}
