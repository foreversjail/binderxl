import { RecentLocalProject } from '../../types/scrivener';

export const RECENT_LOCAL_PROJECTS_KEY = 'binderxl-recent-local-projects-v1';
const MAX_RECENT_LOCAL_PROJECTS = 10;

function normalizePathKey(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '');
}

/**
 * Step 7 Section 4.3: Loads the `[최근 열어본 로컬 프로젝트]` list for one-tap reopening.
 */
export function loadRecentLocalProjects(): RecentLocalProject[] {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(RECENT_LOCAL_PROJECTS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as RecentLocalProject[];
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function saveRecentLocalProjects(list: RecentLocalProject[]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        RECENT_LOCAL_PROJECTS_KEY,
        JSON.stringify(list)
      );
    }
  } catch {
    // ignore storage errors
  }
}

export function recordRecentLocalProject(
  entry: Omit<RecentLocalProject, 'lastOpenedAt'>
): RecentLocalProject[] {
  const existing = loadRecentLocalProjects();
  const targetKey = normalizePathKey(entry.path);
  const filtered = existing.filter(
    (item) => normalizePathKey(item.path) !== targetKey
  );
  const next: RecentLocalProject[] = [
    {
      ...entry,
      lastOpenedAt: new Date().toISOString(),
    },
    ...filtered,
  ].slice(0, MAX_RECENT_LOCAL_PROJECTS);

  saveRecentLocalProjects(next);
  return next;
}

export function removeRecentLocalProject(path: string): RecentLocalProject[] {
  const targetKey = normalizePathKey(path);
  const next = loadRecentLocalProjects().filter(
    (item) => normalizePathKey(item.path) !== targetKey
  );
  saveRecentLocalProjects(next);
  return next;
}

export function clearRecentLocalProjects(): void {
  saveRecentLocalProjects([]);
}
