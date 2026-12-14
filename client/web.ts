import { hasProjectQuery, matchesProject } from "../shared/filter.ts";

export interface ElementLike {
  readonly parentElement: ElementLike | null;
  readonly isConnected: boolean;
  readonly children: ArrayLike<ElementLike>;
  textContent: string | null;
  title: string;
  style: Record<string, string>;
  onclick: (() => void) | null;
  onfocus: (() => void) | null;
  onblur: ((event?: { relatedTarget: ElementLike | null }) => void) | null;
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
  focus(): void;
}

interface DocumentLike {
  readonly body: ElementLike;
  readonly activeElement: ElementLike | null;
  readonly defaultView: WindowLike | null;
  createElement(tag: string): ElementLike;
  addEventListener(type: string, listener: (event: Event) => void, options?: boolean): void;
  removeEventListener(type: string, listener: (event: Event) => void, options?: boolean): void;
  querySelector(selector: string): ElementLike | null;
  querySelectorAll(selector: string): ArrayLike<ElementLike>;
}

interface WindowLike {
  addEventListener(type: "blur", listener: () => void): void;
  removeEventListener(type: "blur", listener: () => void): void;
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

interface MutationRecordLike {
  removedNodes: ArrayLike<ElementLike>;
}

export interface WebEnvironment {
  document: DocumentLike;
  createObserver(callback: (records?: ArrayLike<MutationRecordLike>) => void): ObserverLike;
  requestFrame(callback: () => void): number;
  cancelFrame(id: number): void;
  computedBackground(element: ElementLike): string;
}

declare const document: DocumentLike;
declare class MutationObserver {
  constructor(callback: (records?: ArrayLike<MutationRecordLike>) => void);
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
const ACTIVE_FILTER_KEY = "__paseo_sidebar_project_filter_controller__";

interface SharedFilterInstance {
  references: number;
  dispose(): void;
}

type CoordinatedDocument = DocumentLike & {
  [ACTIVE_FILTER_KEY]?: SharedFilterInstance;
};

function activeFilter(doc: DocumentLike): SharedFilterInstance | undefined {
  return (doc as CoordinatedDocument)[ACTIVE_FILTER_KEY];
}

function acquireFilter(doc: DocumentLike, instance: SharedFilterInstance): () => void {
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (activeFilter(doc) !== instance) return;
    instance.references--;
    if (instance.references > 0) return;
    delete (doc as CoordinatedDocument)[ACTIVE_FILTER_KEY];
    instance.dispose();
  };
}

function removeAll(doc: DocumentLike, id: string): void {
  for (const element of Array.from(doc.querySelectorAll(`#${id}`))) element.remove();
}

function removeAllByLabel(doc: DocumentLike, label: string): void {
  for (const element of Array.from(doc.querySelectorAll(`[aria-label="${label}"]`))) {
    element.remove();
  }
}

function browserEnvironment(): WebEnvironment {
  return {
    document,
    createObserver: (callback) => new MutationObserver(callback),
    requestFrame: (callback) => requestAnimationFrame(callback),
    cancelFrame: (id) => cancelAnimationFrame(id),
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
  const isUsableScroll = (scroll: ElementLike) => {
    const viewport = scroll.parentElement;
    const container = viewport?.parentElement;
    return (
      scroll.isConnected &&
      viewport !== null &&
      viewport !== doc.body &&
      container !== null &&
      container !== doc.body
    );
  };

  const projectScroll = Array.from(
    doc.querySelectorAll(`[data-testid="${PROJECT_LIST_SCROLL_ID}"]`),
  ).find(isUsableScroll);
  if (projectScroll) {
    return { mode: "project", scroll: projectScroll };
  }

  const statusScroll = Array.from(
    doc.querySelectorAll(`[data-testid="${STATUS_LIST_SCROLL_ID}"]`),
  ).find(isUsableScroll);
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
  const running = activeFilter(doc);
  if (running) {
    running.references++;
    return acquireFilter(doc, running);
  }

  const hidden = new Map<ElementLike, string>();
  const lastProjectByRow = new WeakMap<ElementLike, string>();
  let query = "";
  let frame: number | null = null;
  let disposed = false;
  let listContainer: ElementLike | null = null;
  let activeScroll: ElementLike | null = null;
  let activeMode: "project" | "status" | null = null;
  let filterContainer: ElementLike | null = null;
  let input: InputLike | null = null;
  let clearButton: ButtonLike | null = null;
  let status: ElementLike | null = null;
  let focusIntent: InputLike | ButtonLike | null = null;
  let observedFocusRelocation = false;

  const restore = () => {
    for (const [group, display] of hidden) group.style.display = display;
    hidden.clear();
  };

  const removeControls = () => {
    input?.remove();
    clearButton?.remove();
    filterContainer?.remove();
    status?.remove();
    removeAll(doc, CONTAINER_ID);
    removeAll(doc, STATUS_ID);
    removeAllByLabel(doc, "Filter sidebar projects");
    removeAllByLabel(doc, "Clear project filter");
  };

  const clearFocusIntentOutsideFilter = (event: Event) => {
    const target = (event as unknown as { target?: ElementLike | null }).target ?? null;
    if (!target?.closest(`#${CONTAINER_ID}`)) {
      focusIntent = null;
      observedFocusRelocation = false;
    }
  };
  doc.addEventListener("pointerdown", clearFocusIntentOutsideFilter, true);
  doc.addEventListener("focusin", clearFocusIntentOutsideFilter, true);
  const clearFocusIntentOnDocumentFocus = (event: Event) => {
    if (((event as unknown as { target?: unknown }).target) === doc) {
      focusIntent = null;
      observedFocusRelocation = false;
    }
  };
  doc.addEventListener("focus", clearFocusIntentOnDocumentFocus, true);
  const clearFocusIntentOnWindowBlur = () => {
    focusIntent = null;
    observedFocusRelocation = false;
  };
  doc.defaultView?.addEventListener("blur", clearFocusIntentOnWindowBlur);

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

  const makeInput = (): InputLike => {
    const nextInput = doc.createElement("input") as InputLike;
    nextInput.type = "search";
    nextInput.placeholder = "Filter projects…";
    nextInput.value = query;
    nextInput.setAttribute("aria-label", "Filter sidebar projects");
    Object.assign(nextInput.style, {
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
    nextInput.onfocus = () => {
      focusIntent = nextInput;
      addFocusRing(nextInput);
    };
    nextInput.onblur = (event) => {
      removeFocusRing(nextInput);
      const activeElement = doc.activeElement;
      if (
        (event?.relatedTarget && event.relatedTarget !== doc.body) ||
        activeElement !== null &&
        activeElement !== doc.body &&
        activeElement !== nextInput &&
        activeElement !== clearButton
      ) {
        focusIntent = null;
      } else if (
        focusIntent === nextInput &&
        (activeElement === doc.body || activeElement === null)
      ) {
        schedule();
      }
    };
    nextInput.oninput = () => {
      query = input?.value ?? "";
      apply();
    };
    nextInput.onkeydown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      query = "";
      if (input) input.value = "";
      apply();
    };
    return nextInput;
  };

  const makeClearButton = (): ButtonLike => {
    const nextButton = doc.createElement("button") as ButtonLike;
    nextButton.type = "button";
    nextButton.textContent = "×";
    nextButton.title = "Clear project filter";
    nextButton.setAttribute("aria-label", "Clear project filter");
    Object.assign(nextButton.style, {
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
    nextButton.onfocus = () => {
      focusIntent = nextButton;
      addFocusRing(nextButton);
    };
    nextButton.onblur = (event) => {
      removeFocusRing(nextButton);
      const activeElement = doc.activeElement;
      if (
        (event?.relatedTarget && event.relatedTarget !== doc.body) ||
        activeElement !== null &&
        activeElement !== doc.body &&
        activeElement !== input &&
        activeElement !== nextButton
      ) {
        focusIntent = null;
      } else if (
        focusIntent === nextButton &&
        (activeElement === doc.body || activeElement === null)
      ) {
        schedule();
      }
    };
    nextButton.onclick = () => {
      query = "";
      if (input) {
        input.value = "";
        input.focus();
      }
      apply();
    };
    return nextButton;
  };

  const makeStatus = (): ElementLike => {
    const nextStatus = doc.createElement("div");
    nextStatus.setAttribute("id", STATUS_ID);
    nextStatus.setAttribute("role", "status");
    nextStatus.setAttribute("aria-live", "polite");
    nextStatus.textContent = "No matching projects";
    Object.assign(nextStatus.style, {
      display: "none",
      margin: "0 16px 8px",
      fontSize: "12px",
    });
    return nextStatus;
  };

  const controlsAreHealthy = (container: ElementLike, viewport: ElementLike): boolean => {
    const filters = Array.from(doc.querySelectorAll(`#${CONTAINER_ID}`));
    const statuses = Array.from(doc.querySelectorAll(`#${STATUS_ID}`));
    if (filters.length !== 1 || statuses.length !== 1) return false;
    const currentFilter = filters[0];
    const currentStatus = statuses[0];
    const inputs = Array.from(doc.querySelectorAll('[aria-label="Filter sidebar projects"]'));
    const clearButtons = Array.from(doc.querySelectorAll('[aria-label="Clear project filter"]'));
    const filterChildren = Array.from(currentFilter.children);
    if (
      !currentFilter.isConnected ||
      !currentStatus.isConnected ||
      currentFilter !== filterContainer ||
      currentStatus !== status ||
      currentFilter.parentElement !== container ||
      currentStatus.parentElement !== container ||
      input?.parentElement !== currentFilter ||
      clearButton?.parentElement !== currentFilter ||
      inputs.length !== 1 ||
      inputs[0] !== input ||
      clearButtons.length !== 1 ||
      clearButtons[0] !== clearButton ||
      filterChildren[0] !== input ||
      filterChildren[1] !== clearButton
    ) {
      return false;
    }
    const children = Array.from(container.children);
    const filterIndex = children.indexOf(currentFilter);
    const statusIndex = children.indexOf(currentStatus);
    const viewportIndex = children.indexOf(viewport);
    return filterIndex >= 0 && statusIndex === filterIndex + 1 && viewportIndex === statusIndex + 1;
  };

  const mount = () => {
    if (disposed) return;
    const focusRelocationWasObserved = observedFocusRelocation;
    observedFocusRelocation = false;
    const activeElement = doc.activeElement;
    const focusedControl = activeElement === input
      ? input
      : activeElement === clearButton
        ? clearButton
        : null;
    if (
      activeElement !== null &&
      activeElement !== doc.body &&
      activeElement !== input &&
      activeElement !== clearButton
    ) {
      focusIntent = null;
    }
    const focusTarget = focusedControl ?? (
      activeElement === doc.body || activeElement === null ? focusIntent : null
    );
    const list = activeList(doc);
    const projectListScroll = list?.scroll ?? null;
    const viewport = projectListScroll?.parentElement;
    const nextListContainer = viewport?.parentElement;
    if (!projectListScroll || !nextListContainer || !viewport) {
      if (!focusedControl && !focusRelocationWasObserved) focusIntent = null;
      removeControls();
      observedFocusRelocation = focusRelocationWasObserved || focusedControl !== null;
      sidebarObserver.disconnect();
      listContainer = null;
      activeScroll = null;
      activeMode = null;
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

    const filterCandidates = Array.from(doc.querySelectorAll(`#${CONTAINER_ID}`));
    const statusCandidates = Array.from(doc.querySelectorAll(`#${STATUS_ID}`));
    let container = filterContainer?.isConnected ? filterContainer : null;
    let nextStatus = status?.isConnected ? status : null;
    if (!container) filterContainer?.remove();
    if (!nextStatus) status?.remove();

    for (const candidate of filterCandidates) {
      if (candidate !== container) candidate.remove();
    }
    for (const candidate of statusCandidates) {
      if (candidate !== nextStatus) candidate.remove();
    }

    if (!container) {
      container = doc.createElement("div");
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
    }
    filterContainer = container;

    const ownedInput = input;
    const unownedInputs = Array.from(doc.querySelectorAll('[aria-label="Filter sidebar projects"]'));
    for (const candidate of unownedInputs) {
      if (candidate !== ownedInput) candidate.remove();
    }
    input = ownedInput ?? makeInput();

    const ownedClearButton = clearButton;
    const unownedClearButtons = Array.from(doc.querySelectorAll('[aria-label="Clear project filter"]'));
    for (const candidate of unownedClearButtons) {
      if (candidate !== ownedClearButton) candidate.remove();
    }
    clearButton = ownedClearButton ?? makeClearButton();

    const childrenBeforeInsert = Array.from(container.children);
    if (childrenBeforeInsert.indexOf(input) < 0) container.insertBefore(input, childrenBeforeInsert[0] ?? null);
    const childrenBeforeClear = Array.from(container.children);
    if (childrenBeforeClear.indexOf(clearButton) < 0) container.appendChild(clearButton);
    const children = Array.from(container.children);
    if (children[0] !== input) container.insertBefore(input, children[0] ?? null);
    if (Array.from(container.children)[1] !== clearButton) {
      container.insertBefore(clearButton, Array.from(container.children)[1] ?? null);
    }

    status = nextStatus ?? makeStatus();
    let containerChildren = Array.from(nextListContainer.children);
    if (
      status.parentElement !== nextListContainer ||
      containerChildren.indexOf(status) !== containerChildren.indexOf(viewport) - 1
    ) {
      nextListContainer.insertBefore(status, viewport);
    }
    containerChildren = Array.from(nextListContainer.children);
    if (
      container.parentElement !== nextListContainer ||
      containerChildren.indexOf(container) !== containerChildren.indexOf(status) - 1
    ) {
      nextListContainer.insertBefore(container, status);
    }
    if (
      focusTarget &&
      focusTarget.isConnected &&
      (doc.activeElement === doc.body || doc.activeElement === null) &&
      (focusedControl !== null || focusRelocationWasObserved)
    ) {
      focusTarget.focus();
    } else if (
      focusTarget &&
      (doc.activeElement === doc.body || doc.activeElement === null) &&
      (!focusTarget.isConnected || !focusRelocationWasObserved)
    ) {
      focusIntent = null;
    } else if (
      doc.activeElement !== null &&
      doc.activeElement !== doc.body &&
      doc.activeElement !== input &&
      doc.activeElement !== clearButton
    ) {
      focusIntent = null;
    }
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

  const bodyObserver = env.createObserver((records) => {
    if (focusIntent && doc.activeElement !== focusIntent && records) {
      for (const record of Array.from(records)) {
        for (const removed of Array.from(record.removedNodes)) {
          let current: ElementLike | null = focusIntent;
          while (current && current !== removed) current = current.parentElement;
          if (current === removed) {
            observedFocusRelocation = true;
            break;
          }
        }
        if (observedFocusRelocation) break;
      }
    }
    const list = activeList(doc);
    const nextListContainer = list?.scroll.parentElement?.parentElement ?? null;
    const activeListChanged =
      (list?.scroll ?? null) !== activeScroll ||
      (list?.mode ?? null) !== activeMode ||
      nextListContainer !== listContainer;
    const missingListNeedsCleanup = !list && (
      activeScroll !== null ||
      listContainer !== null ||
      doc.querySelectorAll(`#${CONTAINER_ID}`).length > 0 ||
      doc.querySelectorAll(`#${STATUS_ID}`).length > 0 ||
      doc.querySelectorAll('[aria-label="Filter sidebar projects"]').length > 0 ||
      doc.querySelectorAll('[aria-label="Clear project filter"]').length > 0
    );
    const activeListNeedsRepair = Boolean(
      list &&
      nextListContainer &&
      list.scroll.parentElement &&
      !controlsAreHealthy(nextListContainer, list.scroll.parentElement)
    );
    if (
      activeListChanged ||
      missingListNeedsCleanup ||
      activeListNeedsRepair ||
      (list !== null && observedFocusRelocation)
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

  const dispose = () => {
    disposed = true;
    if (frame !== null) env.cancelFrame(frame);
    frame = null;
    doc.removeEventListener("pointerdown", clearFocusIntentOutsideFilter, true);
    doc.removeEventListener("focusin", clearFocusIntentOutsideFilter, true);
    doc.removeEventListener("focus", clearFocusIntentOnDocumentFocus, true);
    doc.defaultView?.removeEventListener("blur", clearFocusIntentOnWindowBlur);
    bodyObserver.disconnect();
    sidebarObserver.disconnect();
    restore();
    removeControls();
    focusIntent = null;
    observedFocusRelocation = false;
    listContainer = null;
    activeScroll = null;
    activeMode = null;
    filterContainer = null;
    input = null;
    clearButton = null;
    status = null;
  };
  const instance = { references: 1, dispose };
  (doc as CoordinatedDocument)[ACTIVE_FILTER_KEY] = instance;
  return acquireFilter(doc, instance);
}
