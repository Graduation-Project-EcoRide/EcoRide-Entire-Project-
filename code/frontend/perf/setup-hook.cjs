// Measurement-only. Installs a minimal React DevTools global hook BEFORE the test renderer creates its
// reconciler, and makes react-reconciler report to it. Every commit is recorded: which components re-rendered,
// why, and how long each took. Nothing here is part of the app.
//
// Caveat: this runs on V8 with the test renderer, not on Hermes with native views. Render COUNTS are exact;
// durations are only meaningful as ratios between scenarios.

// React Native's Jest setup replaces performance.now with Date.now (whole milliseconds), which is far too
// coarse for components that render in well under a millisecond. Use a high-resolution clock. React reads
// performance.now when its scheduler loads, which happens after this file.
const startTime = process.hrtime.bigint();
const highResNow = () => Number(process.hrtime.bigint() - startTime) / 1e6;
if (globalThis.performance) {
  Object.defineProperty(globalThis.performance, "now", { value: highResNow, configurable: true, writable: true });
} else {
  globalThis.performance = { now: highResNow };
}

const PERFORMED_WORK = 1;
const COMPONENT_TAGS = new Set([0, 1, 11, 14, 15]); // function, class, forwardRef, memo, simple memo

let commits = [];
let recording = false;

function nameOf(fiber) {
  const type = fiber.type;
  if (!type) return "Anonymous";
  if (typeof type === "function") return type.displayName || type.name || "Anonymous";
  if (type.displayName) return type.displayName;
  if (type.render) return type.render.displayName || type.render.name || "ForwardRef";
  if (type.type) return type.type.displayName || type.type.name || "Memo";
  return "Anonymous";
}

function stateChanged(fiber) {
  let a = fiber.memoizedState;
  let b = fiber.alternate && fiber.alternate.memoizedState;
  if (a === b) return false;
  // hook lists: compare only state hooks (useState/useReducer have a queue; effects, refs and memos do not,
  // and effect hooks change on every render)
  while (a && b) {
    if (a.queue !== null && a.memoizedState !== b.memoizedState) return true;
    a = a.next;
    b = b.next;
  }
  return false;
}

function reasonOf(fiber) {
  const alt = fiber.alternate;
  if (!alt) return "mount";
  if (fiber.memoizedProps !== alt.memoizedProps) return "props"; // the parent re-rendered
  if (stateChanged(fiber)) return "state"; // its own state
  return "context"; // same props and state: re-rendered because a context it reads changed
}

function selfDuration(fiber) {
  let children = 0;
  for (let c = fiber.child; c; c = c.sibling) children += c.actualDuration || 0;
  return Math.max(0, (fiber.actualDuration || 0) - children);
}

function onCommit(root) {
  if (!recording) return;
  const renders = [];
  let visited = 0; // fibers React walked: the reconcile work, even where nothing re-rendered
  const visitedNames = process.env.PERF_VISITED ? [] : null; // diagnostic: which fibers were walked
  const hostRoot = root.current;
  const total = hostRoot.actualDuration || 0;
  // Only subtrees that React re-processed in this commit are visited. A skipped subtree keeps the flags of an
  // earlier commit, so looking at it would count components that did not render (this is what DevTools does too).
  (function walk(fiber, underScreen) {
    for (let f = fiber; f; f = f.sibling) {
      visited += 1;
      if (visitedNames) visitedNames.push(f.tag + ":" + (nameOf(f) || (typeof f.type === "string" ? f.type : "")));
      const alt = f.alternate;
      const isComponent = COMPONENT_TAGS.has(f.tag);
      const name = isComponent ? nameOf(f) : null;
      if (isComponent && (f.flags & PERFORMED_WORK) === PERFORMED_WORK) {
        renders.push({ name, reason: reasonOf(f), self: selfDuration(f), inScreen: underScreen });
      }
      const reprocessed = !alt || f.child !== alt.child;
      if (reprocessed) walk(f.child, underScreen || name === "ScreenRouter"); // the screen is what ScreenRouter renders
    }
  })(hostRoot.child, false);
  commits.push({ total, renders, visited, visitedNames });
}

const hook = {
  supportsFiber: true,
  isDisabled: false,
  renderers: new Map(),
  inject(internals) {
    const id = this.renderers.size + 1;
    this.renderers.set(id, internals);
    return id;
  },
  onCommitFiberRoot(_id, root) {
    onCommit(root);
  },
  onPostCommitFiberRoot() {},
  onCommitFiberUnmount() {},
  onScheduleFiberRoot() {},
  checkDCE() {},
  setStrictMode() {},
};
Object.defineProperty(globalThis, "__REACT_DEVTOOLS_GLOBAL_HOOK__", { value: hook, configurable: true, writable: true });

// make every reconciler created by the test renderer report to the hook
jest.mock("react-reconciler", () => {
  const actual = jest.requireActual("react-reconciler");
  return (hostConfig) => {
    const reconciler = actual(hostConfig);
    if (typeof reconciler.injectIntoDevTools === "function") reconciler.injectIntoDevTools();
    return reconciler;
  };
});

globalThis.__PERF__ = {
  start() {
    commits = [];
    recording = true;
  },
  stop() {
    recording = false;
    const out = commits;
    commits = [];
    return out;
  },
};
