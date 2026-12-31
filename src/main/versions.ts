const numbers = (version: string): number[] => {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`${version} is not a version, like 1.2.3.`);
  return version.split('.').map(Number);
};

/** Whether a version comes after another one. */
export function isNewer(version: string, than: string): boolean {
  const [one, other] = [numbers(version), numbers(than)];
  const at = one.findIndex((number, i) => number !== other[i]);
  return at >= 0 && one[at] > other[at];
}

/** What the changelog says about a version. */
export function changesOf(changelog: string, version: string): string {
  const sections = changelog.split(/^## /m).slice(1);
  const own = sections.find((section) => section.split(/\s/, 1)[0] === version) ?? '';
  return own.split('\n').slice(1).join('\n').trim();
}

/** What is missing to publish a version, or null when it is ready. */
export function missingFor(version: string, published: string | null, log: string): string | null {
  if (published && !isNewer(version, published)) {
    return `Version ${published} is already published. Raise the one in package.json, which is ${version}.`;
  }
  return changesOf(log, version) ? null : `CHANGELOG.md says nothing about version ${version}.`;
}
