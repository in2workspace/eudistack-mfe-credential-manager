import { CredentialConfigurationDto } from 'src/app/core/models/dto/credential-issuer-metadata.dto';

/**
 * Short name of each format, shown only to tell apart two entries that share their display name. Technical
 * terms, the same in every language.
 */
const FORMAT_SHORT_NAMES: Record<string, string> = {
  'jwt_vc_json': 'W3C VC',
  'jwt_vc_json-ld': 'W3C VC',
  'ldp_vc': 'W3C VC',
  'dc+sd-jwt': 'SD-JWT VC',
  'mso_mdoc': 'mDOC',
};

const SEPARATOR = ' · ';

function countBy(values: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

/**
 * The name each catalogue entry shows in the list and its filter (design EUD-303 AD-7): its display name from
 * the issuer metadata, or its id when it declares none. The same type is often offered in several formats under
 * the same display name (LEAR Employee in W3C VC and in SD-JWT VC), which would leave two identical options that
 * filter different entries. So when a name is shared, the format is added; and when name and format are still
 * shared (two versions of one lineage), the id is.
 */
export function entryDisplayNames(
  configurations: Record<string, CredentialConfigurationDto>,
  displayName: (configId: string) => string | undefined,
): Map<string, string> {
  const ids = Object.keys(configurations);
  const base = new Map(ids.map(id => [id, displayName(id) ?? id]));
  const baseCounts = countBy([...base.values()]);

  const withFormat = new Map(ids.map(id => {
    const name = base.get(id)!;
    if (baseCounts.get(name)! < 2) return [id, name];
    const format = configurations[id].format;
    return [id, name + SEPARATOR + (FORMAT_SHORT_NAMES[format] ?? format)];
  }));
  const withFormatCounts = countBy([...withFormat.values()]);

  return new Map(ids.map(id => {
    const name = withFormat.get(id)!;
    return [id, withFormatCounts.get(name)! < 2 ? name : name + SEPARATOR + id];
  }));
}
