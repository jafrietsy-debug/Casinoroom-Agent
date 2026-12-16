import { ConversationRecord } from '../types';

export interface PaginationSlice<T> {
  items: T[];
  totalItems: number;
  totalPages: number;
  currentPage: number;
  startIndex: number;
  endIndex: number;
}

export function dedupeConversations(list: ConversationRecord[]): ConversationRecord[] {
  const seen = new Set<string>();
  const unique: ConversationRecord[] = [];
  for (const item of list) {
    if (!item.playerId || seen.has(item.playerId)) continue;
    seen.add(item.playerId);
    unique.push(item);
  }
  return unique;
}

export function paginateItems<T>(
  items: T[],
  requestedPage: number,
  pageSize: number,
): PaginationSlice<T> {
  const safeSize = Math.max(1, Math.floor(pageSize));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const currentPage = Math.min(Math.max(1, Math.floor(requestedPage || 1)), totalPages);
  const startIndex = (currentPage - 1) * safeSize;
  const endIndex = Math.min(startIndex + safeSize, totalItems);
  return {
    items: items.slice(startIndex, endIndex),
    totalItems,
    totalPages,
    currentPage,
    startIndex,
    endIndex,
  };
}

export function toggleItemSelection(selectedIds: string[], targetId: string): string[] {
  if (!targetId) return selectedIds;
  const set = new Set(selectedIds);
  if (set.has(targetId)) {
    set.delete(targetId);
  } else {
    set.add(targetId);
  }
  return Array.from(set);
}

export function isAllVisibleSelected(selectedIds: string[], visibleIds: string[]): boolean {
  if (visibleIds.length === 0) return false;
  const selectedSet = new Set(selectedIds);
  return visibleIds.every((id) => selectedSet.has(id));
}

export function isSomeVisibleSelected(selectedIds: string[], visibleIds: string[]): boolean {
  if (visibleIds.length === 0) return false;
  const selectedSet = new Set(selectedIds);
  return visibleIds.some((id) => selectedSet.has(id));
}

export function toggleSelectAllVisible(selectedIds: string[], visibleIds: string[]): string[] {
  if (visibleIds.length === 0) return selectedIds;
  const next = new Set(selectedIds);
  const allSelected = visibleIds.every((id) => next.has(id));
  if (allSelected) {
    visibleIds.forEach((id) => next.delete(id));
  } else {
    visibleIds.forEach((id) => next.add(id));
  }
  return Array.from(next);
}

export function pruneSelectionIds(selectedIds: string[], validIds: Set<string>): string[] {
  if (selectedIds.length === 0) return selectedIds;
  const filtered: string[] = [];
  const seen = new Set<string>();
  for (const id of selectedIds) {
    if (validIds.has(id) && !seen.has(id)) {
      seen.add(id);
      filtered.push(id);
    }
  }
  return filtered.length === selectedIds.length ? selectedIds : filtered;
}
