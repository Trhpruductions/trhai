// Types for third-party-notices.mjs, for the API's tests (apps/api/tests/third-party-notices.test.ts).

export type LicenceText = { file: string; text: string };
export type ListedPackage = { name: string; version: string; licence: string | null; texts: LicenceText[] };
export type NoticeEntry = ListedPackage & { parts: string[] };

export function packageRoot(file: string): string | null;
export function statedLicence(pkg: Record<string, unknown>): string | null;
export function readPackage(dir: string, options?: { unversioned?: string | null }): ListedPackage | null;
export function packagesUnder(nodeModules: string, options?: { fullCopies?: string[] }): ListedPackage[];
export function dependencyTree(fromDir: string, names: string[]): ListedPackage[];
export function mergePackages(groups: Array<[string, ListedPackage[]]>): NoticeEntry[];
export function formatNotices(entries: NoticeEntry[], options?: { fontsNotice?: string | null }): string;
