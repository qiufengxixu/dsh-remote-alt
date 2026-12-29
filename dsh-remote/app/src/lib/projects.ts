import type { DesktopView, SessionListResponse, SessionRow, WorkspaceRow } from './types.ts';
import { FLAT_SESSION_ORDER_KEY, orderSessionsForDesktop } from './desktop-order.ts';

/** Read every page so child tasks cannot crowd main conversations out of view. */
export async function readAllSessions(listPage: (cursor?: string) => Promise<SessionListResponse>): Promise<SessionRow[]> {
  return (await readSessionCatalog(listPage)).sessions;
}

export async function readSessionCatalog(listPage: (cursor?: string) => Promise<SessionListResponse>): Promise<{
  sessions: SessionRow[]; workspaces?: WorkspaceRow[]; archivedSessionIds?: string[]; desktopView?: DesktopView;
}> {
  const rows = new Map<string, SessionRow>();
  const seen = new Set<string>();
  let workspaces: WorkspaceRow[] | undefined;
  let archivedSessionIds: string[] | undefined;
  let desktopView: DesktopView | undefined;
  let cursor: string | undefined;
  do {
    const page = await listPage(cursor);
    // Each catalog is complete, independent of the session page size.
    if (Array.isArray(page.workspaces)) workspaces = page.workspaces;
    if (Array.isArray(page.archivedSessionIds)) {
      archivedSessionIds = page.archivedSessionIds.filter((id): id is string => typeof id === 'string' && id.length > 0);
    }
    if (page.desktopView !== null && typeof page.desktopView === 'object') desktopView = page.desktopView;
    for (const row of page.items ?? []) {
      // Empty drafts are desktop placeholders, not conversations. Older plugins
      // (0.3.55) sent them to match the desktop count; that filled the phone with
      // 「未命名对话」. Keep the filter on both sides (2026-12-29).
      if (typeof row?.sessionId === 'string' && row.blank !== true) rows.set(row.sessionId, row);
    }
    cursor = page.nextCursor || undefined;
    if (cursor) {
      if (seen.has(cursor)) throw new Error('会话列表分页异常，请重试');
      seen.add(cursor);
    }
  } while (cursor);
  return {
    sessions: [...rows.values()],
    workspaces,
    ...(archivedSessionIds === undefined ? {} : { archivedSessionIds }),
    ...(desktopView === undefined ? {} : { desktopView }),
  };
}

export interface SessionProject {
  id: string;
  name: string;
  cwd?: string;
  workspaceId?: string;
  sessions: SessionRow[];
}

export function isSubagentSession(row: SessionRow): boolean {
  const origin = row.origin;
  return Boolean(row.parentSessionId?.trim()) || origin === 'subagent' ||
    (typeof origin === 'object' && origin !== null && 'kind' in origin && origin.kind === 'subagent');
}

/** Windows paths compare without case; POSIX paths retain their case. */
function projectPath(cwd: string): string {
  const path = cwd.replace(/\\/g, '/').replace(/\/+$/, '') || '/';
  return /^[a-z]:/i.test(path) || path.startsWith('//') ? path.toLowerCase() : path;
}

/**
 * 一条会话属于哪个项目（和 groupSessionProjects 里的 id 完全一致）。
 * 持续下载要按项目记住开关，所以两边必须用同一套规则。
 */
export function sessionProjectId(row: SessionRow): string {
  const authoritative = row.workspaceId !== undefined;
  const workspaceId = row.workspaceId || undefined;
  const cwd = authoritative
    ? workspaceId ? row.workspacePath?.trim() || row.cwd?.trim() : undefined
    : row.cwd?.trim() || undefined;
  if (authoritative) return workspaceId ? 'workspace:' + workspaceId : '';
  return cwd ? projectPath(cwd) : '';
}

export function groupSessionProjects(
  rows: readonly SessionRow[],
  workspaces?: readonly WorkspaceRow[],
  desktopView?: DesktopView,
): SessionProject[] {
  const projects = new Map<string, SessionProject>();
  for (const workspace of workspaces ?? []) {
    const id = 'workspace:' + workspace.id;
    projects.set(id, {
      id, workspaceId: workspace.id, name: workspace.title?.trim() || projectName(workspace.path),
      cwd: workspace.path, sessions: [],
    });
  }
  for (const row of rows) {
    if (isSubagentSession(row)) continue;
    const authoritative = row.workspaceId !== undefined;
    const workspaceId = row.workspaceId || undefined;
    const cwd = authoritative ? (workspaceId ? row.workspacePath?.trim() || row.cwd?.trim() : undefined) : row.cwd?.trim() || undefined;
    const id = authoritative ? (workspaceId ? 'workspace:' + workspaceId : '') : (cwd ? projectPath(cwd) : '');
    let project = projects.get(id);
    if (!project) {
      const name = (workspaceId && row.workspaceTitle?.trim()) || cwd?.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || cwd || (authoritative ? '未分组' : '未指定项目');
      project = { id, name, cwd, workspaceId, sessions: [] };
      projects.set(id, project);
    }
    project.sessions.push(row);
  }
  for (const project of projects.values()) {
    // 有桌面视图时完全按电脑端顺序（含手动排序）；没有时保持 App 原顺序。
    // 工作区用原始 workspace id 查 sessionOrderByAccount；未分组用空串。
    const accountKey = project.workspaceId ?? (project.id === '' ? '' : undefined);
    project.sessions = accountKey === undefined
      ? orderSessionsForDesktop(project.sessions, '', undefined)
      : orderSessionsForDesktop(project.sessions, accountKey, desktopView);
  }
  // Keep desktop project order when its complete catalog is available.
  if (workspaces !== undefined) return [...projects.values()];
  return [...projects.values()].sort((a, b) =>
    (b.sessions[0]?.updatedAt ?? 0) - (a.sessions[0]?.updatedAt ?? 0));
}

/**
 * Where a project card's「新建会话」creates its chat.
 *
 * 未分组 / 未指定项目 have neither a workspace nor a directory. A chat cannot
 * be created "into" them, and an empty target would let the host pick whichever
 * project was used last — the new chat would silently show up in another
 * folder. Return undefined so the screen hides the entry instead.
 */
export function projectCreateTarget(
  project: Pick<SessionProject, 'workspaceId' | 'cwd'>,
): { workspaceId: string } | { cwd: string } | undefined {
  const workspaceId = project.workspaceId?.trim();
  if (workspaceId) return { workspaceId };
  const cwd = project.cwd?.trim();
  if (cwd) return { cwd };
  return undefined;
}

/**
 * Whether a project card shows「新建对话」.
 *
 * Real projects always can. The pseudo projects (未分组 / 未指定项目) only can
 * when there is no real project at all: the host then either initializes DSH's
 * default Workspace or falls back to an ungrouped session — the only place
 * available. With real projects present the pseudo card must stay hidden, or
 * the plugin would guess another project.
 */
export function projectCanCreate(
  project: Pick<SessionProject, 'workspaceId' | 'cwd'>,
  hasRealProject: boolean,
): boolean {
  return projectCreateTarget(project) !== undefined || !hasRealProject;
}

export interface SessionProjectTreeEntry {
  project: SessionProject;
  depth: number;
}

/**
 * Order projects as a workspace tree.
 *
 * DSH has no stored parent field: the desktop nests a Workspace under the
 * nearest registered ancestor of its canonical path. The same rule is applied
 * here to the paths the host already sends. Projects without a path (未分组 /
 * 未指定项目) stay at the root.
 */
export function treeSessionProjects(projects: readonly SessionProject[]): SessionProjectTreeEntry[] {
  const paths = projects.map((project) => project.cwd?.trim() ? projectPath(project.cwd.trim()) : '');
  const parent = projects.map((_, index) => {
    const own = paths[index];
    if (!own) return -1;
    let best = -1;
    let bestLength = 0;
    for (let other = 0; other < projects.length; other += 1) {
      if (other === index) continue;
      const candidate = paths[other];
      if (!candidate || candidate === own) continue;
      if (!own.startsWith(candidate.endsWith('/') ? candidate : candidate + '/')) continue;
      if (candidate.length > bestLength) {
        best = other;
        bestLength = candidate.length;
      }
    }
    return best;
  });
  const children = new Map<number, number[]>();
  const roots: number[] = [];
  parent.forEach((value, index) => {
    if (value === -1) {
      roots.push(index);
      return;
    }
    const list = children.get(value) ?? [];
    list.push(index);
    children.set(value, list);
  });
  const entries: SessionProjectTreeEntry[] = [];
  const seen = new Set<number>();
  const visit = (index: number, depth: number) => {
    if (seen.has(index)) return;
    seen.add(index);
    entries.push({ project: projects[index] as SessionProject, depth });
    for (const child of children.get(index) ?? []) visit(child, depth + 1);
  };
  for (const root of roots) visit(root, 0);
  // Defensive: a path cycle cannot happen with strict prefixes, but never drop a project.
  for (let index = 0; index < projects.length; index += 1) visit(index, 0);
  return entries;
}

/** One flat list of every session across projects, in the desktop's flat order. */
export function flattenSessionProjects(
  projects: readonly SessionProject[],
  desktopView?: DesktopView,
): SessionRow[] {
  return orderSessionsForDesktop(
    projects.flatMap((project) => project.sessions),
    FLAT_SESSION_ORDER_KEY,
    desktopView,
  );
}

function projectName(path: string): string {
  return path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;
}

/** Follow parent links, including nested agents, without leaking other projects. */
export function sessionSubagents(rows: readonly SessionRow[], sessionId?: string): SessionRow[] {
  if (!sessionId) return [];
  const related = new Set([sessionId]);
  const result = new Map<string, SessionRow>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const row of rows) {
      if (related.has(row.sessionId) || !row.parentSessionId || !related.has(row.parentSessionId)) continue;
      related.add(row.sessionId);
      result.set(row.sessionId, row);
      changed = true;
    }
  }
  return [...result.values()].sort((a, b) => Number(Boolean(b.running)) - Number(Boolean(a.running)) ||
    (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}
