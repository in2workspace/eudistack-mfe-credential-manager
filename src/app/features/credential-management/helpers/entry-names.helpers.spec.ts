import { CredentialConfigurationDto } from 'src/app/core/models/dto/credential-issuer-metadata.dto';
import { entryDisplayNames } from './entry-names.helpers';

describe('entryDisplayNames', () => {
  const config = (format: string) => ({ format } as CredentialConfigurationDto);
  const names = (configurations: Record<string, CredentialConfigurationDto>, displayNames: Record<string, string>) =>
    Object.fromEntries(entryDisplayNames(configurations, id => displayNames[id]));

  it('keeps the display name when no other entry shares it', () => {
    expect(names(
      { 'doctorid.sd.1': config('dc+sd-jwt'), 'gx.labelcredential.w3c.2': config('jwt_vc_json') },
      { 'doctorid.sd.1': 'Identificación Médica', 'gx.labelcredential.w3c.2': 'Etiqueta Gaia-X' },
    )).toEqual({ 'doctorid.sd.1': 'Identificación Médica', 'gx.labelcredential.w3c.2': 'Etiqueta Gaia-X' });
  });

  it('adds the format to the entries that share a name, and only to them', () => {
    expect(names(
      {
        'learcredential.employee.sd.1': config('dc+sd-jwt'),
        'learcredential.employee.w3c.4': config('jwt_vc_json'),
        'doctorid.sd.1': config('dc+sd-jwt'),
      },
      {
        'learcredential.employee.sd.1': 'Credencial LEAR Empleado',
        'learcredential.employee.w3c.4': 'Credencial LEAR Empleado',
        'doctorid.sd.1': 'Identificación Médica',
      },
    )).toEqual({
      'learcredential.employee.sd.1': 'Credencial LEAR Empleado · SD-JWT VC',
      'learcredential.employee.w3c.4': 'Credencial LEAR Empleado · W3C VC',
      'doctorid.sd.1': 'Identificación Médica',
    });
  });

  it('adds the id when name and format are still shared (two versions of one lineage)', () => {
    expect(names(
      { 'learcredential.employee.w3c.3': config('jwt_vc_json'), 'learcredential.employee.w3c.4': config('jwt_vc_json') },
      { 'learcredential.employee.w3c.3': 'LEAR', 'learcredential.employee.w3c.4': 'LEAR' },
    )).toEqual({
      'learcredential.employee.w3c.3': 'LEAR · W3C VC · learcredential.employee.w3c.3',
      'learcredential.employee.w3c.4': 'LEAR · W3C VC · learcredential.employee.w3c.4',
    });
  });

  it('uses the format as given when it has no short name', () => {
    expect(names(
      { 'a.x.1': config('vendor_format'), 'a.sd.1': config('dc+sd-jwt') },
      { 'a.x.1': 'A', 'a.sd.1': 'A' },
    )).toEqual({ 'a.x.1': 'A · vendor_format', 'a.sd.1': 'A · SD-JWT VC' });
  });

  it('falls back to the id when the entry declares no display name', () => {
    expect(names({ 'bare.sd.1': config('dc+sd-jwt') }, {})).toEqual({ 'bare.sd.1': 'bare.sd.1' });
  });
});
