// The single definition of what the public may see: a card must be published and
// have passed verification. There is no override.
export const PUBLIC_RESOURCE_WHERE = {
  published: true,
  verified: true,
};

export function isPubliclyVisible(row: { published: boolean; verified: boolean }): boolean {
  return row.published && row.verified;
}
