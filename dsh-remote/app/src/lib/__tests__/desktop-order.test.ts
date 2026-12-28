import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FLAT_SESSION_ORDER_KEY,
  orderSessionsForDesktop,
} from '../desktop-order.ts';
import {
  flattenSessionProjects,
  groupSessionProjects,
  readSessionCatalog,
} from '../projects.ts';
import type { DesktopView, SessionRow } from '../types.ts';

const rows: SessionRow[] = [
  { sessionId: 'a', updatedAt: 1 },
  { sessionId: 'b', updatedAt: 2 },
  { sessionId: 'c', updatedAt: 3 },
];

function ids(list: SessionRow[]): string[] {
  return list.map((row) => row.sessionId);
}

test('manual desktop order wins, new ordinary sessions follow by recency', () => {
  const view: DesktopView = {
    orderBy: 'manual',
    sessionOrderByAccount: { w1: ['c', 'a'] },
  };
  assert.deepEqual(ids(orderSessionsForDesktop(rows, 'w1', view)), ['c', 'a', 'b']);
});

test('pinned sessions lead and keep the desktop pin/saved order', () => {
  const view: DesktopView = {
    orderBy: 'manual',
    sessionOrderByAccount: { w1: ['c'] },
    pinnedSessionIds: ['a'],
  };
  const pinnedRows: SessionRow[] = [
    { ...rows[0]!, pinned: true },
    rows[1]!,
    rows[2]!,
  ];
  assert.deepEqual(ids(orderSessionsForDesktop(pinnedRows, 'w1', view)), ['a', 'c', 'b']);

  const savedPin: DesktopView = {
    orderBy: 'manual',
    sessionOrderByAccount: { w1: ['b', 'a'] },
    pinnedSessionIds: ['b'],
  };
  assert.deepEqual(
    ids(orderSessionsForDesktop([
      { ...rows[0]!, pinned: true },
      { ...rows[1]!, pinned: true },
      rows[2]!,
    ], 'w1', savedPin)),
    ['b', 'a', 'c'],
  );
});

test('archived sessions without a saved slot trail the manual order', () => {
  const view: DesktopView = {
    orderBy: 'manual',
    sessionOrderByAccount: { w1: ['a'] },
  };
  const archivedRows: SessionRow[] = [
    rows[0]!,
    { ...rows[1]!, archived: true },
    rows[2]!,
  ];
  assert.deepEqual(ids(orderSessionsForDesktop(archivedRows, 'w1', view)), ['a', 'c', 'b']);
});

test('updated mode still puts pinned sessions first and uses desktop tie-breaking', () => {
  const view: DesktopView = { orderBy: 'updated', sessionOrderByAccount: {} };
  const pinnedRows: SessionRow[] = [
    { ...rows[0]!, pinned: true },
    rows[1]!,
    rows[2]!,
  ];
  assert.deepEqual(ids(orderSessionsForDesktop(pinnedRows, 'w1', view)), ['a', 'c', 'b']);
  assert.deepEqual(
    ids(orderSessionsForDesktop([
      { sessionId: 'b', updatedAt: 5 },
      { sessionId: 'a', updatedAt: 5 },
    ], 'w1', view)),
    ['a', 'b'],
  );
});

test('without a desktop view the original pinned + recency order is preserved', () => {
  const pinnedRows: SessionRow[] = [
    { ...rows[0]!, pinned: true },
    rows[1]!,
    rows[2]!,
  ];
  assert.deepEqual(ids(orderSessionsForDesktop(pinnedRows, 'w1', undefined)), ['a', 'c', 'b']);
  assert.deepEqual(
    ids(orderSessionsForDesktop([
      { sessionId: 'b', updatedAt: 5 },
      { sessionId: 'a', updatedAt: 5 },
    ], 'w1', undefined)),
    ['b', 'a'],
  );
});

test('workspace, ungrouped and flat accounts read their own saved orders', () => {
  const view: DesktopView = {
    orderBy: 'manual',
    sessionOrderByAccount: {
      w1: ['c', 'a', 'b'],
      '': ['b', 'a', 'c'],
      [FLAT_SESSION_ORDER_KEY]: ['a', 'c', 'b'],
    },
  };
  const grouped = groupSessionProjects(
    [
      { ...rows[0]!, workspaceId: 'w1' },
      { ...rows[1]!, workspaceId: 'w1' },
      { ...rows[2]!, workspaceId: 'w1' },
      { sessionId: 'loose', workspaceId: null, updatedAt: 1 },
      { sessionId: 'loose2', workspaceId: null, updatedAt: 2 },
    ],
    [{ id: 'w1', title: '项目', path: 'D:/p' }],
    view,
  );
  assert.deepEqual(ids(grouped.find((project) => project.workspaceId === 'w1')!.sessions), ['c', 'a', 'b']);
  assert.deepEqual(ids(grouped.find((project) => project.id === '')!.sessions), ['loose2', 'loose']);
  assert.deepEqual(ids(flattenSessionProjects(grouped, view)), ['a', 'c', 'b', 'loose2', 'loose']);
});

test('readSessionCatalog keeps the desktop view and the full archived set from the host', async () => {
  const catalog = await readSessionCatalog(async (cursor) => cursor === undefined
    ? {
        items: [{ sessionId: 'a' }],
        workspaces: [{ id: 'w1', title: '项目', path: 'D:/p' }],
        archivedSessionIds: ['x', 'y'],
        desktopView: { orderBy: 'manual', sessionOrderByAccount: { w1: ['a'] }, pinnedSessionIds: [] },
        nextCursor: 'next',
      }
    : { items: [{ sessionId: 'b' }], nextCursor: null });
  assert.deepEqual(catalog.sessions.map((row) => row.sessionId), ['a', 'b']);
  assert.deepEqual(catalog.archivedSessionIds, ['x', 'y']);
  assert.deepEqual(catalog.desktopView?.sessionOrderByAccount, { w1: ['a'] });
});
