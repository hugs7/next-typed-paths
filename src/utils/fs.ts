import { type FileSystemCallbacks, serverFS } from "@typescript/native/fs";

/**
 * Host filesystem callbacks that serve the given path→content map through `readFile`
 * and report those paths as existing, delegating every other operation to the OS. Only
 * the virtual paths are intercepted because each registered callback is a round trip per
 * file, and module resolution probes far more files than it reads.
 */
export const virtualFileSystem = (files: Record<string, string>): FileSystemCallbacks => ({
  readFile: (fileName) => files[fileName] ?? serverFS.useOS,
  fileExists: (fileName) => (fileName in files ? true : serverFS.useOS),
  directoryExists: serverFS.useOS,
  getAccessibleEntries: serverFS.useOS,
  realpath: serverFS.useOS,
  stat: serverFS.useOS,
  writeFile: serverFS.useOS,
  removeFile: serverFS.useOS,
});
