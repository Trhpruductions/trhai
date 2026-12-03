import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("ascendDesktop", {
  appName: "AETHQORIN",
  version: "0.1.4",
  createWorkspaceScaffold: (payload: unknown) => ipcRenderer.invoke("ascend:create-scaffold", payload),
  getBuildInfo: () => ipcRenderer.invoke("ascend:get-build-info"),
  getSystemTelemetry: () => ipcRenderer.invoke("ascend:get-system-telemetry"),
  listProjectInventory: () => ipcRenderer.invoke("ascend:list-project-inventory"),
  listStorageDevices: () => ipcRenderer.invoke("ascend:list-storage-devices"),
  openPath: (targetPath: string) => ipcRenderer.invoke("ascend:open-path", targetPath),
  // A picture of every screen, this window left out, for a question about
  // what is on them. Takes nothing: the main process decides what is captured.
  captureScreens: () => ipcRenderer.invoke("ascend:capture-screens"),
  // Named checks only. There is deliberately no way to send a command string
  // from here: the executable and its arguments live in the main process, and
  // this bridge carries a name the main process looks up. Renamed from
  // runWorkspaceCommand so a stale caller still passing { command } fails
  // loudly at the type and at runtime, rather than silently sending a payload
  // the handler now ignores.
  // Connected Project, read-only. There is no write method here because
  // there is no write handler behind it — the capability does not exist
  // rather than being withheld.
  //
  // connectProject takes no argument on purpose: the folder is chosen in the
  // operating system's own picker, so the renderer cannot name it.
  connectProject: () => ipcRenderer.invoke("ascend:connect-project"),
  disconnectProject: () => ipcRenderer.invoke("ascend:disconnect-project"),
  getConnectedProject: () => ipcRenderer.invoke("ascend:get-connected-project"),
  listProjectFiles: (payload: { subdirectory?: string }) => ipcRenderer.invoke("ascend:list-project-files", payload),
  readProjectFile: (payload: { path: string }) => ipcRenderer.invoke("ascend:read-project-file", payload),
  listWorkspaceChecks: () => ipcRenderer.invoke("ascend:list-workspace-checks"),
  runWorkspaceCheck: (payload: { check: string; cwd?: string }) => ipcRenderer.invoke("ascend:run-check", payload),
  // The installed app's own updates (updater.ts): where it stands, and the
  // things the window may ask - look, download, restart into it, and put off
  // a required one's restart.
  updates: {
    status: () => ipcRenderer.invoke("ascend:update-get"),
    check: () => ipcRenderer.invoke("ascend:update-check"),
    download: () => ipcRenderer.invoke("ascend:update-download"),
    install: () => ipcRenderer.invoke("ascend:update-install"),
    postpone: () => ipcRenderer.invoke("ascend:update-postpone"),
    onStatus: (listener: (status: unknown) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, status: unknown) => listener(status);
      ipcRenderer.on("ascend:update-status", handler);
      return () => {
        ipcRenderer.removeListener("ascend:update-status", handler);
      };
    }
  },
  onRuntimeEvent: (listener: (event: {
    runId: string;
    kind: "start" | "stdout" | "stderr" | "exit";
    line: string;
    level: "info" | "ok" | "warn" | "error";
    timestamp: number;
  }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: {
      runId: string;
      kind: "start" | "stdout" | "stderr" | "exit";
      line: string;
      level: "info" | "ok" | "warn" | "error";
      timestamp: number;
    }) => {
      listener(payload);
    };

    ipcRenderer.on("ascend:runtime-event", handler);
    return () => {
      ipcRenderer.removeListener("ascend:runtime-event", handler);
    };
  }
});
