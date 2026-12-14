import { hasProjectQuery, matchesProject } from "../shared/filter.ts";

export interface ElementLike {
  readonly parentElement: ElementLike | null;
  readonly isConnected: boolean;
  textContent: string | null;
  title: string;
  style: Record<string, string>;
  onclick: (() => void) | null;
  onfocus: (() => void) | null;
  onblur: (() => void) | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  closest(selector: string): ElementLike | null;
  querySelector(selector: string): ElementLike | null;
  querySelectorAll(selector: string): ArrayLike<ElementLike>;
  appendChild(node: ElementLike): void;
  insertBefore(node: ElementLike, reference: ElementLike | null): void;
  remove(): void;
}

interface InputLike extends ElementLike {
  value: string;
  placeholder: string;
  type: string;
  oninput: (() => void) | null;
  onkeydown: ((event: { key: string; preventDefault(): void }) => void) | null;
  focus(): void;
}

interface ButtonLike extends ElementLike {
  type: string;
}

interface DocumentLike {
  readonly body: ElementLike;
  createElement(tag: string): ElementLike;
  querySelector(selector: string): ElementLike | null;
  querySelectorAll(selector: string): ArrayLike<ElementLike>;
}

interface ObserverLike {
  observe(
    target: ElementLike,
    options: {
      childList: boolean;
      subtree: boolean;
      characterData?: boolean;
      attributes?: boolean;
      attributeFilter?: string[];
    },
  ): void;
  disconnect(): void;
}

export interface WebEnvironment {
  document: DocumentLike;
  createObserver(callback: () => void): ObserverLike;
  requestFrame(callback: () => void): number;
  cancelFrame(id: number): void;
  computedBackground(element: ElementLike): string;
}

declare const document: DocumentLike;
declare class MutationObserver {
  constructor(callback: () => void);
  observe(
    target: ElementLike,
    options: {
      childList: boolean;
      subtree: boolean;
      characterData?: boolean;
      attributes?: boolean;
      attributeFilter?: string[];
    },
  ): void;
  disconnect(): void;
}
declare function requestAnimationFrame(callback: () => void): number;
declare function cancelAnimationFrame(id: number): void;
declare function getComputedStyle(element: ElementLike): { backgroundColor: string };

const CONTAINER_ID = "paseo-sidebar-project-filter";
const STATUS_ID = "paseo-sidebar-project-filter-status";
const PROJECT_LIST_SCROLL_ID = "sidebar-project-workspace-list-scroll";
const STATUS_LIST_SCROLL_ID = "sidebar-status-list-scroll";
const PROJECT_ROW_PREFIX = "sidebar-project-row-";
const WORKSPACE_ROW_PREFIX = "sidebar-workspace-row-";
const WORKSPACE_RENAME_INPUT_PREFIX = "sidebar-workspace-rename-input-";
const STATUS_GROUP_ROWS_PREFIX = "sidebar-status-group-rows-";
const STATUS_GROUP_SHOW_MORE_PREFIX = "sidebar-status-group-show-more-";
const STATUS_GROUP_PREFIX = "sidebar-status-group-";

function browserEnvironment(): WebEnvironment {
  return {
    document,
    createObserver: (callback) => new MutationObserver(callback),
    requestFrame: requestAnimationFrame,
    cancelFrame: cancelAnimationFrame,
    computedBackground: (element) => getComputedStyle(element).backgroundColor,
  };
}

function projectGroups(scroll: ElementLike): Array<{ group: ElementLike; row: ElementLike }> {
  const seen = new Set<ElementLike>();
  const groups: Array<{ group: ElementLike; row: ElementLike }> = [];

  for (const row of Array.from(
    scroll.querySelectorAll(`[data-testid^="${PROJECT_ROW_PREFIX}"]`),
  )) {
    const group = row.closest('[role="group"]') ?? row.parentElement ?? row;
    if (seen.has(group)) continue;
    seen.add(group);
    groups.push({ group, row });
  }
  return groups;
}

function workspaceRows(scroll: ElementLike): ElementLike[] {
  return Array.from(
    scroll.querySelectorAll(`[data-testid^="${WORKSPACE_ROW_PREFIX}"]`),
  );
}

function workspaceProject(
  row: ElementLike,
  lastProjectByRow: WeakMap<ElementLike, string>,
): string | null {
  const project = row.querySelector('[data-testid="sidebar-workspace-project"]');
  const projectName = project?.textContent?.trim() ?? "";
  if (projectName) {
    lastProjectByRow.set(row, projectName);
    return projectName;
  }

  const title = row.querySelector('[data-testid^="sidebar-workspace-title-"]')?.textContent?.trim();
  const label = row.getAttribute("aria-label")?.trim() ?? "";
  if (!title || !label) return lastProjectByRow.get(row) ?? null;

  const titleDelimiter = `, ${title}`;
  let titleIndex = label.indexOf(titleDelimiter);
  let longestProjectPrefix: string | null = null;
  while (titleIndex >= 0) {
    const afterTitle = label.slice(titleIndex + titleDelimiter.length);
    if (!afterTitle || afterTitle.startsWith(", ")) {
      const resolved = label.slice(0, titleIndex).trim();
      if (resolved) longestProjectPrefix = resolved;
    }
    titleIndex = label.indexOf(titleDelimiter, titleIndex + 1);
  }
  // The accessible name is comma-joined, so a project name can itself contain the
  // workspace title. Prefer the longest plausible project prefix in that ambiguity.
  if (longestProjectPrefix) {
    lastProjectByRow.set(row, longestProjectPrefix);
    return longestProjectPrefix;
  }
  return lastProjectByRow.get(row) ?? null;
}

function workspaceIsBeingRenamed(row: ElementLike): boolean {
  return row.querySelector(`[data-testid^="${WORKSPACE_RENAME_INPUT_PREFIX}"]`) !== null;
}

function statusGroups(
  scroll: ElementLike,
): Array<{ block: ElementLike; rows: ElementLike }> {
  const groups: Array<{ block: ElementLike; rows: ElementLike }> = [];
  for (const rows of Array.from(
    scroll.querySelectorAll(`[data-testid^="${STATUS_GROUP_ROWS_PREFIX}"]`),
  )) {
    if (rows.parentElement) groups.push({ block: rows.parentElement, rows });
  }
  return groups;
}

function statusGroupHasRevealPath(rows: ElementLike): boolean {
  return rows.querySelectorAll(
    `[data-testid^="${STATUS_GROUP_SHOW_MORE_PREFIX}"]`,
  ).length > 0;
}

function statusGroupIsCollapsed(block: ElementLike): boolean {
  const headers = Array.from(
    block.querySelectorAll(`[data-testid^="${STATUS_GROUP_PREFIX}"]`),
  ).filter((element) => {
    const testId = element.getAttribute("data-testid") ?? "";
    return (
      !testId.startsWith(STATUS_GROUP_ROWS_PREFIX) &&
      !testId.startsWith(STATUS_GROUP_SHOW_MORE_PREFIX)
    );
  });
  if (headers.some((header) => header.getAttribute("aria-expanded") === "false")) {
    return true;
  }
  return false;
}

function activeList(doc: DocumentLike): {
  mode: "project" | "status";
  scroll: ElementLike;
} | null {
  const projectScroll = doc.querySelector(
    `[data-testid="${PROJECT_LIST_SCROLL_ID}"]`,
  );
  if (projectScroll) return { mode: "project", scroll: projectScroll };

  const statusScroll = doc.querySelector(
    `[data-testid="${STATUS_LIST_SCROLL_ID}"]`,
  );
  return statusScroll ? { mode: "status", scroll: statusScroll } : null;
}

function projectValues(row: ElementLike): string[] {
  const key = (row.getAttribute("data-testid") ?? "").slice(PROJECT_ROW_PREFIX.length);
  const group = row.closest('[role="group"]');
  const name = group?.getAttribute("aria-label") ?? row.textContent ?? "";
  return [name, key];
}

function readableForeground(element: ElementLike, env: WebEnvironment): string {
  let current: ElementLike | null = element;
  while (current) {
    const match = env.computedBackground(current).match(
      /^rgba?\(\s*(\d+)\D+(\d+)\D+(\d+)(?:\D+([\d.]+))?\s*\)$/,
    );
    if (match && Number(match[4] ?? 1) > 0) {
      const luminance =
        (Number(match[1]) * 0.2126 + Number(match[2]) * 0.7152 + Number(match[3]) * 0.0722) / 255;
      return luminance < 0.5 ? "#a1a1aa" : "#71717a";
    }
    current = current.parentElement;
  }
  return "#71717a";
}

function addFocusRing(element: ElementLike): void {
  element.style.outline = "2px solid currentColor";
  element.style.outlineOffset = "1px";
}

function removeFocusRing(element: ElementLike): void {
  element.style.outline = "none";
  element.style.outlineOffset = "";
}

export function startWebSidebarProjectFilter(
  env: WebEnvironment = browserEnvironment(),
): () => void {
  const doc = env.document;
  const hidden = new Map<ElementLike, string>();
  const lastProjectByRow = new WeakMap<ElementLike, string>();
  let query = "";
  let frame: number | null = null;
  let disposed = false;
  let listContainer: ElementLike | null = null;
  let activeScroll: ElementLike | null = null;
  let activeMode: "project" | "status" | null = null;
  let input: InputLike | null = null;
  let clearButton: ButtonLike | null = null;
  let status: ElementLike | null = null;

  const restore = () => {
    for (const [group, display] of hidden) group.style.display = display;
    hidden.clear();
  };

  const apply = () => {
    if (disposed) return;
    restore();
    const hasQuery = hasProjectQuery(query);
    const current = activeList(doc);
    if (!current) {
      if (status) status.style.display = "none";
      return;
    }
    if (current.scroll !== activeScroll || current.mode !== activeMode) {
      schedule();
      return;
    }

    let matches = 0;
    const toHide = new Set<ElementLike>();
    if (current.mode === "project") {
      for (const { group, row } of projectGroups(current.scroll)) {
        if (matchesProject(query, projectValues(row))) matches++;
        else toHide.add(group);
      }
    } else {
      const rows = workspaceRows(current.scroll);
      const matchingRows = new Set<ElementLike>();
      for (const row of rows) {
        const projectName = workspaceProject(row, lastProjectByRow);
        if (
          !hasQuery ||
          (projectName !== null && matchesProject(query, [projectName])) ||
          (projectName === null && workspaceIsBeingRenamed(row))
        ) {
          matches++;
          matchingRows.add(row);
        } else {
          toHide.add(row);
        }
      }

      for (const { block, rows: groupRows } of statusGroups(current.scroll)) {
        const rowsInBlock = rows.filter((row) => {
          let ancestor: ElementLike | null = row;
          while (ancestor && ancestor !== groupRows) ancestor = ancestor.parentElement;
          return ancestor === groupRows;
        });
        if (
          rowsInBlock.length > 0 &&
          rowsInBlock.every((row) => !matchingRows.has(row)) &&
          !statusGroupHasRevealPath(groupRows) &&
          !statusGroupIsCollapsed(block)
        ) {
          toHide.add(block);
        }
      }
    }

    for (const element of toHide) {
      hidden.set(element, element.style.display ?? "");
      element.style.display = "none";
    }

    if (input?.parentElement) {
      const foreground = readableForeground(input.parentElement, env);
      input.style.color = foreground;
      input.style.WebkitTextFillColor = foreground;
      input.style.caretColor = foreground;
      if (clearButton) clearButton.style.color = foreground;
      if (status) status.style.color = foreground;
    }
    if (clearButton) clearButton.style.display = query ? "flex" : "none";
    if (status) status.style.display = hasQuery && matches === 0 ? "block" : "none";
  };

  const sidebarObserver = env.createObserver(() => schedule());

  const mount = () => {
    if (disposed) return;
    const list = activeList(doc);
    const projectListScroll = list?.scroll ?? null;
    const viewport = projectListScroll?.parentElement;
    const nextListContainer = viewport?.parentElement;
    if (!projectListScroll || !nextListContainer || !viewport) {
      doc.querySelector(`#${CONTAINER_ID}`)?.remove();
      doc.querySelector(`#${STATUS_ID}`)?.remove();
      sidebarObserver.disconnect();
      listContainer = null;
      activeScroll = null;
      activeMode = null;
      input = null;
      clearButton = null;
      status = null;
      restore();
      return;
    }

    if (
      listContainer !== nextListContainer ||
      activeScroll !== projectListScroll ||
      activeMode !== list?.mode
    ) {
      sidebarObserver.disconnect();
      listContainer = nextListContainer;
      activeScroll = projectListScroll;
      activeMode = list?.mode ?? null;
      sidebarObserver.observe(projectListScroll, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["aria-label", "aria-expanded"],
      });
    }

    const existing = doc.querySelector(`#${CONTAINER_ID}`);
    if (existing) {
      if (existing.parentElement === nextListContainer) return;
      existing.remove();
      doc.querySelector(`#${STATUS_ID}`)?.remove();
      input = null;
      clearButton = null;
      status = null;
    }

    const container = doc.createElement("div");
    container.setAttribute("id", CONTAINER_ID);
    Object.assign(container.style, {
      display: "flex",
      alignItems: "center",
      gap: "6px",
      margin: "0 12px 8px",
      boxSizing: "border-box",
      padding: "0 8px",
      height: "32px",
      border: "1px solid rgba(113, 113, 122, 0.35)",
      borderRadius: "7px",
      background: "rgba(127, 127, 127, 0.06)",
    });

    input = doc.createElement("input") as InputLike;
    input.type = "search";
    input.placeholder = "Filter projects…";
    input.value = query;
    input.setAttribute("aria-label", "Filter sidebar projects");
    Object.assign(input.style, {
      flex: "1",
      minWidth: "0",
      height: "100%",
      border: "0",
      background: "transparent",
      color: "inherit",
      font: "inherit",
      fontSize: "13px",
      appearance: "none",
      borderRadius: "5px",
    });
    input.onfocus = () => addFocusRing(input as InputLike);
    input.onblur = () => removeFocusRing(input as InputLike);
    input.oninput = () => {
      query = input?.value ?? "";
      apply();
    };
    input.onkeydown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      query = "";
      if (input) input.value = "";
      apply();
    };

    clearButton = doc.createElement("button") as ButtonLike;
    clearButton.type = "button";
    clearButton.textContent = "×";
    clearButton.title = "Clear project filter";
    clearButton.setAttribute("aria-label", "Clear project filter");
    Object.assign(clearButton.style, {
      display: query ? "flex" : "none",
      alignItems: "center",
      justifyContent: "center",
      width: "22px",
      height: "22px",
      padding: "0",
      border: "0",
      borderRadius: "5px",
      background: "transparent",
      color: "inherit",
      cursor: "pointer",
      fontSize: "18px",
    });
    clearButton.onfocus = () => addFocusRing(clearButton as ButtonLike);
    clearButton.onblur = () => removeFocusRing(clearButton as ButtonLike);
    clearButton.onclick = () => {
      query = "";
      if (input) {
        input.value = "";
        input.focus();
      }
      apply();
    };

    status = doc.createElement("div");
    status.setAttribute("id", STATUS_ID);
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.textContent = "No matching projects";
    Object.assign(status.style, {
      display: "none",
      margin: "0 16px 8px",
      fontSize: "12px",
    });

    container.appendChild(input);
    container.appendChild(clearButton);
    nextListContainer.insertBefore(container, viewport);
    nextListContainer.insertBefore(status, viewport);
  };

  const schedule = () => {
    if (disposed || frame !== null) return;
    frame = env.requestFrame(() => {
      frame = null;
      if (disposed) return;
      mount();
      apply();
    });
  };

  const bodyObserver = env.createObserver(() => {
    const list = activeList(doc);
    const nextListContainer = list?.scroll.parentElement?.parentElement ?? null;
    if (
      (list?.scroll ?? null) !== activeScroll ||
      (list?.mode ?? null) !== activeMode ||
      nextListContainer !== listContainer
    ) {
      schedule();
    }
  });
  bodyObserver.observe(doc.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-testid"],
  });
  mount();
  apply();

  return () => {
    disposed = true;
    if (frame !== null) env.cancelFrame(frame);
    frame = null;
    bodyObserver.disconnect();
    sidebarObserver.disconnect();
    restore();
    doc.querySelector(`#${CONTAINER_ID}`)?.remove();
    doc.querySelector(`#${STATUS_ID}`)?.remove();
    listContainer = null;
    activeScroll = null;
    activeMode = null;
    input = null;
    clearButton = null;
    status = null;
  };
}
