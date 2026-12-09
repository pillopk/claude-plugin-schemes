// Claude Code gone without closing the plugin's stdin (on Windows the end of stdin may never come):
// the server would stay, an orphan holding its port. The parent is checked every few seconds.

/** Is the process `pid` still there? */
export function exists(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM"; // there, but not ours to signal
  }
}

/** Calls `onGone` once when the process `pid` (default: this one's parent) is gone. */
export function watchParent(onGone, { pid = process.ppid, every = 3000 } = {}) {
  const parent = pid === process.ppid;
  const timer = setInterval(() => {
    // POSIX: a process whose parent died is adopted (its ppid changes)
    if ((parent && process.ppid !== pid) || !exists(pid)) {
      clearInterval(timer);
      onGone();
    }
  }, every);
  timer.unref();
  return timer;
}
