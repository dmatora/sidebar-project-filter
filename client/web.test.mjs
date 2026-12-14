import assert from "node:assert/strict";
import test from "node:test";
import { startWebSidebarProjectFilter } from "./web.ts";

class FakeElement {
  constructor(tag, document) {
    this.tag = tag;
    this.document = document;
    this.parentElement = null;
    this.children = [];
    this.attributes = new Map();
    this.style = {};
    this.textContent = null;
    this.title = "";
    this.onclick = null;
    this.onfocus = null;
    this.onblur = null;
    this.oninput = null;
    this.onkeydown = null;
    this.value = "";
    this.placeholder = "";
    this.type = "";
    this.focused = false;
  }

  get isConnected() {
    let current = this;
    while (current) {
      if (current === this.document.body) return true;
      current = current.parentElement;
    }
    return false;
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector) {
    return descendants(this).slice(1).filter((element) => matchesSelector(element, selector));
  }

  setAttribute(name, value) {
    this.attributes.set(name, value);
  }

  closest(selector) {
    let current = this;
    while (current) {
      if (matchesSelector(current, selector)) return current;
      current = current.parentElement;
    }
    return null;
  }

  appendChild(node) {
    this.insertBefore(node, null);
  }

  insertBefore(node, reference) {
    node.remove();
    node.parentElement = this;
    const index = reference ? this.children.indexOf(reference) : -1;
    if (index < 0) this.children.push(node);
    else this.children.splice(index, 0, node);
  }

  remove() {
    if (!this.parentElement) return;
    const index = this.parentElement.children.indexOf(this);
    if (index >= 0) this.parentElement.children.splice(index, 1);
    this.parentElement = null;
  }

  focus() {
    this.focused = true;
    this.onfocus?.();
  }
}

function matchesSelector(element, selector) {
  if (selector.startsWith("#")) return element.getAttribute("id") === selector.slice(1);
  const prefix = selector.match(/^\[([^=]+)\^="([^"]+)"\]$/);
  if (prefix) return (element.getAttribute(prefix[1]) ?? "").startsWith(prefix[2]);
  const exact = selector.match(/^\[([^=]+)="([^"]+)"\]$/);
  if (exact) return element.getAttribute(exact[1]) === exact[2];
  return false;
}

function descendants(root) {
  return [root, ...root.children.flatMap(descendants)];
}

function createProjectList(document, name = "Payments") {
  const navigation = document.createElement("nav");
  const viewport = document.createElement("div");
  const projectListScroll = document.createElement("div");
  projectListScroll.setAttribute("data-testid", "sidebar-project-workspace-list-scroll");
  const scrollContent = document.createElement("div");
  projectListScroll.appendChild(scrollContent);
  viewport.appendChild(projectListScroll);
  navigation.appendChild(viewport);

  const project = document.createElement("section");
  project.setAttribute("role", "group");
  project.setAttribute("aria-label", name);
  project.style.display = "flex";
  const projectRow = document.createElement("button");
  projectRow.setAttribute("data-testid", `sidebar-project-row-/repos/${name.toLowerCase()}`);
  project.appendChild(projectRow);
  scrollContent.appendChild(project);

  return { navigation, viewport, projectListScroll, project };
}

function createStatusList(document) {
  const navigation = document.createElement("nav");
  const viewport = document.createElement("div");
  const statusListScroll = document.createElement("div");
  statusListScroll.setAttribute("data-testid", "sidebar-status-list-scroll");
  const scrollContent = document.createElement("div");
  statusListScroll.appendChild(scrollContent);
  viewport.appendChild(statusListScroll);
  navigation.appendChild(viewport);
  return { navigation, viewport, statusListScroll, scrollContent };
}

function createWorkspaceRow(document, { key, title, project, ariaLabel }) {
  const row = document.createElement("button");
  row.setAttribute("data-testid", `sidebar-workspace-row-${key}`);
  if (ariaLabel) row.setAttribute("aria-label", ariaLabel);
  if (project !== undefined) {
    const projectLabel = document.createElement("span");
    projectLabel.setAttribute("data-testid", "sidebar-workspace-project");
    projectLabel.textContent = project;
    row.appendChild(projectLabel);
  }
  const titleLabel = document.createElement("span");
  titleLabel.setAttribute("data-testid", `sidebar-workspace-title-${key}`);
  titleLabel.textContent = title;
  row.appendChild(titleLabel);
  return row;
}

function createRenameInput(document, key) {
  const input = document.createElement("input");
  input.setAttribute("data-testid", `sidebar-workspace-rename-input-${key}`);
  return input;
}

function createStatusGroup(document, id, rows, { showMore = false, expanded = true } = {}) {
  const block = document.createElement("section");
  const header = document.createElement("button");
  header.setAttribute("data-testid", `sidebar-status-group-${id}`);
  header.setAttribute("aria-expanded", String(expanded));
  block.appendChild(header);

  const rowsWrapper = document.createElement("div");
  rowsWrapper.setAttribute("data-testid", `sidebar-status-group-rows-${id}`);
  rows.forEach((row) => rowsWrapper.appendChild(row));
  let showMoreButton = null;
  if (showMore) {
    showMoreButton = document.createElement("button");
    showMoreButton.setAttribute("data-testid", `sidebar-status-group-show-more-${id}`);
    rowsWrapper.appendChild(showMoreButton);
  }
  block.appendChild(rowsWrapper);
  return { block, header, rowsWrapper, showMoreButton };
}

function createFixture() {
  const document = {};
  document.body = new FakeElement("body", document);
  document.createElement = (tag) => new FakeElement(tag, document);
  document.querySelectorAll = (selector) =>
    descendants(document.body).filter((element) => matchesSelector(element, selector));
  document.querySelector = (selector) => document.querySelectorAll(selector)[0] ?? null;

  const titleBarActions = document.createElement("div");
  document.body.appendChild(titleBarActions);
  const newWorkspaceRow = document.createElement("div");
  const newWorkspace = document.createElement("button");
  newWorkspace.setAttribute("data-testid", "sidebar-global-new-workspace");
  newWorkspaceRow.appendChild(newWorkspace);
  titleBarActions.appendChild(newWorkspaceRow);

  const projectList = createProjectList(document);
  document.body.appendChild(projectList.navigation);

  const observers = [];
  let nextFrame = 1;
  const frames = new Map();
  const env = {
    document,
    createObserver(callback) {
      const observer = {
        callback,
        target: null,
        options: null,
        disconnected: false,
        observe(target, options) {
          this.target = target;
          this.options = options;
          this.disconnected = false;
        },
        disconnect() {
          this.disconnected = true;
          this.target = null;
        },
        trigger() {
          if (!this.disconnected) this.callback();
        },
      };
      observers.push(observer);
      return observer;
    },
    requestFrame(callback) {
      const id = nextFrame++;
      frames.set(id, callback);
      return id;
    },
    cancelFrame(id) {
      frames.delete(id);
    },
    computedBackground() {
      return "rgb(255, 255, 255)";
    },
  };

  return {
    document,
    env,
    ...projectList,
    titleBarActions,
    observers,
    frames,
    flushFrames() {
      const queued = [...frames.values()];
      frames.clear();
      queued.forEach((callback) => callback());
    },
  };
}

test("the filter sits above the project list, outside titlebar actions", () => {
  const fixture = createFixture();
  const cleanup = startWebSidebarProjectFilter(fixture.env);
  const filter = fixture.document.querySelector("#paseo-sidebar-project-filter");
  const status = fixture.document.querySelector("#paseo-sidebar-project-filter-status");

  assert.equal(filter.parentElement, fixture.navigation);
  assert.equal(fixture.navigation.children[0], filter);
  assert.equal(fixture.navigation.children[1], status);
  assert.equal(fixture.navigation.children[2], fixture.viewport);
  assert.equal(fixture.titleBarActions.children.length, 1);
  const sidebarObserver = fixture.observers.find(
    (observer) => observer.target === fixture.projectListScroll,
  );
  assert.deepEqual(sidebarObserver.options.attributeFilter, ["aria-label", "aria-expanded"]);
  assert.equal(sidebarObserver.options.characterData, true);

  cleanup();
});

test("cleanup cancels queued work and restores the exact display value", () => {
  const fixture = createFixture();
  const cleanup = startWebSidebarProjectFilter(fixture.env);
  const input = fixture.document.querySelector("#paseo-sidebar-project-filter").children[0];

  input.value = "missing";
  input.oninput();
  assert.equal(fixture.project.style.display, "none");
  assert.equal(
    fixture.document.querySelector("#paseo-sidebar-project-filter-status").style.display,
    "block",
  );

  const sidebarObserver = fixture.observers.find(
    (observer) => observer.target === fixture.projectListScroll,
  );
  sidebarObserver.trigger();
  assert.equal(fixture.frames.size, 1);

  cleanup();
  fixture.flushFrames();

  assert.equal(fixture.project.style.display, "flex");
  assert.equal(fixture.document.querySelector("#paseo-sidebar-project-filter"), null);
  assert.equal(fixture.document.querySelector("#paseo-sidebar-project-filter-status"), null);
});

test("unrelated body mutations do not schedule a sidebar rescan", () => {
  const fixture = createFixture();
  const cleanup = startWebSidebarProjectFilter(fixture.env);
  const bodyObserver = fixture.observers.find(
    (observer) => observer.target === fixture.document.body,
  );
  const sidebarObserver = fixture.observers.find(
    (observer) => observer.target === fixture.projectListScroll,
  );

  bodyObserver.trigger();
  assert.equal(fixture.frames.size, 0);

  sidebarObserver.trigger();
  assert.equal(fixture.frames.size, 1);

  cleanup();
});

test("body mutations without a project list do not keep scheduling rescans", () => {
  const fixture = createFixture();
  const cleanup = startWebSidebarProjectFilter(fixture.env);
  const bodyObserver = fixture.observers.find(
    (observer) => observer.target === fixture.document.body,
  );

  fixture.navigation.remove();
  bodyObserver.trigger();
  fixture.flushFrames();
  assert.equal(fixture.document.querySelector("#paseo-sidebar-project-filter"), null);

  bodyObserver.trigger();
  assert.equal(fixture.frames.size, 0);

  cleanup();
});

test("the filter remounts once when Paseo replaces the sidebar", () => {
  const fixture = createFixture();
  const cleanup = startWebSidebarProjectFilter(fixture.env);
  const bodyObserver = fixture.observers.find(
    (observer) => observer.target === fixture.document.body,
  );
  const input = fixture.document.querySelector("#paseo-sidebar-project-filter").children[0];

  input.value = "bill";
  input.oninput();
  assert.equal(fixture.project.style.display, "none");

  fixture.navigation.remove();
  const replacement = createProjectList(fixture.document, "Billing");
  fixture.document.body.appendChild(replacement.navigation);

  bodyObserver.trigger();
  fixture.flushFrames();

  const filter = fixture.document.querySelector("#paseo-sidebar-project-filter");
  assert.equal(filter.parentElement, replacement.navigation);
  assert.equal(filter.children[0].value, "bill");
  assert.equal(replacement.project.style.display, "flex");
  assert.equal(
    fixture.document.querySelectorAll("#paseo-sidebar-project-filter").length,
    1,
  );

  const unrelatedProject = fixture.document.createElement("section");
  unrelatedProject.setAttribute("role", "group");
  unrelatedProject.setAttribute("aria-label", "Hardware");
  unrelatedProject.style.display = "grid";
  const unrelatedRow = fixture.document.createElement("button");
  unrelatedRow.setAttribute("data-testid", "sidebar-project-row-/repos/hardware");
  unrelatedProject.appendChild(unrelatedRow);
  replacement.projectListScroll.children[0].appendChild(unrelatedProject);

  const sidebarObserver = fixture.observers.find(
    (observer) => observer.target === replacement.projectListScroll,
  );
  sidebarObserver.trigger();
  fixture.flushFrames();
  assert.equal(unrelatedProject.style.display, "none");

  cleanup();
});

test("status mode filters project identity for every rendered workspace preview", () => {
  const fixture = createFixture();
  const statusList = createStatusList(fixture.document);
  fixture.navigation.remove();
  fixture.document.body.appendChild(statusList.navigation);

  const projectMatch = createWorkspaceRow(fixture.document, {
    key: "opaque-1",
    project: "Payments",
    title: "Overview",
    ariaLabel: "Payments, Overview",
  });
  const fallbackMatch = createWorkspaceRow(fixture.document, {
    key: "opaque-2",
    title: "Overview",
    ariaLabel: "North, America, Overview",
  });
  const fallbackWithSuffix = createWorkspaceRow(fixture.document, {
    key: "opaque-3",
    title: "main",
    ariaLabel: "Payments, Internal, main, local host",
  });
  const repeatedTitle = createWorkspaceRow(fixture.document, {
    key: "opaque-4",
    title: "main",
    ariaLabel: "Operations, main, main",
  });
  const suffixCandidate = createWorkspaceRow(fixture.document, {
    key: "opaque-7",
    title: "main",
    ariaLabel: "Operations, mainframe, main, local host",
  });
  const updatedByText = createWorkspaceRow(fixture.document, {
    key: "opaque-5",
    project: "Other",
    title: "Task",
    ariaLabel: "Other, Task",
  });
  updatedByText.style.display = "inline-flex";
  const updatedByAria = createWorkspaceRow(fixture.document, {
    key: "opaque-6",
    title: "main",
    ariaLabel: "Other, main, local host",
  });
  updatedByAria.style.display = "grid";
  const titleOnlyMatch = createWorkspaceRow(fixture.document, {
    key: "payments",
    project: "Operations",
    title: "Payments roadmap",
    ariaLabel: "Operations, Payments roadmap",
  });
  const pinned = createWorkspaceRow(fixture.document, {
    key: "pinned-preview",
    project: "Operations",
    title: "Pinned workspace",
    ariaLabel: "Operations, Pinned workspace",
  });
  pinned.style.display = "inline-flex";
  statusList.scrollContent.appendChild(pinned);
  const outsideScroll = createWorkspaceRow(fixture.document, {
    key: "outside-scroll",
    project: "Other",
    title: "Outside preview",
    ariaLabel: "Other, Outside preview",
  });
  outsideScroll.style.display = "grid";
  fixture.document.body.appendChild(outsideScroll);
  const group = createStatusGroup(fixture.document, "todo", [
    projectMatch,
    fallbackMatch,
    fallbackWithSuffix,
    repeatedTitle,
    suffixCandidate,
    updatedByText,
    updatedByAria,
    titleOnlyMatch,
  ]);
  statusList.scrollContent.appendChild(group.block);

  const cleanup = startWebSidebarProjectFilter(fixture.env);
  const filter = fixture.document.querySelector("#paseo-sidebar-project-filter");
  const emptyState = fixture.document.querySelector("#paseo-sidebar-project-filter-status");
  const input = filter.children[0];
  input.value = "northamerica";
  input.oninput();

  assert.equal(filter.parentElement, statusList.navigation);
  assert.equal(emptyState.parentElement, statusList.navigation);
  assert.equal(statusList.navigation.children[0], filter);
  assert.equal(statusList.navigation.children[1], emptyState);
  assert.equal(statusList.navigation.children[2], statusList.viewport);
  assert.equal(fixture.titleBarActions.children.length, 1);
  assert.equal(pinned.style.display, "none");
  assert.equal(outsideScroll.style.display, "grid");
  assert.equal(projectMatch.style.display, "none");
  assert.notEqual(fallbackMatch.style.display, "none");
  assert.equal(fallbackWithSuffix.style.display, "none");
  assert.equal(repeatedTitle.style.display, "none");
  assert.equal(suffixCandidate.style.display, "none");
  assert.equal(updatedByText.style.display, "none");
  assert.equal(updatedByAria.style.display, "none");
  assert.equal(titleOnlyMatch.style.display, "none");
  assert.notEqual(group.block.style.display, "none");

  input.value = "operationsmain";
  input.oninput();
  assert.notEqual(repeatedTitle.style.display, "none");

  input.value = "northamerica";
  input.oninput();
  updatedByText.querySelector('[data-testid="sidebar-workspace-project"]').textContent = "North America";
  updatedByAria.setAttribute("aria-label", "North America, main, local host");
  const sidebarObserver = fixture.observers.find(
    (observer) => observer.target === statusList.statusListScroll,
  );
  sidebarObserver.trigger();
  fixture.flushFrames();
  assert.notEqual(updatedByText.style.display, "none");
  assert.equal(updatedByText.style.display, "inline-flex");
  assert.notEqual(updatedByAria.style.display, "none");
  assert.equal(updatedByAria.style.display, "grid");

  input.value = "paymentsinternal";
  input.oninput();
  assert.equal(projectMatch.style.display, "none");
  assert.equal(fallbackMatch.style.display, "none");
  assert.notEqual(fallbackWithSuffix.style.display, "none");
  assert.equal(titleOnlyMatch.style.display, "none");
  assert.equal(pinned.style.display, "none");

  input.value = "operationsmainframe";
  input.oninput();
  assert.notEqual(suffixCandidate.style.display, "none");

  input.value = "operations";
  input.oninput();
  assert.notEqual(repeatedTitle.style.display, "none");
  assert.notEqual(suffixCandidate.style.display, "none");

  input.value = "main";
  input.oninput();
  assert.equal(fallbackWithSuffix.style.display, "none");
  // The repeated title is ambiguous; by policy the longest project prefix wins.
  assert.notEqual(repeatedTitle.style.display, "none");
  assert.notEqual(suffixCandidate.style.display, "none");
  assert.equal(titleOnlyMatch.style.display, "none");

  input.value = "no-such-project";
  input.oninput();
  assert.equal(group.block.style.display, "none");
  assert.equal(
    fixture.document.querySelector("#paseo-sidebar-project-filter-status").style.display,
    "block",
  );

  cleanup();
  assert.equal(projectMatch.style.display, "");
  assert.equal(fallbackMatch.style.display, "");
  assert.equal(fallbackWithSuffix.style.display, "");
  assert.equal(repeatedTitle.style.display, "");
  assert.equal(suffixCandidate.style.display, "");
  assert.equal(titleOnlyMatch.style.display, "");
  assert.equal(updatedByText.style.display, "inline-flex");
  assert.equal(updatedByAria.style.display, "grid");
  assert.equal(pinned.style.display, "inline-flex");
});

test("inline rename keeps cached and unknown workspace rows reachable", () => {
  const fixture = createFixture();
  fixture.navigation.remove();
  const statusList = createStatusList(fixture.document);
  const renamedRow = createWorkspaceRow(fixture.document, {
    key: "renamed",
    title: "Home",
    ariaLabel: "Payments, Home, local host",
  });
  renamedRow.style.display = "inline-flex";
  statusList.scrollContent.appendChild(renamedRow);

  const uncachedEditor = fixture.document.createElement("button");
  uncachedEditor.setAttribute("data-testid", "sidebar-workspace-row-uncached-editor");
  uncachedEditor.setAttribute("aria-label", "Unclassified, local host");
  const uncachedInput = createRenameInput(fixture.document, "uncached-editor");
  uncachedEditor.appendChild(uncachedInput);
  statusList.scrollContent.appendChild(uncachedEditor);
  fixture.document.body.appendChild(statusList.navigation);

  const cleanup = startWebSidebarProjectFilter(fixture.env);
  const input = fixture.document.querySelector("#paseo-sidebar-project-filter").children[0];
  input.value = "payments";
  input.oninput();
  assert.equal(renamedRow.style.display, "inline-flex");
  assert.notEqual(uncachedEditor.style.display, "none");

  renamedRow.querySelector('[data-testid^="sidebar-workspace-title-"]').remove();
  const renameInput = createRenameInput(fixture.document, "renamed");
  renamedRow.appendChild(renameInput);
  const sidebarObserver = fixture.observers.find(
    (observer) => observer.target === statusList.statusListScroll,
  );
  sidebarObserver.trigger();
  fixture.flushFrames();

  assert.equal(renamedRow.style.display, "inline-flex");
  assert.equal(renameInput.isConnected, true);
  assert.notEqual(uncachedEditor.style.display, "none");

  cleanup();
  assert.equal(renamedRow.style.display, "inline-flex");
});

test("status groups hide only when all rendered rows are filtered and no reveal path remains", () => {
  const fixture = createFixture();
  const statusList = createStatusList(fixture.document);
  fixture.navigation.remove();
  fixture.document.body.appendChild(statusList.navigation);

  const noMatchRow = (key) => createWorkspaceRow(fixture.document, {
    key,
    project: "Other",
    title: `Workspace ${key}`,
    ariaLabel: `Other, Workspace ${key}`,
  });
  const hiddenGroup = createStatusGroup(fixture.document, "hidden", [noMatchRow("hidden")]);
  const revealGroup = createStatusGroup(fixture.document, "reveal", [noMatchRow("reveal")], {
    showMore: true,
  });
  const collapsedGroup = createStatusGroup(fixture.document, "collapsed", [noMatchRow("collapsed")], {
    expanded: false,
  });
  const selectedPreview = createWorkspaceRow(fixture.document, {
    key: "selected-preview",
    project: "Payments",
    title: "Selected workspace",
    ariaLabel: "Payments, Selected workspace",
  });
  const selectedGroup = createStatusGroup(fixture.document, "selected", [selectedPreview], {
    expanded: false,
  });
  const pinnedHeader = fixture.document.createElement("button");
  pinnedHeader.setAttribute("data-testid", "sidebar-pinned-section-header");
  pinnedHeader.setAttribute("aria-expanded", "true");
  const workspacesHeader = fixture.document.createElement("h3");
  workspacesHeader.textContent = "Workspaces";
  statusList.scrollContent.appendChild(pinnedHeader);
  statusList.scrollContent.appendChild(workspacesHeader);
  statusList.scrollContent.appendChild(hiddenGroup.block);
  statusList.scrollContent.appendChild(revealGroup.block);
  statusList.scrollContent.appendChild(collapsedGroup.block);
  statusList.scrollContent.appendChild(selectedGroup.block);

  const cleanup = startWebSidebarProjectFilter(fixture.env);
  const input = fixture.document.querySelector("#paseo-sidebar-project-filter").children[0];
  input.value = "payments";
  input.oninput();

  assert.equal(hiddenGroup.block.style.display, "none");
  assert.equal(revealGroup.block.style.display, undefined);
  assert.equal(collapsedGroup.block.style.display, undefined);
  assert.equal(selectedGroup.block.style.display, undefined);
  assert.equal(collapsedGroup.header.isConnected, true);
  assert.equal(selectedGroup.header.isConnected, true);
  assert.notEqual(selectedPreview.style.display, "none");
  assert.equal(revealGroup.showMoreButton.isConnected, true);
  assert.notEqual(revealGroup.showMoreButton.parentElement.style.display, "none");
  assert.equal(pinnedHeader.isConnected, true);
  assert.equal(pinnedHeader.style.display, undefined);
  assert.equal(workspacesHeader.isConnected, true);
  assert.equal(workspacesHeader.textContent, "Workspaces");
  assert.equal(workspacesHeader.getAttribute("data-testid"), null);
  assert.equal(workspacesHeader.style.display, undefined);
  assert.equal(
    fixture.document.querySelector("#paseo-sidebar-project-filter-status").style.display,
    "none",
  );

  cleanup();
  assert.equal(hiddenGroup.block.style.display, "");
});

test("switching between project and status views preserves the query and restores old rows", () => {
  const fixture = createFixture();
  const cleanup = startWebSidebarProjectFilter(fixture.env);
  const input = fixture.document.querySelector("#paseo-sidebar-project-filter").children[0];
  input.value = "missing";
  input.oninput();
  assert.equal(fixture.project.style.display, "none");

  const bodyObserver = fixture.observers.find((observer) => observer.target === fixture.document.body);
  fixture.navigation.remove();
  const statusList = createStatusList(fixture.document);
  const row = createWorkspaceRow(fixture.document, {
    key: "workspace",
    project: "Missing project",
    title: "Home",
    ariaLabel: "Missing project, Home",
  });
  row.style.display = "inline-flex";
  const hiddenStatusRow = createWorkspaceRow(fixture.document, {
    key: "hidden-workspace",
    project: "Other project",
    title: "Away",
    ariaLabel: "Other project, Away",
  });
  hiddenStatusRow.style.display = "inline-grid";
  statusList.scrollContent.appendChild(row);
  statusList.scrollContent.appendChild(hiddenStatusRow);
  fixture.document.body.appendChild(statusList.navigation);
  bodyObserver.trigger();
  fixture.flushFrames();

  const filter = fixture.document.querySelector("#paseo-sidebar-project-filter");
  assert.equal(filter.parentElement, statusList.navigation);
  assert.equal(filter.children[0].value, "missing");
  assert.equal(fixture.project.style.display, "flex");
  assert.notEqual(row.style.display, "none");
  assert.equal(hiddenStatusRow.style.display, "none");
  assert.equal(fixture.document.querySelectorAll("#paseo-sidebar-project-filter").length, 1);

  statusList.navigation.remove();
  const projectList = createProjectList(fixture.document, "Missing Project");
  fixture.document.body.appendChild(projectList.navigation);
  bodyObserver.trigger();
  fixture.flushFrames();

  const projectFilter = fixture.document.querySelector("#paseo-sidebar-project-filter");
  assert.equal(projectFilter.parentElement, projectList.navigation);
  assert.equal(projectFilter.children[0].value, "missing");
  assert.equal(fixture.project.style.display, "flex");
  assert.equal(projectList.project.style.display, "flex");
  assert.equal(row.style.display, "inline-flex");
  assert.equal(hiddenStatusRow.style.display, "inline-grid");
  assert.equal(fixture.document.querySelectorAll("#paseo-sidebar-project-filter").length, 1);

  cleanup();
});

test("clear restores projects and focus rings are visible", () => {
  const fixture = createFixture();
  const cleanup = startWebSidebarProjectFilter(fixture.env);
  const container = fixture.document.querySelector("#paseo-sidebar-project-filter");
  const [input, clearButton] = container.children;

  input.focus();
  assert.equal(input.style.outline, "2px solid currentColor");
  input.onblur();
  assert.equal(input.style.outline, "none");

  input.value = "missing";
  input.oninput();
  clearButton.onclick();

  assert.equal(input.value, "");
  assert.equal(input.focused, true);
  assert.equal(fixture.project.style.display, "flex");
  assert.equal(
    fixture.document.querySelector("#paseo-sidebar-project-filter-status").style.display,
    "none",
  );

  cleanup();
});

test("Escape clears status filtering and restores exact row display values", () => {
  const fixture = createFixture();
  fixture.navigation.remove();
  const statusList = createStatusList(fixture.document);
  const row = createWorkspaceRow(fixture.document, {
    key: "escape-row",
    project: "Operations",
    title: "Home",
    ariaLabel: "Operations, Home",
  });
  row.style.display = "inline-grid";
  statusList.scrollContent.appendChild(row);
  fixture.document.body.appendChild(statusList.navigation);

  const cleanup = startWebSidebarProjectFilter(fixture.env);
  const filter = fixture.document.querySelector("#paseo-sidebar-project-filter");
  const input = filter.children[0];
  const clearButton = filter.children[1];
  const emptyState = fixture.document.querySelector("#paseo-sidebar-project-filter-status");
  input.value = "missing";
  input.oninput();

  assert.equal(row.style.display, "none");
  assert.equal(emptyState.style.display, "block");

  let prevented = false;
  input.onkeydown({ key: "Escape", preventDefault() { prevented = true; } });

  assert.equal(prevented, true);
  assert.equal(input.value, "");
  assert.equal(clearButton.style.display, "none");
  assert.equal(row.style.display, "inline-grid");
  assert.equal(emptyState.style.display, "none");

  cleanup();
  assert.equal(row.style.display, "inline-grid");
});

test("empty and punctuation-only queries restore unresolved status rows", () => {
  const fixture = createFixture();
  fixture.navigation.remove();
  const statusList = createStatusList(fixture.document);
  const unresolvedRow = createWorkspaceRow(fixture.document, {
    key: "unresolved",
    title: "Home",
    ariaLabel: "Operations, local host",
  });
  unresolvedRow.style.display = "inline-grid";
  statusList.scrollContent.appendChild(unresolvedRow);
  fixture.document.body.appendChild(statusList.navigation);

  const cleanup = startWebSidebarProjectFilter(fixture.env);
  const input = fixture.document.querySelector("#paseo-sidebar-project-filter").children[0];
  const emptyState = fixture.document.querySelector("#paseo-sidebar-project-filter-status");
  assert.equal(unresolvedRow.style.display, "inline-grid");
  assert.equal(emptyState.style.display, "none");

  input.value = "missing";
  input.oninput();
  assert.equal(unresolvedRow.style.display, "none");
  assert.equal(emptyState.style.display, "block");

  input.onkeydown({ key: "Escape", preventDefault() {} });
  assert.equal(input.value, "");
  assert.equal(unresolvedRow.style.display, "inline-grid");
  assert.equal(emptyState.style.display, "none");

  input.value = "!!!";
  input.oninput();
  assert.equal(unresolvedRow.style.display, "inline-grid");
  assert.equal(emptyState.style.display, "none");

  cleanup();
  assert.equal(unresolvedRow.style.display, "inline-grid");
});
